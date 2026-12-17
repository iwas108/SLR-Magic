import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetCodingWorkbench, handlePostCodingAction } from '@/api/coding-handlers';
import { handlePostValidationAction } from '@/api/validation-handlers';
import type { CodingRecordEntity, Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { createContainer, type AppContainer } from '@/infra/container';
import { ValidationBlindOverwriteRestorePanel } from '@/ui/screens/validation/ValidationBlindOverwriteRestorePanel';
import { exportCodingAgreement, exportCodingWideCsv } from '../use-cases/coding-amendment-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import { supersedeIndependentCoreSample } from '../use-cases/independent-core-supersession';
import { drawIndependentCoreSample, exportIndependentCoreAgreementCsv } from '../use-cases/independent-core-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { exportEvidenceQuotes, exportRmnSynthesis } from '../use-cases/reporting-use-cases';
import { generateVerificationPack } from '../use-cases/verification-pack-use-case';
import { insertIncludedPaper, makeStage4Coding, seedFrozenV2Protocol } from './fixtures/m5-45a-fixtures';
import { extractRenderedText } from './fixtures/rendered-labels-fixtures';

describe('M5.47 separate coding roles + restore full reviews superseded by blind core saves', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m547-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      textsDbPath: path.join(tempDir, 'texts.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('scopes supersession cleanly in both directions and isolates blind core rows from exports & workbench', async () => {
    const p = createProject(container, { name: 'M5.47 Roles', description: 'Role isolation' });
    if (!p.ok) throw new Error('create project failed');
    const projectId = p.value.id;
    const { protocolId, codebookVersion } = seedFrozenV2Protocol(container, projectId);
    const recId = insertIncludedPaper(container, projectId, 'Role Paper', 'S1');

    const ai = makeStage4Coding({
      id: 'ai-1', projectId, recordId: recId, protocolVersionId: protocolId, codebookVersion,
      coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'AI_ROLE_Q', createdAt: '2026-11-26T00:00:00Z',
    });
    container.coding.insertCodingRecord(projectId, ai);

    const full1 = makeStage4Coding({
      id: 'full-1', projectId, recordId: recId, protocolVersionId: protocolId, codebookVersion,
      coderType: 'HUMAN', status: 'VALID', latencyR: false, quoteText: 'FULL_1_Q', noREc6: true, createdAt: '2026-11-26T12:00:00Z',
    });
    container.coding.insertCodingRecord(projectId, full1);

    const blind1 = reviewCodingRecord(container, {
      projectId, recordId: recId, reviewerId: 'researcher', protocolVersionId: protocolId,
      codingRole: 'BLIND_CORE_CHECK', payload: ai.payload,
    });
    expect(blind1.codingRole).toBe('BLIND_CORE_CHECK');

    expect(container.coding.getCurrentByRecordId(projectId, recId, 'HUMAN', 'FULL_REVIEW')?.id).toBe('full-1');
    expect(container.coding.getCurrentByRecordId(projectId, recId, 'HUMAN', 'BLIND_CORE_CHECK')?.id).toBe(blind1.id);
    expect(container.coding.listByRecordId(projectId, recId).find((r) => r.id === 'full-1')?.supersededBy).toBeNull();

    const proto = container.protocols.listByProject(projectId).find((x) => x.id === protocolId)!;
    const cb = proto.codebook as unknown as CodebookDef;
    const fullFields: Record<string, unknown> = {};
    for (const f of cb.fields ?? []) {
      if (f.type === 'item_list') fullFields[f.id] = { status: 'NR', items: [] };
      else if (f.type === 'measurement') fullFields[f.id] = { status: 'NR', value: '', unit: '', evidence_ids: [] };
      else fullFields[f.id] = { codes: [f.codes?.[0]?.code ?? 'NR'], evidence_ids: ['E1'] };
    }
    const completePayload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'Valid quote', location: 'Sec. 1' }],
      fields: fullFields as Stage4Payload['fields'],
    };
    const postFull = await handlePostCodingAction(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/coding`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'review', recordId: recId, payload: completePayload, reviewerId: 'researcher', protocolVersionId: protocolId, codingRole: 'FULL_REVIEW' }),
    }), container);
    expect(postFull.status).toBe(200);
    const savedFull2 = (await postFull.json()) as CodingRecordEntity;
    expect(savedFull2.codingRole).toBe('FULL_REVIEW');

    const rowsAfter = container.coding.listByRecordId(projectId, recId);
    expect(rowsAfter.find((r) => r.id === 'full-1')?.supersededBy).toBe(savedFull2.id);
    expect(rowsAfter.find((r) => r.id === blind1.id)?.supersededBy).toBeNull();

    const wbRes = await handleGetCodingWorkbench(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/coding`), container);
    const wb = (await wbRes.json()) as { items: Array<{ record: { id: string }; codingRecord: CodingRecordEntity | null; blindHumanRecord: CodingRecordEntity | null; incompleteHumanDraft: CodingRecordEntity | null }> };
    const item = wb.items.find((i) => i.record.id === recId)!;
    expect(item.codingRecord?.id).toBe(savedFull2.id);
    expect(item.blindHumanRecord?.id).toBe(blind1.id);
    expect(item.incompleteHumanDraft).toBeNull();
  });

  it('restores blind-overwritten full reviews via dry-run + apply idempotently while keeping D38 archived CSVs intact', async () => {
    const p = createProject(container, { name: 'M5.47 Restore', description: 'Restore flow' });
    if (!p.ok) throw new Error('create project failed');
    const projectId = p.value.id;
    const { protocolId, codebookVersion } = seedFrozenV2Protocol(container, projectId);

    const recIds = [
      insertIncludedPaper(container, projectId, 'Paper YMVSR6VH', 'S1'),
      insertIncludedPaper(container, projectId, 'Paper RYK5CZ85', 'S1'),
      insertIncludedPaper(container, projectId, 'Paper MQJHA505', 'S1'),
    ];
    const preIso = new Date(2026, 10, 26, 10, 0, 0, 0).toISOString();
    const blindIso = new Date(2026, 10, 26, 15, 0, 0, 0).toISOString();

    for (const [idx, recId] of recIds.entries()) {
      container.coding.insertCodingRecord(projectId, makeStage4Coding({
        id: `ai-${idx}`, projectId, recordId: recId, protocolVersionId: protocolId, codebookVersion,
        coderType: 'AI', status: 'VALID', latencyR: false, quoteText: `AI_Q_${idx}`, createdAt: preIso,
      }));
      const fullRow = makeStage4Coding({
        id: `full-${idx}`, projectId, recordId: recId, protocolVersionId: protocolId, codebookVersion,
        coderType: 'HUMAN', status: 'VALID', latencyR: true, quoteText: `RESTORED_FULL_Q_${idx}`, createdAt: '2026-11-26T12:00:00Z',
      });
      container.coding.insertCodingRecord(projectId, fullRow);
      container.coding.supersedeRecord(projectId, `full-${idx}`, {
        ...fullRow,
        id: `blind-${idx}`,
        codingRole: 'BLIND_CORE_CHECK',
        status: 'INCOMPLETE',
        payload: makeStage4Coding({ id: `tmp-${idx}`, projectId, recordId: recId, protocolVersionId: protocolId, codebookVersion, coderType: 'HUMAN', status: 'INCOMPLETE', latencyR: false, quoteText: '', createdAt: blindIso }).payload,
        validation: { status: 'INCOMPLETE', flags: [], unverifiedQuotes: [] },
        createdAt: blindIso,
      });
    }

    const draw = drawIndependentCoreSample(container, { projectId, seed: 'stage4-independent-core', targetSize: 3 });
    if (!draw.ok) throw new Error('draw failed');
    const oldSampleId = draw.value.sample.id;
    const sup = supersedeIndependentCoreSample(container, { projectId, decisionId: 'D38', reason: 'D38', enablePreDrawLock: false });
    if (!sup.ok) throw new Error('supersede failed');

    const d38DetailBefore = exportIndependentCoreAgreementCsv(container, projectId, 'detail', oldSampleId);
    const d38SummaryBefore = exportIndependentCoreAgreementCsv(container, projectId, 'summary', oldSampleId);

    const agreementBefore = exportCodingAgreement(container, projectId);
    expect(agreementBefore).toContain('"topology","single_choice",0,');
    expect(agreementBefore).not.toContain('human coding is INCOMPLETE');

    const dryRes = await handlePostValidationAction(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/validation`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restore_blind_overwritten_reviews', mode: 'dry_run' }),
    }), container);
    expect(dryRes.status).toBe(200);
    const dryJson = (await dryRes.json()) as { candidateCount: number; candidates: Array<{ recordId: string; fullCodingId: string; blindCodingId: string }> };
    expect(dryJson.candidateCount).toBe(3);
    expect(dryJson.candidates.map((c) => c.recordId).sort()).toEqual([...recIds].sort());

    const applyRes = await handlePostValidationAction(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/validation`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restore_blind_overwritten_reviews', mode: 'apply' }),
    }), container);
    expect(applyRes.status).toBe(200);
    const applyJson = (await applyRes.json()) as { restoredCount: number };
    expect(applyJson.restoredCount).toBe(3);

    expect(exportIndependentCoreAgreementCsv(container, projectId, 'detail', oldSampleId)).toEqual(d38DetailBefore);
    expect(exportIndependentCoreAgreementCsv(container, projectId, 'summary', oldSampleId)).toEqual(d38SummaryBefore);

    const agreementAfter = exportCodingAgreement(container, projectId);
    expect(agreementAfter).toContain('"topology","single_choice",3,');
    expect(agreementAfter).not.toContain('human coding is INCOMPLETE');
    const wideAfter = exportCodingWideCsv(container, projectId);
    const qAfter = exportEvidenceQuotes(container, projectId);
    const rmnAfter = exportRmnSynthesis(container, projectId);
    const packAfter = generateVerificationPack(container, projectId);
    expect(wideAfter).toContain('HUMAN');
    expect(qAfter.ok && qAfter.value.csv).toContain('RESTORED_FULL_Q_0');
    expect(rmnAfter.ok && rmnAfter.value.csv).toContain(',R,');
    expect(packAfter.ok && packAfter.value.document.includes.every((i) => i.stage4?.status === 'VALID')).toBe(true);

    for (const [idx, recId] of recIds.entries()) {
      const blindRow = container.coding.listByRecordId(projectId, recId).find((r) => r.id === `blind-${idx}`);
      expect(blindRow?.supersededBy).toBeNull();
    }

    const restoreEvents = container.auditEvents.listByProject(projectId).filter((e) => e.eventType === 'CODING_HUMAN_RESTORED_FROM_BLIND_OVERWRITE');
    expect(restoreEvents).toHaveLength(3);

    const dryAgain = await handlePostValidationAction(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/validation`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restore_blind_overwritten_reviews', mode: 'dry_run' }),
    }), container);
    expect(((await dryAgain.json()) as { candidateCount: number }).candidateCount).toBe(0);

    const applyAgain = await handlePostValidationAction(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/validation`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restore_blind_overwritten_reviews', mode: 'apply' }),
    }), container);
    expect(((await applyAgain.json()) as { restoredCount: number }).restoredCount).toBe(0);
  });

  it('renders ValidationBlindOverwriteRestorePanel without snake_case leaks', () => {
    const html = renderToString(
      React.createElement(ValidationBlindOverwriteRestorePanel, { projectId: 'p1', busy: false })
    );
    expect(html).toContain('restore-blind-overwrites-panel');
    expect(html).toContain('restore-blind-overwrites-preview-btn');
    expect(extractRenderedText(html)).not.toMatch(/[a-z0-9]+_[a-z0-9_]+/i);
  });
});
