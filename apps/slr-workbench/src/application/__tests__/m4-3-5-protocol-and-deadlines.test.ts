import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import {
  LLM_PER_CALL_DEADLINE_MS,
  STALE_RECOVERY_BUFFER_MS,
  STALE_TIMEOUT_STANDARD_MS,
  STALE_TIMEOUT_FLEX_MS,
} from '@/domain/screening/retry-policy';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs, freezeProtocol, createDraftFromParent } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { selectTargetRecordsForStage } from '../use-cases/run-cost-guard';
import { listStage1IncludedCanonicalRecords, attachManualFullText } from '../use-cases/fulltext-use-cases';
import { recordFileCheckDecision } from '../use-cases/fulltext-ingest';
import type { Stage1Payload } from '@/domain/screening/types';

async function setupTestApp(): Promise<{ container: AppContainer; projectId: string; v1Id: string; v2Id: string }> {
  const container = await createContainer({ dbPath: ':memory:', isWorker: true });
  const projRes = createProject(container, { name: 'M4.3.5 Test Project' });
  if (!projRes.ok) throw new Error(projRes.error);
  const projectId = projRes.value.id;
  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error(seedRes.error);
  const v1Res = freezeProtocol(container, projectId, seedRes.value.id);
  if (!v1Res.ok) throw new Error(v1Res.error);

  const bumpRes = createDraftFromParent(container, projectId, v1Res.value.id, {
    bumpKind: 'minor',
    changeNote: 'Version 1.1',
  });
  if (!bumpRes.ok) throw new Error(bumpRes.error);
  const v2Res = freezeProtocol(container, projectId, bumpRes.value.id);
  if (!v2Res.ok) throw new Error(v2Res.error);

  return { container, projectId, v1Id: v1Res.value.id, v2Id: v2Res.value.id };
}

describe('M4.3.5: Required Protocol Scoping & Call Deadlines', () => {
  it('1. Stage 2 eligibility uses only the active version Stage 1 decisions', async () => {
    const { container, projectId, v1Id, v2Id } = await setupTestApp();

    const recRes = createManualRecord(container, projectId, {
      title: 'Target Study on Machine Learning',
      authors: 'Smith, J.',
      year: '2024',
      abstract: 'Investigating deep neural network applications.',
    });
    expect(recRes.ok).toBe(true);
    if (!recRes.ok) throw new Error('Failed to create record');
    const recordId = recRes.value.recordId!;

    const run1Res = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: v1Id,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    if (!run1Res.ok) throw new Error(run1Res.error);
    const run1Id = run1Res.value.id;

    const run2Res = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: v2Id,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    if (!run2Res.ok) throw new Error(run2Res.error);
    const run2Id = run2Res.value.id;

    const jobs1 = container.screening.listJobsByRun(projectId, run1Id);
    const jobs2 = container.screening.listJobsByRun(projectId, run2Id);
    const nowIso = container.clock.nowIso();

    const insertCall = (id: string, runId: string, jobId: string) => {
      container.screening.insertLlmCall(projectId, {
        id,
        projectId,
        runId,
        jobId,
        recordId,
        attemptNumber: 1,
        provider: 'MOCK',
        modelId: 'mock-stage1-v2',
        thinkingLevel: 'LOW',
        status: 'completed',
        errorCode: null,
        errorMessage: null,
        interactionId: null,
        serviceTier: null,
        temperature: 1.0,
        maxOutputTokens: 1000,
        inputMethod: 'text_only',
        pdfSha256: null,
        fileUri: null,
        requestHash: `hash-${id}`,
        rawRequestJson: '{}',
        rawResponseText: '{}',
        inputTokens: 100,
        outputTokens: 50,
        thinkingTokens: 0,
        cachedTokens: 0,
        usageJson: null,
        warning: null,
        durationMs: 100,
        costUsd: 0,
        sdkVersion: '2.30.0',
        createdAt: nowIso,
      });
    };

    insertCall('call-s1-v1', run1Id, jobs1[0]!.id);
    insertCall('call-s1-v2', run2Id, jobs2[0]!.id);

    // Stage 1 result under v1: EXCLUDE
    container.screening.insertStageResult(projectId, {
      id: 'res-s1-v1',
      projectId,
      runId: run1Id,
      llmCallId: 'call-s1-v1',
      recordId,
      stage: 'STAGE_1',
      decision: 'EXCLUDE',
      primaryCode: 'EC-1',
      allCodes: ['EC-1'],
      payload: { schemaVersion: 'v2', criteria: [], confidence: 0.9 } as unknown as Stage1Payload,
      derived: {
        decision: 'EXCLUDE',
        primaryCode: 'EC-1',
        allCodes: ['EC-1'],
        needsHuman: false,
        needsHumanReasons: [],
        quoteChecks: [],
      },
      qaTotal: null,
      qaBand: null,
      needsHuman: false,
      needsHumanReasons: [],
      quoteChecks: [],
      createdAt: nowIso,
    });

    // Stage 1 result under v2: INCLUDE
    container.screening.insertStageResult(projectId, {
      id: 'res-s1-v2',
      projectId,
      runId: run2Id,
      llmCallId: 'call-s1-v2',
      recordId,
      stage: 'STAGE_1',
      decision: 'INCLUDE',
      primaryCode: null,
      allCodes: [],
      payload: { schemaVersion: 'v2', criteria: [], confidence: 0.95 } as unknown as Stage1Payload,
      derived: {
        decision: 'INCLUDE',
        primaryCode: 'NONE',
        allCodes: [],
        needsHuman: false,
        needsHumanReasons: [],
        quoteChecks: [],
      },
      qaTotal: null,
      qaBand: null,
      needsHuman: false,
      needsHumanReasons: [],
      quoteChecks: [],
      createdAt: nowIso,
    });

    // listStageResults requires protocolVersionId and returns only scoped results
    const v1Results = container.screening.listStageResults(projectId, 'STAGE_1', v1Id);
    expect(v1Results).toHaveLength(1);
    expect(v1Results[0]!.decision).toBe('EXCLUDE');

    const v2Results = container.screening.listStageResults(projectId, 'STAGE_1', v2Id);
    expect(v2Results).toHaveLength(1);
    expect(v2Results[0]!.decision).toBe('INCLUDE');

    // Cross-version list contains both
    const allResults = container.screening.listAllStageResultsAcrossVersions(projectId, 'STAGE_1');
    expect(allResults).toHaveLength(2);

    // listStage1IncludedCanonicalRecords: excluded under v1, included under v2
    const withoutFileV1 = listStage1IncludedCanonicalRecords(container, projectId, v1Id);
    expect(withoutFileV1.map((r) => r.id)).not.toContain(recordId);

    const withoutFileV2 = listStage1IncludedCanonicalRecords(container, projectId, v2Id);
    expect(withoutFileV2.map((r) => r.id)).toContain(recordId);

    // Attach valid PDF and confirm
    const pdfDoc = await PDFDocument.create();
    pdfDoc.addPage([600, 400]);
    const pdfBytes = await pdfDoc.save();
    const attachRes = await attachManualFullText(container, projectId, {
      recordId,
      fileName: 'target_study.pdf',
      rawContent: Buffer.from(pdfBytes).toString('latin1'),
    });
    expect(attachRes.ok).toBe(true);
    if (!attachRes.ok) return;

    const confirmRes = recordFileCheckDecision(container, projectId, {
      fileId: attachRes.value.file.id,
      action: 'CONFIRM',
      note: 'Verified for testing',
    });
    expect(confirmRes.ok).toBe(true);

    // Stage 2 target selection under v1.0.0: record excluded, so target count is 0
    const s2TargetsV1 = selectTargetRecordsForStage(container, projectId, 'STAGE_2', 'ALL_UNSCREENED', undefined, v1Id);
    expect(s2TargetsV1.map((r) => r.id)).not.toContain(recordId);

    // Stage 2 target selection under v1.1.0: record included, so target count contains recordId
    const s2TargetsV2 = selectTargetRecordsForStage(container, projectId, 'STAGE_2', 'ALL_UNSCREENED', undefined, v2Id);
    expect(s2TargetsV2.map((r) => r.id)).toContain(recordId);

    container.close();
  });

  it('2. Overall per-call deadline constants and stale recovery buffer', () => {
    expect(LLM_PER_CALL_DEADLINE_MS.standard).toBe(5 * 60 * 1000); // 5 min
    expect(LLM_PER_CALL_DEADLINE_MS.flex).toBe(30 * 60 * 1000); // 30 min
    expect(STALE_RECOVERY_BUFFER_MS).toBe(60 * 1000); // 1 min buffer

    // stale recovery = deadline + 1 min
    expect(STALE_TIMEOUT_STANDARD_MS).toBe(LLM_PER_CALL_DEADLINE_MS.standard + STALE_RECOVERY_BUFFER_MS);
    expect(STALE_TIMEOUT_STANDARD_MS).toBe(6 * 60 * 1000); // 6 min

    expect(STALE_TIMEOUT_FLEX_MS).toBe(LLM_PER_CALL_DEADLINE_MS.flex + STALE_RECOVERY_BUFFER_MS);
    expect(STALE_TIMEOUT_FLEX_MS).toBe(31 * 60 * 1000); // 31 min
  });
});
