import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  handleGetCodingWorkbench,
  handlePostCodingAction,
} from '@/api/coding-handlers';
import { handlePostValidationAction } from '@/api/validation-handlers';
import type { CodingRecordEntity } from '@/domain/coding/types';
import { createContainer, type AppContainer } from '@/infra/container';
import { previewHumanCodingMigration } from '../use-cases/coding-human-migration-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import {
  drawIndependentCoreSample,
  exportIndependentCoreAgreementCsv,
  loadIndependentCoreCheckState,
} from '../use-cases/independent-core-use-cases';
import { supersedeIndependentCoreSample } from '../use-cases/independent-core-supersession';
import { createProject } from '../use-cases/project-use-cases';
import { getRunCallDetail } from '../use-cases/run-call-detail-use-cases';
import { listProjectRunsOverview } from '../use-cases/run-use-cases';
import { exportEvidenceQuotes } from '../use-cases/reporting-use-cases';
import {
  insertIncludedPaper,
  makeStage4Coding,
  seedFrozenV2Protocol,
  seedStage4BatchCallAndResult,
} from './fixtures/m5-45a-fixtures';

describe('M5.45a supersession, frozen snapshot, union migration & Coding/Runs blindness', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m545a-'));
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

  it('keeps superseded frozen snapshots immutable, fixes human migration union & INCOMPLETE quotes, and enforces Coding/Runs blind lock until all N are coded', async () => {
    const p = createProject(container, { name: 'M5.45a D38 Project', description: 'Blindness guard' });
    if (!p.ok) throw new Error('project create failed');
    const projectId = p.value.id;
    const { protocolId, codebookVersion } = seedFrozenV2Protocol(container, projectId);

    const dbRec1 = insertIncludedPaper(container, projectId, 'DB Paper 1 Old Sample', 'S1');
    const dbRec2 = insertIncludedPaper(container, projectId, 'DB Paper 2 Visible', 'S1');
    const sbRec1 = insertIncludedPaper(container, projectId, 'Snowball Paper 1 Locked', 'BACKWARD_CITATION');
    const sbRec2 = insertIncludedPaper(container, projectId, 'Snowball Paper 2 Locked', 'GS1');
    const sbExposed = insertIncludedPaper(container, projectId, 'Snowball Exposed PreCutoff', 'FORWARD_CITATION');
    const manualRec = insertIncludedPaper(container, projectId, 'Manual Paper Visible', 'MANUAL');

    const preCutoffIso = new Date(2026, 10, 26, 18, 0, 0, 0).toISOString();
    const postCutoffIso = new Date(2026, 10, 27, 12, 0, 0, 0).toISOString();

    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-db1', projectId, recordId: dbRec1, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'DB1 Latency 5 ms quote', createdAt: preCutoffIso }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-db2', projectId, recordId: dbRec2, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'DB2 visible quote', createdAt: postCutoffIso }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-sb1', projectId, recordId: sbRec1, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID_WITH_FLAGS', latencyR: false, quoteText: 'SECRET_SB1_QUOTE', noREc6: true, createdAt: postCutoffIso }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-sb2', projectId, recordId: sbRec2, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'SECRET_SB2_QUOTE', createdAt: postCutoffIso }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-sbexp', projectId, recordId: sbExposed, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'Pre-cutoff exposed quote', createdAt: preCutoffIso }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-man', projectId, recordId: manualRec, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'Manual visible quote', createdAt: postCutoffIso }));

    const runId = 'run-s4-batch';
    seedStage4BatchCallAndResult({ container, projectId, protocolId, runId, recordId: sbRec1, createdAt: postCutoffIso });

    const oldDraw = drawIndependentCoreSample(container, {
      projectId, seed: 'stage4-independent-core', targetSize: 1, excludedRecordIds: [dbRec2, sbRec1, sbRec2, sbExposed, manualRec],
    });
    if (!oldDraw.ok) throw new Error('old draw failed');
    const oldSampleId = oldDraw.value.sample.id;

    const savedBlindOld = reviewCodingRecord(container, {
      projectId, recordId: dbRec1, reviewerId: 'researcher', protocolVersionId: protocolId, codingRole: 'BLIND_CORE_CHECK',
      payload: makeStage4Coding({ id: 'tmp', projectId, recordId: dbRec1, protocolVersionId: protocolId, codebookVersion, coderType: 'HUMAN', status: 'INCOMPLETE', latencyR: true, quoteText: 'INCOMPLETE_HUMAN_QUOTE_SHOULD_EXCLUDE', createdAt: preCutoffIso }).payload,
    });
    expect(savedBlindOld.status).toBe('INCOMPLETE');

    const preSupQuotes = exportEvidenceQuotes(container, projectId);
    expect(preSupQuotes.ok).toBe(true);
    if (preSupQuotes.ok) expect(preSupQuotes.value.csv).not.toContain('INCOMPLETE_HUMAN_QUOTE_SHOULD_EXCLUDE');

    const supRes = supersedeIndependentCoreSample(container, {
      projectId, decisionId: 'D38', reason: 'Contaminated during R audit.', enablePreDrawLock: true,
    });
    expect(supRes.ok).toBe(true);
    if (!supRes.ok) return;
    expect(supRes.value.preDrawBlindLockActive).toBe(true);
    expect(supRes.value.frozenPairsCount).toBe(1);

    const afterSup = loadIndependentCoreCheckState(container, projectId);
    expect(afterSup.sample).toBeNull();
    expect(afterSup.preDrawBlindLockActive).toBe(true);
    expect(afterSup.preDrawBlindLockedCount).toBe(2);
    expect(afterSup.supersededSamples?.[0]?.supersededByDecision).toBe('D38');

    const archivedSummaryBefore = exportIndependentCoreAgreementCsv(container, projectId, 'summary', oldSampleId);
    const archivedDetailBefore = exportIndependentCoreAgreementCsv(container, projectId, 'detail', oldSampleId);
    container.coding.supersedeRecord(projectId, 'ai-db1', makeStage4Coding({ id: 'ai-db1-later', projectId, recordId: dbRec1, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: false, quoteText: 'Later edited', createdAt: postCutoffIso }));
    expect(exportIndependentCoreAgreementCsv(container, projectId, 'summary', oldSampleId)).toEqual(archivedSummaryBefore);
    expect(exportIndependentCoreAgreementCsv(container, projectId, 'detail', oldSampleId)).toEqual(archivedDetailBefore);
    expect(previewHumanCodingMigration(container, projectId).papersNeedingAction).toBe(0);

    const wbRes = await handleGetCodingWorkbench(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/coding`), container);
    const wb = (await wbRes.json()) as {
      items: Array<{ record: { id: string }; codingRecord: CodingRecordEntity | null; independentCoreBlindPending?: boolean; blindLockReason?: string | null; studyStatus?: string }>;
      filterCounts: Record<string, number>;
    };
    expect(wb.items.find((i) => i.record.id === sbRec1)?.codingRecord).toBeNull();
    expect(wb.items.find((i) => i.record.id === sbRec1)?.blindLockReason).toBe('SNOWBALL_PRE_DRAW_LOCK');
    expect(wb.items.find((i) => i.record.id === sbRec1)?.studyStatus).toBe('BLIND_LOCKED');
    expect(wb.items.find((i) => i.record.id === dbRec2)?.codingRecord?.id).toBe('ai-db2');
    expect(wb.items.find((i) => i.record.id === sbExposed)?.codingRecord?.id).toBe('ai-sbexp');
    expect(wb.items.find((i) => i.record.id === manualRec)?.codingRecord?.id).toBe('ai-man');
    expect(wb.filterCounts.NO_R_EC6).toBe(0);
    expect(wb.filterCounts.CODED).toBe(4);

    const blockedPost = await handlePostCodingAction(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/coding`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'review', recordId: sbRec1, payload: makeStage4Coding({ id: 'x', projectId, recordId: sbRec1, protocolVersionId: protocolId, codebookVersion, coderType: 'HUMAN', status: 'INCOMPLETE', latencyR: false, quoteText: '', createdAt: postCutoffIso }).payload }),
    }), container);
    expect(blockedPost.status).toBe(409);

    const runsOverview = listProjectRunsOverview(container, projectId, runId);
    expect(runsOverview.ok).toBe(true);
    if (runsOverview.ok) {
      const callRow = runsOverview.value.activeRunCalls.find((c) => c.recordId === sbRec1);
      expect(callRow?.rawResponseText).toBe('[Hidden — blind core-check lock active]');
      expect(callRow?.inputTokens).toBe(1200);
      const feedRow = runsOverview.value.activeRunFeed?.find((f) => f.recordId === sbRec1);
      expect(feedRow?.blindLocked).toBe(true);
      expect(feedRow?.needsHuman).toBe(false);
      expect(feedRow?.verifiedQuotesCount).toBe(0);
      expect(feedRow?.durationMs).toBe(4200);
    }
    const callDetail = getRunCallDetail(container, projectId, runId, `call-${sbRec1}`);
    expect(callDetail.ok).toBe(true);
    if (callDetail.ok) {
      expect(callDetail.value.blindLocked).toBe(true);
      expect(callDetail.value.rawResponseText).toBe('');
      expect(callDetail.value.quotes).toEqual([]);
      expect(callDetail.value.inputTokens).toBe(1200);
    }

    // D38 guard rejects legacy ALL_STAGE2_INCLUDES draw while pre-draw lock / superseded sample exists
    const rejectedDraw = drawIndependentCoreSample(container, {
      projectId, seed: 'stage4-independent-core', targetSize: 5,
    });
    expect(rejectedDraw).toEqual({
      ok: false,
      code: 'CONFLICT',
      error: 'D38: legacy ALL_STAGE2_INCLUDES draw is blocked after supersession; use poolScope OTHER_METHODS_ONLY.',
    });

    const apiRejectedRes = await handlePostValidationAction(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/validation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'draw_independent_core_sample', seed: 'stage4-independent-core', targetSize: 5 }),
      }),
      container
    );
    expect(apiRejectedRes.status).toBe(409);
    const apiRejectedJson = (await apiRejectedRes.json()) as { error?: string };
    expect(apiRejectedJson.error).toBe('D38: legacy ALL_STAGE2_INCLUDES draw is blocked after supersession; use poolScope OTHER_METHODS_ONLY.');
    expect(loadIndependentCoreCheckState(container, projectId).preDrawBlindLockActive).toBe(true);
  });

  it('keeps active independent core sample blind-locked until all N drawn papers have blind human codings', async () => {
    const p = createProject(container, { name: 'M5.45a Active Sample All-N Lock', description: 'Active sample lock' });
    if (!p.ok) throw new Error('project create failed');
    const projectId = p.value.id;
    const { protocolId, codebookVersion } = seedFrozenV2Protocol(container, projectId);

    const rec1 = insertIncludedPaper(container, projectId, 'Active Core Paper 1', 'S1');
    const rec2 = insertIncludedPaper(container, projectId, 'Active Core Paper 2', 'S1');
    const ts = new Date(2026, 10, 27, 12, 0, 0, 0).toISOString();
    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-a1', projectId, recordId: rec1, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'Q1', createdAt: ts }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-a2', projectId, recordId: rec2, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'Q2', createdAt: ts }));

    const activeDraw = drawIndependentCoreSample(container, {
      projectId, seed: 'stage4-independent-core', targetSize: 2,
    });
    expect(activeDraw.ok).toBe(true);
    expect(loadIndependentCoreCheckState(container, projectId).isBlindComplete).toBe(false);

    reviewCodingRecord(container, {
      projectId, recordId: rec1, reviewerId: 'researcher', protocolVersionId: protocolId, codingRole: 'BLIND_CORE_CHECK',
      payload: makeStage4Coding({ id: 'h1', projectId, recordId: rec1, protocolVersionId: protocolId, codebookVersion, coderType: 'HUMAN', status: 'INCOMPLETE', latencyR: false, quoteText: '', createdAt: ts }).payload,
    });
    expect(loadIndependentCoreCheckState(container, projectId).isBlindComplete).toBe(false);
    expect(loadIndependentCoreCheckState(container, projectId).report?.metrics).toEqual([]);

    reviewCodingRecord(container, {
      projectId, recordId: rec2, reviewerId: 'researcher', protocolVersionId: protocolId, codingRole: 'BLIND_CORE_CHECK',
      payload: makeStage4Coding({ id: 'h2', projectId, recordId: rec2, protocolVersionId: protocolId, codebookVersion, coderType: 'HUMAN', status: 'INCOMPLETE', latencyR: true, quoteText: '', createdAt: ts }).payload,
    });
    const completeState = loadIndependentCoreCheckState(container, projectId);
    expect(completeState.isBlindComplete).toBe(true);
    expect(completeState.report?.metrics.length).toBeGreaterThan(0);

    const wbRes = await handleGetCodingWorkbench(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/coding`), container);
    const wbJson = (await wbRes.json()) as { items: Array<{ record: { id: string }; codingRecord: CodingRecordEntity | null }> };
    expect(wbJson.items.find((i) => i.record.id === rec1)?.codingRecord?.id).toBe('ai-a1');
    expect(wbJson.items.find((i) => i.record.id === rec2)?.codingRecord?.id).toBe('ai-a2');
  });
});
