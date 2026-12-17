import { describe, expect, it } from 'vitest';
import type { ScreeningStage } from '@/domain/screening/types';
import { setupBatchTestEnv, testBatchUlid } from '@/test-support/m5-38-test-setup';
import { processBatchRunStep } from '../use-cases/batch-run-executor';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { previewStage1Run } from '../use-cases/run-preview-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';

function seedFlexCall(params: {
  container: Awaited<ReturnType<typeof setupBatchTestEnv>>['container'];
  projectId: string;
  protocolId: string;
  recordId: string;
  stage: ScreeningStage;
  thinkingLevel: 'LOW' | 'HIGH';
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  count: number;
}) {
  const { container, projectId, protocolId, recordId, stage, thinkingLevel } = params;
  const pastRunId = testBatchUlid();
  const pastJobId = testBatchUlid();
  container.screening.insertRunWithJobs(
    projectId,
    {
      id: pastRunId,
      projectId,
      protocolVersionId: protocolId,
      stage,
      runKind: 'PILOT',
      provider: 'GEMINI',
      modelId: 'gemini-4-argon',
      thinkingLevel,
      temperature: 1,
      serviceTier: 'flex',
      maxOutputTokens: 16384,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      spentUsd: 0.05,
      status: 'COMPLETED',
      totalJobs: params.count,
      completedJobs: params.count,
      failedJobs: 0,
      promptSha256: 'a'.repeat(64),
      schemaSha256: 'b'.repeat(64),
      modelDataSha256: 'c'.repeat(64),
      pdfTokensPerPage: 560,
      createdAt: '2026-12-01T10:00:00Z',
      startedAt: '2026-12-01T10:00:00Z',
      finishedAt: '2026-12-01T10:05:00Z',
    },
    [
      {
        id: pastJobId,
        projectId,
        runId: pastRunId,
        recordId,
        status: 'SUCCEEDED',
        attempts: 1,
        lastError: null,
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:01:00Z',
      },
    ]
  );

  for (let i = 0; i < params.count; i += 1) {
    container.screening.insertLlmCall(projectId, {
      id: testBatchUlid(),
      projectId,
      runId: pastRunId,
      jobId: pastJobId,
      recordId,
      attemptNumber: 1,
      provider: 'GEMINI',
      modelId: 'gemini-4-argon',
      thinkingLevel,
      serviceTier: 'flex',
      temperature: 1,
      maxOutputTokens: 16384,
      status: 'completed',
      errorCode: null,
      errorMessage: null,
      interactionId: `flex-${stage}-${testBatchUlid()}`,
      inputMethod: stage === 'STAGE_1' ? 'text_only' : 'files',
      pdfSha256: null,
      fileUri: null,
      requestHash: `hash-${stage}-${testBatchUlid()}`,
      rawResponseText: '{}',
      rawRequestJson: '{}',
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      thinkingTokens: params.thinkingTokens,
      cachedTokens: 0,
      usageJson: JSON.stringify({
        total_input_tokens: params.inputTokens,
        total_output_tokens: params.outputTokens,
        total_thought_tokens: params.thinkingTokens,
      }),
      warning: null,
      costUsd: 0.005,
      durationMs: 120,
      sdkVersion: '2.30.0',
      createdAt: '2026-12-01T10:02:00Z',
    });
  }
}

describe('M5.44 Batch cost estimates from measured usage & budget guard', () => {
  it('Stage 1 Batch falls back to defaults below 20 calls, then matches Flex measured per-call usage at >= 20 calls', async () => {
    const { container, project, protocol, rec1 } = await setupBatchTestEnv({
      clockIso: '2026-12-02T10:00:00Z',
    });

    seedFlexCall({
      container, projectId: project.id, protocolId: protocol.id, recordId: rec1.recordId!,
      stage: 'STAGE_1', thinkingLevel: 'HIGH', inputTokens: 1200, outputTokens: 250, thinkingTokens: 350, count: 19,
    });

    const previewOpts = {
      protocolVersionId: protocol.id, stage: 'STAGE_1' as const, targetScope: 'ALL_UNSCREENED' as const,
      provider: 'GEMINI' as const, modelId: 'gemini-4-argon', thinkingLevel: 'HIGH' as const, temperature: 1, maxOutputTokens: 16384,
    };

    const batchBefore20 = previewStage1Run(container, project.id, { ...previewOpts, serviceTier: 'batch' });
    expect(batchBefore20.ok).toBe(true);
    if (!batchBefore20.ok) return;
    expect(batchBefore20.value.estimateSource).toBe('TEXT_LENGTH');
    expect(batchBefore20.value.pastCallCount).toBe(19);

    seedFlexCall({
      container, projectId: project.id, protocolId: protocol.id, recordId: rec1.recordId!,
      stage: 'STAGE_1', thinkingLevel: 'HIGH', inputTokens: 1200, outputTokens: 250, thinkingTokens: 350, count: 1,
    });

    const flexAfter20 = previewStage1Run(container, project.id, { ...previewOpts, serviceTier: 'flex' });
    const batchAfter20 = previewStage1Run(container, project.id, { ...previewOpts, serviceTier: 'batch' });
    expect(flexAfter20.ok && batchAfter20.ok).toBe(true);
    if (!flexAfter20.ok || !batchAfter20.ok) return;

    expect(batchAfter20.value.estimateSource).toBe('PAST_USAGE');
    expect(batchAfter20.value.estimateSourceLabel).toBe('from 20 past calls');
    expect(batchAfter20.value.pastCallCount).toBe(20);
    // 2 target records * (1200 in, 250+350=600 out), NOT HIGH default 3000 thinking / 1000 output
    expect(batchAfter20.value.estimatedInputTokens).toBe(2400);
    expect(batchAfter20.value.estimatedOutputTokens).toBe(1200);
    expect(batchAfter20.value.estimatedInputTokens).toBe(flexAfter20.value.estimatedInputTokens);
    expect(batchAfter20.value.estimatedOutputTokens).toBe(flexAfter20.value.estimatedOutputTokens);
    expect(batchAfter20.value.estimatedCostUsd).toBe(flexAfter20.value.estimatedCostUsd);
    container.close();
  });

  it('Stage 4 Batch pools measured Flex usage instead of restricting to service_tier = batch', async () => {
    const { container, project, protocol, rec1 } = await setupBatchTestEnv({
      clockIso: '2026-12-02T10:00:00Z',
    });

    seedFlexCall({
      container, projectId: project.id, protocolId: protocol.id, recordId: rec1.recordId!,
      stage: 'STAGE_4', thinkingLevel: 'LOW', inputTokens: 6000, outputTokens: 800, thinkingTokens: 400, count: 1,
    });

    const stats = container.screening.getPastUsageStats(project.id, {
      stage: 'STAGE_4', modelId: 'gemini-4-argon', serviceTier: 'batch', thinkingLevel: 'LOW',
    });
    expect(stats.callCount).toBe(1);
    expect(stats.meanOutputTokens).toBe(800);
    expect(stats.meanThinkingTokens).toBe(400);
    container.close();
  });

  it('batch submit budget guard checks est.estimatedCostUsd (allows budget between estimatedCostUsd and worstCaseCostUsd)', async () => {
    const { container, project, protocol } = await setupBatchTestEnv({
      clockIso: '2026-12-02T10:00:00Z',
    });
    const r3 = createManualRecord(container, project.id, {
      title: 'Extra Record', authors: 'Lee', year: '2025', abstract: 'Edge twin latency measurement.',
    });
    expect(r3.ok).toBe(true);

    const previewRes = previewStage1Run(container, project.id, {
      protocolVersionId: protocol.id, stage: 'STAGE_1', targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'LOW',
      serviceTier: 'batch', temperature: 0, maxOutputTokens: 4096,
    });
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;

    const betweenEstAndWorst = Number(
      ((previewRes.value.estimatedCostUsd + previewRes.value.worstCaseCostUsd!) / 2).toFixed(4)
    );
    expect(betweenEstAndWorst).toBeGreaterThan(previewRes.value.estimatedCostUsd);
    expect(betweenEstAndWorst).toBeLessThan(previewRes.value.worstCaseCostUsd!);

    const startRes = await startStage1Run(container, project.id, {
      protocolVersionId: protocol.id, stage: 'STAGE_1', runKind: 'PILOT', targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'LOW', serviceTier: 'batch',
      temperature: 0, maxOutputTokens: 4096, concurrency: 1, minDelayMs: 0,
      budgetCapUsd: betweenEstAndWorst,
      confirmedEstimate: {
        estimatedCostUsd: previewRes.value.estimatedCostUsd,
        confirmationHash: previewRes.value.confirmationHash!,
      },
      departureReason: 'Budget between estimated and worst case',
      skipPreRunBackup: true,
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    const step = await processBatchRunStep(container, project.id, startRes.value.id, { pollIntervalMs: 0 });
    expect(step.action).toBe('SUBMITTED');
    expect(container.screening.findRunById(project.id, startRes.value.id)?.status).toBe('RUNNING');
    container.close();
  });
});
