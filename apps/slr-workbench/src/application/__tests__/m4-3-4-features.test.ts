import { describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { isRetryableErrorCode, evaluateRetryDecision } from '@/domain/screening/retry-policy';
import { MockLlmProvider } from '@/test-support/llm/mock-llm-provider';
import { applyCapacityPenalty, applySuccessStepUp, computeEffectiveConcurrency } from '@/domain/screening/adaptive-concurrency';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs, freezeProtocol, createDraftFromParent } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { retryFailedJobsForRun } from '../use-cases/run-retry-failed-use-cases';
import { getStage1ReviewWorkbench } from '../use-cases/review-use-cases';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { selectTargetRecordsForStage } from '../use-cases/run-cost-guard';
import type { Stage1Payload } from '@/domain/screening/types';

async function setupTestApp(): Promise<{ container: AppContainer; projectId: string; v1Id: string; v2Id: string }> {
  const container = await createContainer({ dbPath: ':memory:', isWorker: true });
  const projRes = createProject(container, { name: 'M4.3.4 Test Project' });
  if (!projRes.ok) throw new Error(projRes.error);
  const projectId = projRes.value.id;
  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error(seedRes.error);
  const v1Res = freezeProtocol(container, projectId, seedRes.value.id);
  if (!v1Res.ok) throw new Error(v1Res.error);

  const bumpRes = createDraftFromParent(container, projectId, v1Res.value.id, {
    bumpKind: 'minor', changeNote: 'Version 1.1',
  });
  if (!bumpRes.ok) throw new Error(bumpRes.error);
  const v2Res = freezeProtocol(container, projectId, bumpRes.value.id);
  if (!v2Res.ok) throw new Error(v2Res.error);

  return { container, projectId, v1Id: v1Res.value.id, v2Id: v2Res.value.id };
}

describe('M4.3.4: 504 retryable, Retry failed jobs, Adaptive Flex, and Protocol scoping', () => {
  it('1. 504 and GATEWAY_TIMEOUT are retryable and simulated by provider', async () => {
    expect(isRetryableErrorCode('504')).toBe(true);
    expect(isRetryableErrorCode('GATEWAY_TIMEOUT')).toBe(true);

    const decision504 = evaluateRetryDecision({
      attemptNumber: 1, maxAttempts: 3, errorCodeOrStatus: '504',
    });
    expect(decision504.shouldRetry).toBe(true);

    const decisionGateway = evaluateRetryDecision({
      attemptNumber: 1, maxAttempts: 3, errorCodeOrStatus: 'GATEWAY_TIMEOUT',
    });
    expect(decisionGateway.shouldRetry).toBe(true);

    const mockProvider = new MockLlmProvider();
    const res = await mockProvider.generate({
      stage: 'STAGE_1',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      systemPrompt: 'test',
      userPrompt: 'Screen record [SIMULATE_LLM_504]',
      responseSchema: {},
      recordId: 'rec-1',
      attemptNumber: 1,
    });
    expect(res.status).toBe('error');
    if (res.status === 'error') {
      expect(res.errorCode).toBe('504');
      expect(res.retryable).toBe(true);
    }
  });

  it('2. Retry failed jobs action: resets FAILED jobs to QUEUED and resumes run', async () => {
    const { container, projectId, v1Id } = await setupTestApp();
    const recRes = createManualRecord(container, projectId, {
      title: 'Failed Job Test Record', authors: 'Smith J', year: '2024',
    });
    if (!recRes.ok) throw new Error(recRes.error);

    const runRes = await startStage1Run(container, projectId, {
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
    if (!runRes.ok) throw new Error(runRes.error);
    const runId = runRes.value.id;

    const jobs = container.screening.listJobsByRun(projectId, runId);
    expect(jobs.length).toBeGreaterThan(0);
    const job = jobs[0]!;

    const nowIso = container.clock.nowIso();
    container.screening.updateJobStatus(projectId, job.id, {
      status: 'FAILED', attempts: 3, lastError: 'Simulated 504 gateway timeout', updatedAt: nowIso,
    });
    container.screening.updateRunStatusAndCounters(projectId, runId, { status: 'COMPLETED' });

    const beforeRetryJobs = container.screening.listJobsByRun(projectId, runId);
    expect(beforeRetryJobs[0]!.status).toBe('FAILED');

    const retryRes = retryFailedJobsForRun(container, projectId, runId);
    expect(retryRes.ok).toBe(true);

    const afterRetryJobs = container.screening.listJobsByRun(projectId, runId);
    expect(afterRetryJobs[0]!.status).toBe('QUEUED');
    expect(afterRetryJobs[0]!.attempts).toBe(0);

    const updatedRun = container.screening.findRunById(projectId, runId);
    expect(updatedRun?.status).toBe('RUNNING');

    const cannotRetryWhileRunning = retryFailedJobsForRun(container, projectId, runId);
    expect(cannotRetryWhileRunning.ok).toBe(false);
  });

  it('3. Adaptive Flex concurrency: halves on 503/504 and steps back up on success', () => {
    const t0Ms = new Date('2026-10-23T12:00:00Z').getTime();
    let state = applyCapacityPenalty(8, t0Ms);
    expect(state.effectiveConcurrency).toBe(4);
    expect(state.penaltyUntilMs).toBe(t0Ms + 10 * 60 * 1000);

    state = applyCapacityPenalty(state.effectiveConcurrency, t0Ms);
    expect(state.effectiveConcurrency).toBe(2);

    state = applyCapacityPenalty(state.effectiveConcurrency, t0Ms);
    expect(state.effectiveConcurrency).toBe(1);

    state = applyCapacityPenalty(state.effectiveConcurrency, t0Ms);
    expect(state.effectiveConcurrency).toBe(1);

    state = applySuccessStepUp(state, 8, t0Ms);
    expect(state.effectiveConcurrency).toBe(2);
    state = applySuccessStepUp(state, 8, t0Ms);
    expect(state.effectiveConcurrency).toBe(3);

    const tAfter10mMs = t0Ms + 11 * 60 * 1000;
    const eff = computeEffectiveConcurrency(state, 8, tAfter10mMs);
    expect(eff).toBe(8);
  });

  it('4. Protocol-version scoping: EXCLUDE under v1.0.0 and INCLUDE under v1.1.0', async () => {
    const { container, projectId, v1Id, v2Id } = await setupTestApp();
    const recRes = createManualRecord(container, projectId, {
      title: 'Scoping Test Record', authors: 'Doe A', year: '2024',
    });
    if (!recRes.ok) throw new Error(recRes.error);
    const recordId = recRes.value.recordId!;

    const run1 = await startStage1Run(container, projectId, {
      stage: 'STAGE_1', protocolVersionId: v1Id, runKind: 'PILOT',
      provider: 'MOCK', modelId: 'mock-stage1-v2', thinkingLevel: 'LOW',
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 0, targetScope: 'ALL_UNSCREENED',
    });
    if (!run1.ok) throw new Error(run1.error);

    const run2 = await startStage1Run(container, projectId, {
      stage: 'STAGE_1', protocolVersionId: v2Id, runKind: 'PILOT',
      provider: 'MOCK', modelId: 'mock-stage1-v2', thinkingLevel: 'LOW',
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 0, targetScope: 'ALL_UNSCREENED',
    });
    if (!run2.ok) throw new Error(run2.error);

    const nowIso = new Date().toISOString();
    const jobs1 = container.screening.listJobsByRun(projectId, run1.value.id);
    const jobs2 = container.screening.listJobsByRun(projectId, run2.value.id);

    const insertCall = (id: string, runId: string, jobId: string) => {
      container.screening.insertLlmCall(projectId, {
        id, projectId, runId, jobId, recordId, attemptNumber: 1, provider: 'MOCK',
        modelId: 'mock-stage1-v2', thinkingLevel: 'LOW', status: 'completed',
        errorCode: null, errorMessage: null, interactionId: null, serviceTier: null,
        temperature: 1.0, maxOutputTokens: 1000, inputMethod: 'text_only',
        pdfSha256: null, fileUri: null, requestHash: `hash-${id}`,
        rawRequestJson: '{}', rawResponseText: '{}', inputTokens: 100, outputTokens: 50,
        thinkingTokens: 0, cachedTokens: 0, usageJson: null, warning: null,
        durationMs: 100, costUsd: 0, sdkVersion: '2.30.0', createdAt: nowIso,
      });
    };
    insertCall('call-1', run1.value.id, jobs1[0]!.id);
    insertCall('call-2', run2.value.id, jobs2[0]!.id);

    container.screening.insertStageResult(projectId, {
      id: 'res-v1', projectId, runId: run1.value.id, llmCallId: 'call-1', recordId, stage: 'STAGE_1',
      decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'],
      payload: { schemaVersion: 'v2', criteria: [], confidence: 0.9 } as unknown as Stage1Payload,
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: nowIso,
    });

    container.screening.insertStageResult(projectId, {
      id: 'res-v2', projectId, runId: run2.value.id, llmCallId: 'call-2', recordId, stage: 'STAGE_1',
      decision: 'INCLUDE', primaryCode: null, allCodes: [],
      payload: { schemaVersion: 'v2', criteria: [], confidence: 0.95 } as unknown as Stage1Payload,
      derived: { decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: nowIso,
    });

    const revV1Res = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_1', filter: 'ALL_SCREENED', protocolVersionId: v1Id });
    expect(revV1Res.ok).toBe(true);
    if (!revV1Res.ok) return;
    expect(revV1Res.value.items.length).toBe(1);
    expect(revV1Res.value.items[0]!.status.effectiveDecision).toBe('EXCLUDE');
    expect(revV1Res.value.items[0]!.status.effectivePrimaryCode).toBe('EC-1');

    const revV2Res = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_1', filter: 'ALL_SCREENED', protocolVersionId: v2Id });
    expect(revV2Res.ok).toBe(true);
    if (!revV2Res.ok) return;
    expect(revV2Res.value.items.length).toBe(1);
    expect(revV2Res.value.items[0]!.status.effectiveDecision).toBe('INCLUDE');

    const prismaV1Res = getPrismaFlowDiagram(container, projectId, v1Id);
    expect(prismaV1Res.ok).toBe(true);
    if (!prismaV1Res.ok) return;
    expect(prismaV1Res.value.metrics.otherStage1Excluded).toBe(1);

    const prismaV2Res = getPrismaFlowDiagram(container, projectId, v2Id);
    expect(prismaV2Res.ok).toBe(true);
    if (!prismaV2Res.ok) return;
    expect(prismaV2Res.value.metrics.otherStage1Excluded).toBe(0);

    const targetsV1 = selectTargetRecordsForStage(container, projectId, 'STAGE_1', 'ALL_UNSCREENED', 10, v1Id);
    expect(targetsV1.find((r) => r.id === recordId)).toBeUndefined();

    const targetsV3 = selectTargetRecordsForStage(container, projectId, 'STAGE_1', 'ALL_UNSCREENED', 10, 'other-version-id');
    expect(targetsV3.find((r) => r.id === recordId)).toBeDefined();
  });
});
