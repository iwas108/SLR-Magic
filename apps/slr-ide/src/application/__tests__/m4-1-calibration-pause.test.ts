import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import {
  controlStage1Run,
  previewStage1Run,
  startStage1Run,
} from '../use-cases/run-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { WorkerRunProcessor } from '../../worker/run-processor';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { generateUlid } from '../../domain/shared/ulid';

function testUlid(): string {
  return generateUlid(Date.now(), crypto.randomBytes(10));
}

async function setupTestProject() {
  const container = await createContainer({ dbPath: ':memory:' });
  const projRes = createProject(container, {
    name: 'M4.1 Calibration Project',
    description: 'Testing calibration pause',
  });
  if (!projRes.ok) throw new Error('Failed to create test project');
  const projectId = projRes.value.id;

  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error('Failed to seed protocol');
  const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
  if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
  const protocolVersionId = freezeRes.value.id;

  return { container, projectId, protocolVersionId };
}

describe('M4.1 Application - Calibration Pause and Run Control', () => {
  it('triggers PAUSED_CALIBRATION when actual tokens exceed 1.5x estimate after 10 calls, and allows resume', async () => {
    const { container, projectId, protocolVersionId } = await setupTestProject();

    // Seed 12 records
    for (let i = 0; i < 12; i++) {
      createManualRecord(container, projectId, {
        title: `Paper ${i} for calibration test`,
        authors: 'Author',
        year: '2026',
        doi: `10.1234/cal-${i}`,
        abstract: 'Abstract content',
      });
    }

    const previewRes = previewStage1Run(container, projectId, {
      protocolVersionId,
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      targetScope: 'ALL_UNSCREENED',
    });
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;

    const startRes = await startStage1Run(container, projectId, {
      protocolVersionId,
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 100,
      confirmedEstimate: {
        estimatedCostUsd: previewRes.value.estimatedCostUsd,
        confirmationHash: previewRes.value.confirmationHash!,
      },
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    const runId = startRes.value.id;

    // Simulate 10 completed jobs with high actual token usage
    const jobs = container.screening.listJobsByRun(projectId, runId);
    container.screening.incrementRunCounters(projectId, runId, {
      completedJobs: 10,
    });

    for (let i = 0; i < 10; i++) {
      container.screening.insertLlmCall(projectId, {
        id: testUlid(),
        projectId,
        runId,
        jobId: jobs[i]!.id,
        recordId: jobs[i]!.recordId,
        attemptNumber: 1,
        provider: 'MOCK',
        modelId: 'mock-stage1-v2',
        thinkingLevel: 'LOW',
        status: 'completed',
        errorCode: null,
        errorMessage: null,
        interactionId: `call-${i}`,
        serviceTier: 'standard',
        temperature: 1.0,
        maxOutputTokens: 4096,
        inputMethod: 'text_only',
        pdfSha256: null,
        fileUri: null,
        requestHash: `hash-${i}`,
        rawResponseText: '{"decision": "INCLUDE"}',
        rawRequestJson: null,
        inputTokens: 50_000,
        outputTokens: 5_000,
        thinkingTokens: 1_000,
        cachedTokens: 0,
        usageJson: null,
        costUsd: 0.1,
        durationMs: 100,
        sdkVersion: '2.30.0',
        createdAt: '2026-10-21T12:00:00Z',
      });
    }

    // Next step triggers calibration check
    const stepRes = await executeStage1RunStep(container, projectId, runId);
    expect(stepRes.ok).toBe(true);

    const pausedRun = container.screening.findRunById(projectId, runId);
    expect(pausedRun?.status).toBe('PAUSED_CALIBRATION');

    // Resume the run
    const resumeRes = controlStage1Run(container, projectId, runId, 'RESUME');
    expect(resumeRes.ok).toBe(true);

    const resumedRun = container.screening.findRunById(projectId, runId);
    expect(resumedRun?.status).toBe('RUNNING');

    // Test pause and cancel
    const pauseRes = controlStage1Run(container, projectId, runId, 'PAUSE');
    expect(pauseRes.ok).toBe(true);
    expect(container.screening.findRunById(projectId, runId)?.status).toBe('PAUSED');

    const cancelRes = controlStage1Run(container, projectId, runId, 'CANCEL');
    expect(cancelRes.ok).toBe(true);
    expect(container.screening.findRunById(projectId, runId)?.status).toBe('CANCELLED');

    container.close();
  });

  it('transitions to PAUSING when running jobs exist, and drains to PAUSED once complete', async () => {
    const { container, projectId, protocolVersionId } = await setupTestProject();
    const rec1 = createManualRecord(container, projectId, {
      title: 'Paper 1', authors: 'Author 1', year: '2026', doi: '10.1234/drain-1', abstract: 'Abstract 1',
    });
    const rec2 = createManualRecord(container, projectId, {
      title: 'Paper 2', authors: 'Author 2', year: '2026', doi: '10.1234/drain-2', abstract: 'Abstract 2',
    });
    if (!rec1.ok || !rec2.ok || !rec1.value.recordId || !rec2.value.recordId) throw new Error('Failed to create records');

    const runId = 'run-draining-1';
    container.screening.insertRunWithJobs(
      projectId,
      {
        id: runId,
        projectId,
        protocolVersionId,
        stage: 'STAGE_1',
        runKind: 'PILOT',
        provider: 'MOCK',
        modelId: 'mock-stage1-v2',
        thinkingLevel: 'LOW',
        serviceTier: 'standard',
        temperature: null,
        maxOutputTokens: null,
        concurrency: 2,
        minDelayMs: 0,
        budgetCapUsd: 10,
        spentUsd: 0,
        status: 'RUNNING',
        totalJobs: 2,
        completedJobs: 0,
        failedJobs: 0,
        promptSha256: 'prompt-hash',
        schemaSha256: 'schema-hash',
        modelDataSha256: null,
        pdfTokensPerPage: null,
        createdAt: '2026-10-25T12:00:00Z',
        startedAt: '2026-10-25T12:00:00Z',
        finishedAt: null,
      },
      [
        {
          id: 'job-1',
          projectId,
          runId,
          recordId: rec1.value.recordId,
          status: 'RUNNING',
          attempts: 1,
          lastError: null,
          claimedBy: 'worker',
          claimedAt: '2026-10-25T12:00:01Z',
          updatedAt: '2026-10-25T12:00:01Z',
          createdAt: '2026-10-25T12:00:00Z',
        },
        {
          id: 'job-2',
          projectId,
          runId,
          recordId: rec2.value.recordId,
          status: 'QUEUED',
          attempts: 0,
          lastError: null,
          claimedBy: null,
          claimedAt: null,
          updatedAt: '2026-10-25T12:00:00Z',
          createdAt: '2026-10-25T12:00:00Z',
        },
      ]
    );

    // Pausing with job-1 in RUNNING transitions to PAUSING
    const pauseRes = controlStage1Run(container, projectId, runId, 'PAUSE');
    expect(pauseRes.ok).toBe(true);
    expect(container.screening.findRunById(projectId, runId)?.status).toBe('PAUSING');

    // Worker processActiveRunsStep drains when running jobs finish
    const processor = new WorkerRunProcessor();
    container.screening.updateJobStatus(projectId, 'job-1', {
      status: 'SUCCEEDED',
      updatedAt: '2026-10-25T12:00:05Z',
    });

    await processor.processActiveRunsStep(container);
    expect(container.screening.findRunById(projectId, runId)?.status).toBe('PAUSED');

    // Resume returns it to RUNNING
    const resumeRes = controlStage1Run(container, projectId, runId, 'RESUME');
    expect(resumeRes.ok).toBe(true);
    expect(container.screening.findRunById(projectId, runId)?.status).toBe('RUNNING');

    container.close();
  });
});
