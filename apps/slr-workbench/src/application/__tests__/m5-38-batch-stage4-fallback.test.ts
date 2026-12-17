import { describe, expect, it } from 'vitest';
import { controlStage1Run } from '../use-cases/run-lifecycle-use-cases';
import { processBatchRunStep } from '../use-cases/batch-run-executor';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { cleanupBatchFiles } from '../use-cases/batch-run-cleanup';
import { setupBatchTestEnv, testBatchUlid } from '@/test-support/m5-38-test-setup';

describe('M5.38 Stage 4 Batch Cutoff Fallback & Cancel', () => {
  it('auto-requeues Stage 4 OUTPUT_TOKEN_CUTOFF to researcher-selected fallback tier (standard) live streaming', async () => {
    const { container, mockBatch, project, protocol, rec1 } = await setupBatchTestEnv();

    const runId = testBatchUlid();
    const jobId = testBatchUlid();
    const nowIso = container.clock.nowIso();
    container.screening.insertRunWithJobs(
      project.id,
      {
        id: runId,
        projectId: project.id,
        protocolVersionId: protocol.id,
        stage: 'STAGE_4',
        runKind: 'PILOT',
        provider: 'MOCK',
        modelId: 'gemini-4-argon',
        thinkingLevel: 'HIGH',
        temperature: 0,
        serviceTier: 'batch',
        batchFallbackTier: 'standard',
        maxOutputTokens: 65536,
        stream: true,
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 10,
        spentUsd: 0,
        status: 'RUNNING',
        totalJobs: 1,
        completedJobs: 0,
        failedJobs: 0,
        promptSha256: 'p',
        schemaSha256: 's',
        modelDataSha256: null,
        pdfTokensPerPage: 560,
        createdAt: nowIso,
        startedAt: nowIso,
        finishedAt: null,
      },
      [
        {
          id: jobId,
          projectId: project.id,
          runId,
          recordId: rec1.recordId!,
          status: 'QUEUED',
          attempts: 0,
          lastError: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ]
    );

    const batchJobId = testBatchUlid();
    mockBatch.itemOverridesByKey.set(jobId, {
      finishReason: 'MAX_TOKENS',
      rawResponseText: '{"partial": true',
      inputTokens: 1000,
      outputTokens: 32000,
      thinkingTokens: 768,
    });
    const submitted = await mockBatch.submitBatch({
      modelId: 'gemini-4-argon',
      displayName: 'stage4-cutoff-test',
      requests: [
        {
          key: jobId,
          sanitizedRequestJson: '{}',
          request: {
            systemInstruction: { parts: [{ text: 'sys' }] },
            contents: [{ role: 'user', parts: [{ text: 'usr' }] }],
            generationConfig: {
              maxOutputTokens: 32768,
              responseMimeType: 'application/json',
              responseJsonSchema: {},
            },
          },
        },
      ],
    });
    container.screening.insertBatchJob?.(project.id, {
      id: batchJobId,
      projectId: project.id,
      runId,
      batchName: submitted.batchName,
      stage: 'STAGE_4',
      state: 'PENDING',
      inputFileName: submitted.inputFileName,
      outputFileName: null,
      uploadedPdfFiles: [],
      requestCount: 1,
      succeededCount: 0,
      failedCount: 0,
      submittedAt: nowIso,
      completedAt: null,
      lastPolledAt: null,
      errorMessage: null,
      filesDeletedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    container.screening.claimJobsForBatch?.(project.id, [jobId], batchJobId, nowIso);

    const res = await processBatchRunStep(container, project.id, runId, { pollIntervalMs: 0 });
    expect(res.action).toBe('INGESTED');

    const jobsAfter = container.screening.listJobsByRun(project.id, runId);
    expect(jobsAfter[0]!.status).toBe('QUEUED');
    expect(jobsAfter[0]!.fallbackMode).toBe('LIVE_STREAMING');
    expect(container.screening.findRunById(project.id, runId)!.status).toBe('RUNNING');

    const calls = container.screening.listLlmCallsByRun(project.id, runId);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.status).toBe('incomplete');
    expect(calls[0]!.errorCode).toBe('OUTPUT_TOKEN_CUTOFF');
    expect(calls[0]!.batchJobId).toBe(batchJobId);

    const cancelRes = controlStage1Run(container, project.id, runId, 'CANCEL');
    expect(cancelRes.ok).toBe(true);
    expect(container.screening.findRunById(project.id, runId)!.status).toBe('CANCELLED');
    await cleanupBatchFiles({
      deps: container,
      batchProvider: mockBatch,
      projectId: project.id,
      batchJob: container.screening.findBatchJobById!(project.id, batchJobId)!,
    });
    expect(typeof executeStage1RunStep).toBe('function');
    container.close();
  });
});
