import { describe, expect, it } from 'vitest';
import { previewStage1Run } from '../use-cases/run-preview-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { listProjectRunsOverview } from '../use-cases/run-lifecycle-use-cases';
import { processBatchRunStep } from '../use-cases/batch-run-executor';
import { setupBatchTestEnv } from '@/test-support/m5-38-test-setup';

describe('M5.38 Gemini Batch API Run Mode', () => {
  it('submits, polls, ingests Stage 1 batch run, records batchJobId and submit-time price, and deletes Files API files', async () => {
    const { container, mockBatch, project, protocol } = await setupBatchTestEnv({
      clockIso: '2026-12-02T10:00:00Z',
    });

    const previewRes = previewStage1Run(container, project.id, {
      protocolVersionId: protocol.id,
      stage: 'STAGE_1',
      targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI',
      modelId: 'gemini-4-argon',
      thinkingLevel: 'LOW',
      serviceTier: 'batch',
      temperature: 0,
      maxOutputTokens: 4096,
    });
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;
    expect(previewRes.value.worstCaseCostUsd).toBeGreaterThan(previewRes.value.estimatedCostUsd);

    const startRes = await startStage1Run(container, project.id, {
      protocolVersionId: protocol.id,
      stage: 'STAGE_1',
      runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI',
      modelId: 'gemini-4-argon',
      thinkingLevel: 'LOW',
      serviceTier: 'batch',
      temperature: 0,
      maxOutputTokens: 4096,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      confirmedEstimate: {
        estimatedCostUsd: previewRes.value.estimatedCostUsd,
        confirmationHash: previewRes.value.confirmationHash!,
      },
      departureReason: 'Batch delivery tier for pilot',
      skipPreRunBackup: true,
    });
    if (!startRes.ok) throw new Error(`startRes failed: ${startRes.error}`);
    const runId = startRes.value.id;

    const step1 = await processBatchRunStep(container, project.id, runId, { pollIntervalMs: 0 });
    expect(step1.action).toBe('SUBMITTED');

    expect(container.screening.resetStaleRunningJobs(project.id, '2099-01-01T00:00:00Z', container.clock.nowIso())).toBe(0);
    expect(container.screening.resetAbandonedRunningJobs(project.id, 999999, container.clock.nowIso()).resetCount).toBe(0);

    const step2 = await processBatchRunStep(container, project.id, runId, { pollIntervalMs: 0 });
    expect(step2.action).toBe('INGESTED');

    const finalRun = container.screening.findRunById(project.id, runId)!;
    expect(finalRun.status).toBe('COMPLETED');
    expect(finalRun.completedJobs).toBe(2);

    const calls = container.screening.listLlmCallsByRun(project.id, runId);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.batchJobId).toBeTruthy();
    expect(calls[0]!.serviceTier).toBe('batch');
    expect(calls[0]!.costUsd).toBeCloseTo(0.002, 6);

    expect(mockBatch.deletedFiles.length).toBeGreaterThanOrEqual(2);
    const overview = listProjectRunsOverview(container, project.id, runId);
    expect(overview.ok).toBe(true);
    if (overview.ok) {
      expect(overview.value.activeRunBatchJobs?.[0]?.state).toBe('INGESTED');
      expect(overview.value.activeRunBatchJobs?.[0]?.filesDeletedAt).toBeTruthy();
    }
    container.close();
  });

  it('handles partial item errors as D34 NOT_ASSESSED while ingesting sibling successes', async () => {
    const { container, mockBatch, project, protocol } = await setupBatchTestEnv();
    mockBatch.itemOverridesByIndex.set(0, {
      error: { code: 500, message: 'Internal item failure' },
    });

    const previewRes = previewStage1Run(container, project.id, {
      protocolVersionId: protocol.id,
      stage: 'STAGE_1',
      targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI',
      modelId: 'gemini-4-argon',
      thinkingLevel: 'LOW',
      serviceTier: 'batch',
      temperature: 0,
      maxOutputTokens: 4096,
    });
    if (!previewRes.ok) throw new Error(previewRes.error);

    const startRes = await startStage1Run(container, project.id, {
      protocolVersionId: protocol.id,
      stage: 'STAGE_1',
      runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI',
      modelId: 'gemini-4-argon',
      thinkingLevel: 'LOW',
      serviceTier: 'batch',
      temperature: 0,
      maxOutputTokens: 4096,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      confirmedEstimate: {
        estimatedCostUsd: previewRes.value.estimatedCostUsd,
        confirmationHash: previewRes.value.confirmationHash!,
      },
      departureReason: 'Batch partial error test',
      skipPreRunBackup: true,
    });
    if (!startRes.ok) throw new Error(`startRes failed: ${startRes.error}`);
    const runId = startRes.value.id;

    await processBatchRunStep(container, project.id, runId, { pollIntervalMs: 0 });
    await processBatchRunStep(container, project.id, runId, { pollIntervalMs: 0 });

    const results = container.screening.listStageResultsByRun(project.id, runId);
    expect(results).toHaveLength(2);
    expect(results.some((r) => r.outcomeStatus === 'NOT_ASSESSED' && r.errorCode === 'LLM_HTTP_ERROR')).toBe(true);
    expect(results.some((r) => r.outcomeStatus === 'ASSESSED')).toBe(true);
    container.close();
  });

  it('enforces estimated-cost budget cap at batch submit time', async () => {
    const { container, project, protocol } = await setupBatchTestEnv();
    const previewRes = previewStage1Run(container, project.id, {
      protocolVersionId: protocol.id,
      stage: 'STAGE_1',
      targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI',
      modelId: 'gemini-4-argon',
      thinkingLevel: 'LOW',
      serviceTier: 'batch',
      temperature: 0,
      maxOutputTokens: 4096,
    });
    if (!previewRes.ok) throw new Error(previewRes.error);

    const startRes = await startStage1Run(container, project.id, {
      protocolVersionId: protocol.id,
      stage: 'STAGE_1',
      runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI',
      modelId: 'gemini-4-argon',
      thinkingLevel: 'LOW',
      serviceTier: 'batch',
      temperature: 0,
      maxOutputTokens: 4096,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0.001,
      confirmedEstimate: {
        estimatedCostUsd: previewRes.value.estimatedCostUsd,
        confirmationHash: previewRes.value.confirmationHash!,
      },
      departureReason: 'Budget cap test',
      skipPreRunBackup: true,
    });
    if (!startRes.ok) throw new Error(`startRes failed: ${startRes.error}`);

    const step = await processBatchRunStep(container, project.id, startRes.value.id, { pollIntervalMs: 0 });
    expect(step.action).toBe('FAILED');
    expect(container.screening.findRunById(project.id, startRes.value.id)!.status).toBe('STOPPED_BUDGET');
    container.close();
  });
});
