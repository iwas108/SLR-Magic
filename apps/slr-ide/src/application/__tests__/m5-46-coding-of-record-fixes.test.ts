import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handlePostCodingAction } from '@/api/coding-handlers';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import type { Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { createContainer, type AppContainer } from '@/infra/container';
import { CodingFieldsFooter } from '@/ui/screens/coding/CodingFieldsHeader';
import { checkPreSaveIncompleteWarning } from '@/ui/screens/coding/coding-save-feedback';
import { drawIndependentCoreSample } from '../use-cases/independent-core-use-cases';
import { supersedeIndependentCoreSample } from '../use-cases/independent-core-supersession';
import { createProject } from '../use-cases/project-use-cases';
import { buildReplicationBundleArchive } from '../use-cases/replication-bundle-builder';
import { exportEvidenceQuotes } from '../use-cases/reporting-use-cases';
import { insertIncludedPaper, makeStage4Coding, seedFrozenV2Protocol } from './fixtures/m5-45a-fixtures';
import { extractRenderedText } from './fixtures/rendered-labels-fixtures';

const codebook230 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
) as CodebookDef;

function makeIncompletePayload(): Stage4Payload {
  return {
    evidence: [{ id: 'E1', quote: 'Partial unit note', location: 'Sec. 2' }],
    fields: {
      topology: { codes: ['EDGE_ONLY'], evidence_ids: ['E1'] },
      test_setting: { codes: ['LAB'], evidence_ids: ['E1'] },
      physical_twin_type: { codes: ['REAL'], evidence_ids: ['E1'] },
      hardware_units: {
        status: 'CODED',
        items: [{ unit_id: 'u1', model_verbatim: '', role: 'TWIN_HOST', tier: 'SBC', evidence_ids: ['E1'] }],
      },
    },
  };
}

describe('M5.46 coding of record fixes', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m546-'));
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

  it('Fix 1: evidence_quotes reads only coding of record and excludes blind-locked records', async () => {
    const p = createProject(container, { name: 'M5.46 Quotes Test', description: 'Fix 1' });
    if (!p.ok) throw new Error('project create failed');
    const projectId = p.value.id;
    const { protocolId, codebookVersion } = seedFrozenV2Protocol(container, projectId);

    const recHumanWins = insertIncludedPaper(container, projectId, 'Human Wins', 'S1');
    const recAiFallback = insertIncludedPaper(container, projectId, 'AI Fallback', 'S1');
    const recLocked = insertIncludedPaper(container, projectId, 'Locked Snowball', 'BACKWARD_CITATION');
    const preCutoffIso = new Date(2026, 10, 26, 18, 0, 0, 0).toISOString();
    const postCutoffIso = new Date(2026, 10, 27, 12, 0, 0, 0).toISOString();

    container.coding.insertCodingRecord(projectId, makeStage4Coding({
      id: 'ai-hw', projectId, recordId: recHumanWins, protocolVersionId: protocolId, codebookVersion,
      coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'AI_SUPERSEDED_QUOTE_A', createdAt: preCutoffIso,
    }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({
      id: 'hm-hw', projectId, recordId: recHumanWins, protocolVersionId: protocolId, codebookVersion,
      coderType: 'HUMAN', status: 'VALID', latencyR: true, quoteText: 'HUMAN_COR_QUOTE_A', createdAt: postCutoffIso,
    }));

    container.coding.insertCodingRecord(projectId, makeStage4Coding({
      id: 'ai-fb', projectId, recordId: recAiFallback, protocolVersionId: protocolId, codebookVersion,
      coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'AI_COR_QUOTE_B', createdAt: preCutoffIso,
    }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({
      id: 'hm-fb', projectId, recordId: recAiFallback, protocolVersionId: protocolId, codebookVersion,
      coderType: 'HUMAN', status: 'INCOMPLETE', latencyR: false, quoteText: 'HUMAN_INCOMPLETE_QUOTE_B', createdAt: postCutoffIso,
    }));

    container.coding.insertCodingRecord(projectId, makeStage4Coding({
      id: 'ai-lk', projectId, recordId: recLocked, protocolVersionId: protocolId, codebookVersion,
      coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'LOCKED_SNOWBALL_QUOTE_C', createdAt: postCutoffIso,
    }));

    drawIndependentCoreSample(container, { projectId, seed: 'old', targetSize: 1, excludedRecordIds: [recAiFallback, recLocked] });
    supersedeIndependentCoreSample(container, { projectId, decisionId: 'D38', reason: 'Redraw', enablePreDrawLock: true });

    const qRes = exportEvidenceQuotes(container, projectId);
    expect(qRes.ok).toBe(true);
    if (qRes.ok) {
      expect(qRes.value.csv).toContain('HUMAN_COR_QUOTE_A');
      expect(qRes.value.csv).not.toContain('AI_SUPERSEDED_QUOTE_A');
      expect(qRes.value.csv).toContain('AI_COR_QUOTE_B');
      expect(qRes.value.csv).not.toContain('HUMAN_INCOMPLETE_QUOTE_B');
      expect(qRes.value.csv).not.toContain('LOCKED_SNOWBALL_QUOTE_C');
    }

    const bundle = await buildReplicationBundleArchive(
      { ...container, renderPrismaSvgToPdf: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]) },
      projectId
    );
    expect(bundle.ok).toBe(true);
    if (bundle.ok) {
      const bundleQuotes = bundle.value.bundleFiles['evidence_quotes.csv'] ?? '';
      expect(bundleQuotes).toContain('HUMAN_COR_QUOTE_A');
      expect(bundleQuotes).not.toContain('AI_SUPERSEDED_QUOTE_A');
      expect(bundleQuotes).toContain('AI_COR_QUOTE_B');
      expect(bundleQuotes).not.toContain('HUMAN_INCOMPLETE_QUOTE_B');
      expect(bundleQuotes).not.toContain('LOCKED_SNOWBALL_QUOTE_C');
    }
  });

  it('Fix 2 UI: blocks full incomplete save with warning, leaves blind modes unaffected, and escapes identifiers in SSR', () => {
    const partial = evaluateCodingPayload({
      payload: makeIncompletePayload(), codebook: codebook230, fullText: '', maxQuoteWords: 50, verifyQuotes: false, allowIncomplete: true,
    });
    expect(partial.validation.status).toBe('INCOMPLETE');

    const warning = checkPreSaveIncompleteWarning({
      liveValidation: partial.validation, incompleteSubfields: partial.incompleteSubfields, coreFieldsOnly: false, hideAiForBlindMode: false,
    });
    expect(warning).not.toBeNull();
    expect(warning?.missingFlags.some((f) => f.message.includes('model_verbatim'))).toBe(true);

    expect(checkPreSaveIncompleteWarning({
      liveValidation: partial.validation, incompleteSubfields: partial.incompleteSubfields, coreFieldsOnly: true, hideAiForBlindMode: true,
    })).toBeNull();
    expect(checkPreSaveIncompleteWarning({
      liveValidation: partial.validation, incompleteSubfields: partial.incompleteSubfields, coreFieldsOnly: false, hideAiForBlindMode: true,
    })).toBeNull();
    expect(checkPreSaveIncompleteWarning({
      liveValidation: { status: 'VALID', flags: [] }, incompleteSubfields: [], coreFieldsOnly: false, hideAiForBlindMode: false,
    })).toBeNull();

    const html = renderToString(
      React.createElement(CodingFieldsFooter, {
        shortId: 'abcd1234', dirty: true, disabled: false,
        incompleteSaveWarning: warning, onFixFirstMissing: () => {}, onDismissIncompleteSaveWarning: () => {},
        onSave: () => {},
      })
    );
    expect(html).toContain('coding-incomplete-save-warning');
    expect(html).toContain('coding-incomplete-warning-fix-btn');
    expect(html).toContain('coding-incomplete-warning-cancel-btn');
    expect(html).toContain('AI coding as the coding of record');
    const unguardedText = extractRenderedText(html);
    expect(unguardedText).not.toMatch(/[a-z0-9]+_[a-z0-9_]+/i);
  });

  it('Fix 2 API: rejectIncomplete rejects incomplete full reviews with 400 while allowing blind-core incomplete saves', async () => {
    const p = createProject(container, { name: 'M5.46 API Backstop', description: 'Fix 2' });
    if (!p.ok) throw new Error('project create failed');
    const projectId = p.value.id;
    const { protocolId, codebookVersion } = seedFrozenV2Protocol(container, projectId);
    const recId = insertIncludedPaper(container, projectId, 'Paper One', 'S1');

    container.coding.insertCodingRecord(projectId, makeStage4Coding({
      id: 'ai-rec1', projectId, recordId: recId, protocolVersionId: protocolId, codebookVersion,
      coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'AI_ORIG', createdAt: '2026-11-26T12:00:00Z',
    }));

    const reqReject = new Request(`http://127.0.0.1/api/projects/${projectId}/coding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'review', recordId: recId, payload: makeIncompletePayload(), reviewerId: 'researcher', protocolVersionId: protocolId, rejectIncomplete: true,
      }),
    });
    const resReject = await handlePostCodingAction(projectId, reqReject, container);
    expect(resReject.status).toBe(400);
    const rejectJson = (await resReject.json()) as { error: string };
    expect(rejectJson.error).toContain('required subfields are missing');
    expect(rejectJson.error).toContain('coding of record');
    expect(container.coding.listByRecordId(projectId, recId).filter((r) => r.coderType === 'HUMAN')).toHaveLength(0);

    const reqBlind = new Request(`http://127.0.0.1/api/projects/${projectId}/coding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'review', recordId: recId, payload: makeIncompletePayload(), reviewerId: 'researcher', protocolVersionId: protocolId,
      }),
    });
    const resBlind = await handlePostCodingAction(projectId, reqBlind, container);
    expect(resBlind.status).toBe(200);
    const savedBlind = (await resBlind.json()) as { status: string; coderType: string };
    expect(savedBlind.coderType).toBe('HUMAN');
    expect(savedBlind.status).toBe('INCOMPLETE');
  });
});
