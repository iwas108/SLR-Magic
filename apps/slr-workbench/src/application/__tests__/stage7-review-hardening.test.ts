import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PostReviewActionSchema } from '@/api/screening-schemas';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs, updateProtocolDraft } from '@/application/use-cases/protocol-use-cases';
import { submitHumanStage1Decision, submitHumanStage3Decision } from '@/application/use-cases/review-use-cases';
import { createStageDecisionsExportStream } from '@/application/use-cases/stage-decisions-export-use-cases';
import type { RunRecord, Stage1Payload, Stage3Payload } from '@/domain/screening/types';
import { createContainer, type AppContainer } from '@/infra/container';
import { handleReviewShortcutKeyDown, type ReviewShortcutParams } from '@/ui/screens/screening/useReviewKeyboardShortcuts';

function makeTempDirs() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-stage7-test-'));
  return { dir, dbPath: path.join(dir, 'slr.db'), backupDir: path.join(dir, 'backups') };
}

function insertTestRun(
  container: AppContainer,
  projectId: string,
  protocolVersionId: string,
  runId: string,
  stage: 'STAGE_1' | 'STAGE_3',
  recordIds: readonly string[],
  createdAt: string,
): void {
  const run: RunRecord = {
    id: runId, projectId, protocolVersionId, stage, runKind: 'PRODUCTION', provider: 'MOCK', modelId: 'mock-model',
    thinkingLevel: 'MINIMAL', temperature: null, serviceTier: null, maxOutputTokens: null, concurrency: 1, minDelayMs: 0,
    budgetCapUsd: 10, spentUsd: 0, status: 'COMPLETED', totalJobs: recordIds.length, completedJobs: recordIds.length, failedJobs: 0,
    promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, startedAt: null, finishedAt: null, createdAt,
  };
  container.screening.insertRunWithJobs(
    projectId,
    run,
    recordIds.map((r) => ({
      id: `job_${runId}_${r}`, projectId, runId, recordId: r, status: 'SUCCEEDED' as const,
      attempts: 1, lastError: null, claimedBy: 'w', claimedAt: createdAt, createdAt, updatedAt: createdAt,
    })),
  );
}

function seedResult(
  container: AppContainer,
  projectId: string,
  runId: string,
  recordId: string,
  idx: number,
  opts: {
    stage?: 'STAGE_1' | 'STAGE_3';
    needsHuman?: boolean;
    createdAt: string;
    decision?: 'INCLUDE' | 'EXCLUDE';
    codes?: string[];
  },
): void {
  const stage = opts.stage ?? 'STAGE_1';
  const callId = `call_${runId}_${recordId}`;
  container.screening.insertLlmCall(projectId, {
    id: callId, projectId, runId, jobId: `job_${runId}_${recordId}`, recordId, provider: 'MOCK',
    attemptNumber: 1, modelId: 'mock-model', thinkingLevel: 'MINIMAL', status: 'completed', errorCode: null,
    errorMessage: null, interactionId: null, serviceTier: null, temperature: null, maxOutputTokens: null,
    inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: 'h', rawResponseText: '{}', rawRequestJson: '{}',
    inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: '{}', costUsd: 0, warning: null,
    durationMs: 1, sdkVersion: null, createdAt: opts.createdAt,
  });

  if (stage === 'STAGE_1') {
    const payload: Stage1Payload = {
      criteria: {
        EC1: { reasoning: 'r', status: opts.decision === 'EXCLUDE' ? 'VIOLATED' : 'NOT_VIOLATED', quote: 'quote text' },
      },
      twin_label: 'DT_SELF', abstract_missing: false, confidence: 'HIGH',
    };
    const codes = opts.codes ?? [];
    container.screening.insertStageResult(projectId, {
      id: `sr_${idx}`, projectId, runId, llmCallId: callId, recordId, stage: 'STAGE_1',
      decision: opts.decision ?? 'INCLUDE', primaryCode: opts.decision === 'EXCLUDE' ? (codes[0] ?? 'EX-POP') : 'NONE',
      allCodes: codes, qaTotal: null, qaBand: null, needsHuman: opts.needsHuman ?? false,
      needsHumanReasons: opts.needsHuman ? ['LOW_CONFIDENCE_EXCLUDE'] : [],
      quoteChecks: [{ criterionCode: codes[0] ?? 'EC-1', quote: 'verified span text', quoteVerified: true, matchType: 'EXACT', similarityScore: 1, page: 3, matchStart: 12, matchEnd: 30 }],
      payload, derived: { decision: opts.decision ?? 'INCLUDE', primaryCode: 'NONE', allCodes: codes, needsHuman: opts.needsHuman ?? false, needsHumanReasons: [], quoteChecks: [] },
      createdAt: opts.createdAt,
    });
  } else {
    const payload: Stage3Payload = {
      items: { 'MMAT-1': { score: '1.0', reasoning: 'ok', quotes: [{ quote: 'mmat quote', location: 'p. 2' }] } },
    };
    container.screening.insertStageResult(projectId, {
      id: `sr_s3_${idx}`, projectId, runId, llmCallId: callId, recordId, stage: 'STAGE_3',
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaTotal: 4, qaBand: 'HIGH',
      needsHuman: false, needsHumanReasons: [],
      quoteChecks: [{ criterionCode: 'MMAT-1', quote: 'mmat quote', quoteVerified: true, matchType: 'EXACT', similarityScore: 1, page: 2, matchStart: 5, matchEnd: 15 }],
      payload, derived: { decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      createdAt: opts.createdAt,
    });
  }
}

describe('Stage 7 HITL review hardening', () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });

  it('supports real backward cursor pagination across NEEDS_HUMAN_FIRST, TITLE, and NEWEST_RESULT', async () => {
    const dirs = makeTempDirs();
    tempDirs.push(dirs.dir);
    const container = await createContainer({ dbPath: dirs.dbPath, backupDir: dirs.backupDir });
    const proj = createProject(container, { name: 'Pagination Project', description: 'test' });
    if (!proj.ok) throw new Error('proj failed');
    const seeded = seedProtocolFromDocs(container, proj.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const pvId = seeded.value.id;
    freezeProtocol(container, proj.value.id, pvId);

    const titles = ['Delta Study', 'Alpha Study', 'Echo Study', 'Bravo Study', 'Charlie Study'];
    const recIds: string[] = [];
    for (let i = 0; i < titles.length; i++) {
      const rec = createManualRecord(container, proj.value.id, { title: titles[i]!, authors: `Author ${i + 1}`, year: '2025' });
      if (!rec.ok || !rec.value.recordId) throw new Error('record seed failed');
      recIds.push(rec.value.recordId);
    }
    insertTestRun(container, proj.value.id, pvId, 'run_1', 'STAGE_1', recIds, '2026-01-01T00:00:00Z');
    recIds.forEach((rid, i) => {
      seedResult(container, proj.value.id, 'run_1', rid, i + 1, {
        needsHuman: i % 2 === 0,
        createdAt: `2026-01-0${i + 1}T10:00:00Z`,
      });
    });

    for (const sort of ['NEEDS_HUMAN_FIRST', 'TITLE', 'NEWEST_RESULT'] as const) {
      const p1 = container.screening.getReviewQueuePage(proj.value.id, { stage: 'STAGE_1', protocolVersionId: pvId, filter: 'ALL_SCREENED', sort, limit: 2 });
      const p2 = container.screening.getReviewQueuePage(proj.value.id, { stage: 'STAGE_1', protocolVersionId: pvId, filter: 'ALL_SCREENED', sort, limit: 2, cursor: p1.page.nextCursor! });
      const p3 = container.screening.getReviewQueuePage(proj.value.id, { stage: 'STAGE_1', protocolVersionId: pvId, filter: 'ALL_SCREENED', sort, limit: 2, cursor: p2.page.nextCursor! });

      expect(p1.items).toHaveLength(2);
      expect(p2.items).toHaveLength(2);
      expect(p3.items).toHaveLength(1);
      expect(p3.page.prevCursor).toBeTruthy();

      const backToP2 = container.screening.getReviewQueuePage(proj.value.id, { stage: 'STAGE_1', protocolVersionId: pvId, filter: 'ALL_SCREENED', sort, limit: 2, cursor: p3.page.prevCursor! });
      expect(backToP2.items.map((x) => x.record.id)).toEqual(p2.items.map((x) => x.record.id));
      expect(backToP2.page.positionOffset).toBe(2);
      expect(backToP2.page.prevCursor).toBeTruthy();

      const backToP1 = container.screening.getReviewQueuePage(proj.value.id, { stage: 'STAGE_1', protocolVersionId: pvId, filter: 'ALL_SCREENED', sort, limit: 2, cursor: backToP2.page.prevCursor! });
      expect(backToP1.items.map((x) => x.record.id)).toEqual(p1.items.map((x) => x.record.id));
      expect(backToP1.page.positionOffset).toBe(0);
    }
  });

  it('accepts custom protocol exclusion codes and custom Stage 3 QA keys end-to-end including CSV export and HITL verifiedQuotes', async () => {
    const dirs = makeTempDirs();
    tempDirs.push(dirs.dir);
    const container = await createContainer({ dbPath: dirs.dbPath, backupDir: dirs.backupDir });
    const proj = createProject(container, { name: 'Custom Criteria Project', description: 'test' });
    if (!proj.ok) throw new Error('proj failed');

    const seeded = seedProtocolFromDocs(container, proj.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const pvRes = updateProtocolDraft(container, proj.value.id, seeded.value.id, {
      criteria: [
        { code: 'EX-POP', title: 'Wrong population', stage: 'STAGE_1_TA', excludeIf: 'Non-target cohort' },
        { code: 'EX-DESIGN', title: 'Wrong study design', stage: 'STAGE_2_FT', excludeIf: 'Not empirical' },
      ],
      prompts: {
        ...seeded.value.prompts,
        stage3: {
          ...seeded.value.prompts.stage3,
          systemPrompt: [
            '**MMAT-1 Clear research question.** 2 = Yes; 1 = Partial; 0 = No.',
            '**MMAT-2 Appropriate data.** 2 = Yes; 1 = Partial; 0 = No.',
            '**MMAT-3 Complete outcomes.** 2 = Yes; 1 = Partial; 0 = No.',
          ].join('\n\n'),
        },
      },
    });
    if (!pvRes.ok) throw new Error(`pv update failed: ${pvRes.error}`);
    const pvId = pvRes.value.id;
    freezeProtocol(container, proj.value.id, pvId);

    expect(PostReviewActionSchema.safeParse({
      action: 'record_decision', recordId: 'r1', stage: 'STAGE_1', decision: 'EXCLUDE', exclusionCodes: ['EX-POP'], mode: 'STANDARD', rationale: 'Custom code works',
    }).success).toBe(true);
    expect(PostReviewActionSchema.safeParse({
      action: 'record_stage3_decision', recordId: 'r2', qaScores: { 'MMAT-1': 2, 'MMAT-2': 1, 'MMAT-3': 2 }, mode: 'STANDARD', rationale: 'MMAT score',
    }).success).toBe(true);

    const rec1 = createManualRecord(container, proj.value.id, { title: 'Custom Population Paper', authors: 'A1', year: '2025' });
    const rec2 = createManualRecord(container, proj.value.id, { title: 'Custom MMAT Paper', authors: 'A2', year: '2025' });
    if (!rec1.ok || !rec2.ok || !rec1.value.recordId || !rec2.value.recordId) throw new Error('rec failed');
    const r1 = rec1.value.recordId;
    const r2 = rec2.value.recordId;

    insertTestRun(container, proj.value.id, pvId, 'run_s1', 'STAGE_1', [r1], '2026-01-01T00:00:00Z');
    seedResult(container, proj.value.id, 'run_s1', r1, 10, {
      stage: 'STAGE_1', decision: 'EXCLUDE', codes: ['EX-POP'], createdAt: '2026-01-02T00:00:00Z',
    });
    const dec1 = submitHumanStage1Decision(container, proj.value.id, {
      recordId: r1, stage: 'STAGE_1', decision: 'EXCLUDE', exclusionCodes: ['EX-POP'],
      mode: 'STANDARD', rationale: 'Excluded via EX-POP', protocolVersionId: pvId,
    });
    expect(dec1.ok).toBe(true);

    const hitlRows = container.hitlDecisions.listByProtocolStage(proj.value.id, pvId, 1);
    expect(hitlRows).toHaveLength(1);
    expect(hitlRows[0]!.verifiedQuotes).toMatchObject([{ fieldKey: 'EX-POP', pageNumber: 3, quoteText: 'verified span text' }]);

    const s1Csv = await new Response(
      createStageDecisionsExportStream(container, proj.value.id, 'STAGE_1', pvId, { filter: 'ALL_SCREENED' }),
    ).text();
    expect(s1Csv.split('\n')[0]).toContain('expop_status');
    expect(s1Csv).toContain('EX-POP');

    insertTestRun(container, proj.value.id, pvId, 'run_s3', 'STAGE_3', [r2], '2026-01-01T00:00:00Z');
    seedResult(container, proj.value.id, 'run_s3', r2, 20, { stage: 'STAGE_3', createdAt: '2026-01-02T01:00:00Z' });
    const dec3 = submitHumanStage3Decision(container, proj.value.id, {
      recordId: r2, qaScores: { MMAT1: 1, MMAT2: 0.5, MMAT3: 1 },
      mode: 'STANDARD', rationale: 'Custom QA verified', protocolVersionId: pvId,
    });
    if (!dec3.ok) throw new Error(dec3.error);
    expect(dec3.ok).toBe(true);

    const s3Csv = await new Response(
      createStageDecisionsExportStream(container, proj.value.id, 'STAGE_3', pvId, { filter: 'ALL_SCREENED' }),
    ).text();
    expect(s3Csv.split('\n')[0]).toContain('mmat1_model_score');
    expect(s3Csv.split('\n')[0]).toContain('mmat3_human_score');
  });

  it('maps keyboard keys 1-9 positionally when custom stageCodes are provided', () => {
    const onToggleCode = vi.fn();
    const params: ReviewShortcutParams = {
      stage: 'STAGE_2', stageCodes: ['EX-POP', 'EX-DESIGN', 'EX-OUTCOME'],
      onSaveDecision: vi.fn(), onMoveSelection: vi.fn(), onSetDecision: vi.fn(), onSetCodes: vi.fn(),
      onToggleCode, onToggleFlag: vi.fn(), onToggleHelp: vi.fn(),
    };
    const mkEvt = (key: string) => ({ key, target: null, preventDefault: vi.fn(), ctrlKey: false, metaKey: false, altKey: false }) as unknown as KeyboardEvent;
    handleReviewShortcutKeyDown(mkEvt('1'), params, null);
    handleReviewShortcutKeyDown(mkEvt('2'), params, null);
    handleReviewShortcutKeyDown(mkEvt('3'), params, null);
    handleReviewShortcutKeyDown(mkEvt('4'), params, null);
    expect(onToggleCode).toHaveBeenNthCalledWith(1, 'EX-POP');
    expect(onToggleCode).toHaveBeenNthCalledWith(2, 'EX-DESIGN');
    expect(onToggleCode).toHaveBeenNthCalledWith(3, 'EX-OUTCOME');
    expect(onToggleCode).toHaveBeenCalledTimes(3);
  });
});
