import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { generateUlid } from '@/domain/shared/ulid';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { initProjectStageSettings } from '../use-cases/stage-settings-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import {
  previewRetryFailedJobsForRun,
  retryFailedJobsForRun,
} from '../use-cases/run-retry-failed-use-cases';

let seq = 1;
function testUlid(): string {
  const bytes = new Uint8Array(10);
  bytes[0] = (seq >> 8) & 0xff;
  bytes[1] = seq & 0xff;
  bytes[2] = Math.floor(Math.random() * 256);
  bytes[3] = Math.floor(Math.random() * 256);
  seq++;
  return generateUlid(Date.now(), bytes);
}

describe('M5.35 Run Retry and Overload Backoff', () => {
  async function setupTestProject() {
    const container = await createContainer({ dbPath: ':memory:' });
    const project = {
      id: testUlid(),
      name: 'Run Retry Project',
      description: 'Testing run retry and backoff',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    container.projects.insert(project);
    initProjectStageSettings(container, project.id);
    const seeded = seedProtocolFromDocs(container, project.id);
    if (!seeded.ok) throw new Error('Failed to seed protocol');
    const frozen = freezeProtocol(container, project.id, seeded.value.id);
    if (!frozen.ok) throw new Error('Failed to freeze protocol');

    const recRes1 = createManualRecord(container, project.id, {
      title: 'Study 1 Overload Fail',
      authors: 'Author 1',
      year: '2024',
      venue: 'Journal 1',
    });
    const recRes2 = createManualRecord(container, project.id, {
      title: 'Study 2 Success',
      authors: 'Author 2',
      year: '2024',
      venue: 'Journal 2',
    });
    const recRes3 = createManualRecord(container, project.id, {
      title: 'Study 3 Human Reviewed',
      authors: 'Author 3',
      year: '2024',
      venue: 'Journal 3',
    });

    if (!recRes1.ok || !recRes2.ok || !recRes3.ok || !recRes1.value.recordId || !recRes2.value.recordId || !recRes3.value.recordId) {
      throw new Error('Failed to create manual records');
    }

    return {
      container,
      projectId: project.id,
      protocolId: frozen.value.id,
      rec1: recRes1.value.recordId,
      rec2: recRes2.value.recordId,
      rec3: recRes3.value.recordId,
    };
  }

  it('previewRetryFailedJobsForRun and retryFailedJobsForRun correctly filter candidates and preserve settings', async () => {
    const { container, projectId, protocolId, rec1, rec2, rec3 } = await setupTestProject();
    const runId = testUlid();
    const nowIso = new Date().toISOString();

    // Insert completed human decision on rec3
    container.screening.insertHumanDecision(projectId, {
      id: testUlid(), projectId, recordId: rec3, protocolVersionId: protocolId, stage: 'STAGE_1',
      mode: 'STANDARD', sampleId: null, decision: 'INCLUDE', primaryCode: null, allCodes: [],
      qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'Verified relevant by human', createdAt: nowIso,
    });

    const rec1JobId = testUlid();
    const rec2JobId = testUlid();
    const rec3JobId = testUlid();

    // Insert run with concurrency 5, model gemini-2.5-flash
    container.screening.insertRunWithJobs(
      projectId,
      {
        id: runId, projectId, protocolVersionId: protocolId, stage: 'STAGE_1', runKind: 'PRODUCTION',
        provider: 'GEMINI', modelId: 'gemini-2.5-flash', serviceTier: 'standard', thinkingLevel: 'HIGH',
        temperature: 0.5, maxOutputTokens: 2048, stream: true, budgetCapUsd: 10.0, spentUsd: 0.05,
        totalJobs: 3, completedJobs: 1, failedJobs: 2, concurrency: 5, minDelayMs: 0,
        promptSha256: 'a'.repeat(64), schemaSha256: 'b'.repeat(64), modelDataSha256: null,
        pdfTokensPerPage: null, status: 'FAILED', createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      },
      [
        {
          id: rec1JobId, projectId, runId, recordId: rec1, status: 'FAILED', attempts: 3,
          lastError: 'Gemini 503 high demand', lastErrorCode: 'LLM_HTTP_ERROR', claimedBy: null, claimedAt: null, createdAt: nowIso, updatedAt: nowIso,
        },
        {
          id: rec2JobId, projectId, runId, recordId: rec2, status: 'SUCCEEDED', attempts: 1,
          lastError: null, lastErrorCode: null, claimedBy: null, claimedAt: null, createdAt: nowIso, updatedAt: nowIso,
        },
        {
          id: rec3JobId, projectId, runId, recordId: rec3, status: 'FAILED', attempts: 3,
          lastError: '503 overload', lastErrorCode: '503', claimedBy: null, claimedAt: null, createdAt: nowIso, updatedAt: nowIso,
        },
      ]
    );

    // Also add valid llm_call and stage_result for rec2
    const callId = testUlid();
    container.screening.insertLlmCall(projectId, {
      id: callId, projectId, runId, jobId: rec2JobId, recordId: rec2, attemptNumber: 1,
      provider: 'GEMINI', modelId: 'gemini-2.5-flash', thinkingLevel: 'HIGH', status: 'completed',
      errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'standard',
      temperature: 0.5, maxOutputTokens: 2048, inputMethod: 'text_only', pdfSha256: null,
      fileUri: null, requestHash: 'hash-rec-2', rawResponseText: '{"decision":"INCLUDE"}',
      rawRequestJson: '{}', inputTokens: 500, outputTokens: 200, thinkingTokens: 100,
      cachedTokens: 0, usageJson: null, warning: null, costUsd: 0.01, durationMs: 120,
      streamed: true, segments: 1, sdkVersion: '2.0.0', createdAt: nowIso,
    });

    container.screening.insertStageResult(projectId, {
      id: testUlid(), projectId, recordId: rec2, runId, llmCallId: callId, stage: 'STAGE_1',
      outcomeStatus: 'ASSESSED', decision: 'INCLUDE', primaryCode: null, allCodes: [],
      qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [],
      payload: { decision: 'INCLUDE', confidence: 'HIGH' },
      derived: { decision: 'INCLUDE', primaryCode: null, allCodes: [] },
      quoteChecks: [], createdAt: nowIso,
    });

    // 1. Preview retry
    const preview = previewRetryFailedJobsForRun(container, projectId, runId);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    expect(preview.value.retryableCount).toBe(1); // rec1 only
    expect(preview.value.skippedCount).toBe(1); // rec3 (human decision)
    expect(preview.value.skippedReasons.humanDecision).toBe(1);
    expect(preview.value.concurrency).toBe(5);
    expect(preview.value.modelId).toBe('gemini-2.5-flash');
    expect(preview.value.serviceTier).toBe('standard');
    expect(preview.value.thinkingLevel).toBe('HIGH');
    expect(preview.value.stream).toBe(true);
    expect(preview.value.estimatedCostUsd).toBeGreaterThanOrEqual(0);

    // 2. Reject increasing concurrency
    const badRetry = retryFailedJobsForRun(container, projectId, runId, { concurrency: 10 });
    expect(badRetry.ok).toBe(false);
    if (badRetry.ok) throw new Error('Expected badRetry to fail');
    expect(badRetry.error).toContain('concurrency cannot be increased');

    // 3. Reject retry if another run is active
    const activeRunId = testUlid();
    container.screening.insertRunWithJobs(
      projectId,
      {
        id: activeRunId,
        projectId,
        protocolVersionId: protocolId,
        stage: 'STAGE_1',
        runKind: 'PRODUCTION',
        provider: 'GEMINI',
        modelId: 'gemini-2.5-flash',
        serviceTier: 'standard',
        thinkingLevel: 'HIGH',
        temperature: 0.5,
        maxOutputTokens: 2048,
        stream: true,
        budgetCapUsd: 5.0,
        spentUsd: 0,
        totalJobs: 1,
        completedJobs: 0,
        failedJobs: 0,
        concurrency: 2,
        minDelayMs: 0,
        promptSha256: 'a'.repeat(64),
        schemaSha256: 'b'.repeat(64),
        modelDataSha256: null,
        pdfTokensPerPage: null,
        status: 'RUNNING',
        createdAt: nowIso,
        startedAt: nowIso,
        finishedAt: null,
      },
      []
    );

    const activeConflict = retryFailedJobsForRun(container, projectId, runId, { concurrency: 3 });
    expect(activeConflict.ok).toBe(false);
    if (activeConflict.ok) throw new Error('Expected activeConflict to fail');
    expect(activeConflict.code).toBe('CONFLICT');

    // Cancel active run
    container.screening.updateRunStatusAndCounters(projectId, activeRunId, { status: 'CANCELLED', finishedAt: nowIso });

    // 4. Retry with lower concurrency (3)
    const retryRes = retryFailedJobsForRun(container, projectId, runId, { concurrency: 3 });
    expect(retryRes.ok).toBe(true);
    if (!retryRes.ok) return;

    expect(retryRes.value.status).toBe('RUNNING');
    expect(retryRes.value.concurrency).toBe(3);
    expect(retryRes.value.modelId).toBe('gemini-2.5-flash');

    // Verify rec1 job is requeued
    const jobs = container.screening.getRunOverviewJobs!(projectId, runId, 10);
    const rec1Job = jobs.find((j) => j.recordId === rec1);
    expect(rec1Job?.status).toBe('QUEUED');
    expect(rec1Job?.attempts).toBe(0);

    // rec2 and rec3 jobs were not requeued
    const rec2Job = jobs.find((j) => j.recordId === rec2);
    expect(rec2Job?.status).toBe('SUCCEEDED');
    const rec3Job = jobs.find((j) => j.recordId === rec3);
    expect(rec3Job?.status).toBe('FAILED');

    container.close();
  });

  it('validates retry use case error branches (unknown run, running status, invalid options)', async () => {
    const { container, projectId, protocolId } = await setupTestProject();
    const runId = testUlid();
    const nowIso = new Date().toISOString();

    container.screening.insertRunWithJobs(projectId, {
      id: runId, projectId, protocolVersionId: protocolId, stage: 'STAGE_1', runKind: 'PRODUCTION',
      modelId: 'gemini-2.5-flash', provider: 'GEMINI', serviceTier: 'standard',
      thinkingLevel: 'LOW', temperature: 1.0, maxOutputTokens: 2048, stream: false,
      concurrency: 5, minDelayMs: 0, promptSha256: 'a'.repeat(64), schemaSha256: 'b'.repeat(64),
      modelDataSha256: null, pdfTokensPerPage: null,
      totalJobs: 1, completedJobs: 0, failedJobs: 0, budgetCapUsd: 10, spentUsd: 0, status: 'RUNNING',
      createdAt: nowIso, startedAt: nowIso, finishedAt: null,
    }, []);

    const errCode = (res: { ok: boolean; code?: string }) => (!res.ok ? res.code : undefined);

    // 1. Unknown run
    const notFoundPreview = previewRetryFailedJobsForRun(container, projectId, 'non-existent');
    expect(notFoundPreview.ok).toBe(false);
    expect(errCode(notFoundPreview)).toBe('NOT_FOUND');
    const notFoundRetry = retryFailedJobsForRun(container, projectId, 'non-existent');
    expect(notFoundRetry.ok).toBe(false);
    expect(errCode(notFoundRetry)).toBe('NOT_FOUND');

    // 2. Run currently RUNNING
    const runningPreview = previewRetryFailedJobsForRun(container, projectId, runId);
    expect(runningPreview.ok).toBe(false);
    expect(errCode(runningPreview)).toBe('VALIDATION_ERROR');
    const runningRetry = retryFailedJobsForRun(container, projectId, runId);
    expect(runningRetry.ok).toBe(false);
    expect(errCode(runningRetry)).toBe('VALIDATION_ERROR');

    // Mark run as COMPLETED with 0 retryable jobs
    container.screening.updateRunStatusAndCounters(projectId, runId, { status: 'COMPLETED', finishedAt: nowIso });

    // 3. Invalid options: maxOutputTokens <= 0
    expect(errCode(retryFailedJobsForRun(container, projectId, runId, { maxOutputTokens: -10 }))).toBe('VALIDATION_ERROR');
    // 4. Invalid options: concurrency < 1
    expect(errCode(retryFailedJobsForRun(container, projectId, runId, { concurrency: 0 }))).toBe('VALIDATION_ERROR');
    // 5. Invalid options: concurrency > run.concurrency (5)
    expect(errCode(retryFailedJobsForRun(container, projectId, runId, { concurrency: 10 }))).toBe('VALIDATION_ERROR');
    // 6. Zero retryable jobs
    expect(errCode(retryFailedJobsForRun(container, projectId, runId))).toBe('VALIDATION_ERROR');

    container.close();
  });
});
