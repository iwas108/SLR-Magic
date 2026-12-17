import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { controlStage1Run, listProjectRunsOverview } from '../use-cases/run-lifecycle-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';

describe('Cancel STOPPED_BUDGET runs and control transitions', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-cancel-budget-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projRes = createProject(container, {
      name: 'Cancel Budget Test',
      description: 'Testing cancelling STOPPED_BUDGET runs',
    });
    if (!projRes.ok) throw new Error('Failed to create test project');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = freezeRes.value.id;

    createManualRecord(container, projectId, {
      title: 'Paper A',
      authors: 'Author A',
      year: '2026',
      doi: '10.1000/cb-1',
      abstract: 'Abstract A',
    });
    createManualRecord(container, projectId, {
      title: 'Paper B',
      authors: 'Author B',
      year: '2026',
      doi: '10.1000/cb-2',
      abstract: 'Abstract B',
    });
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('cancels a STOPPED_BUDGET run, closes remaining queued jobs, surfaces stop reason, and records RUN_CANCELLED', async () => {
    const startRes = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 20,
      targetScope: 'ALL_CANONICAL',
      skipPreRunBackup: true,
    });
    if (!startRes.ok) throw new Error(startRes.error);
    const runId = startRes.value.id;

    const stopReason =
      'Budget cap reached: spent $0.0000 + reserved $0.0000 + next call estimated $21.5000 > cap $20.00';
    container.screening.updateRunStatusAndCounters(projectId, runId, {
      status: 'STOPPED_BUDGET',
      finishedAt: '2026-11-27T12:00:00.000Z',
    });
    container.auditEvents.insertProjectScoped(projectId, {
      id: '01J000000000000000000BUDG1',
      eventType: 'RUN_STOPPED_BUDGET',
      entityType: 'run',
      entityId: runId,
      payloadJson: JSON.stringify({
        reason: stopReason,
        spentUsd: 0,
        budgetCapUsd: 20,
      }),
      createdAt: '2026-11-27T12:00:00.000Z',
    });

    const beforeOverview = listProjectRunsOverview(container, projectId, runId);
    expect(beforeOverview.ok).toBe(true);
    if (!beforeOverview.ok) return;
    expect(beforeOverview.value.activeRunStopReason).toBe(stopReason);
    expect(beforeOverview.value.activeRunTelemetry?.queuedJobs).toBe(2);

    const cancelRes = controlStage1Run(container, projectId, runId, 'CANCEL');
    expect(cancelRes.ok).toBe(true);
    if (!cancelRes.ok) return;
    expect(cancelRes.value.status).toBe('CANCELLED');
    expect(cancelRes.value.finishedAt).toBeTruthy();

    const jobs = container.screening.listJobsByRun(projectId, runId);
    expect(jobs).toHaveLength(2);
    expect(jobs.every((j) => j.status === 'CANCELLED')).toBe(true);

    const afterOverview = listProjectRunsOverview(container, projectId, runId);
    expect(afterOverview.ok).toBe(true);
    if (!afterOverview.ok) return;
    expect(afterOverview.value.activeRunStopReason).toBeNull();
    expect(afterOverview.value.activeRunTelemetry?.queuedJobs).toBe(0);

    const cancelEvent = container.auditEvents
      .listByProject(projectId)
      .find((e) => e.entityId === runId && e.eventType === 'RUN_CANCELLED');
    expect(cancelEvent).toBeDefined();
    expect(JSON.parse(cancelEvent!.payloadJson)).toMatchObject({
      previousStatus: 'STOPPED_BUDGET',
      status: 'CANCELLED',
    });
  });

  it('cancels batch-claimed RUNNING jobs when cancelling a STOPPED_BUDGET batch run', async () => {
    const now = '2026-11-27T12:00:00.000Z';
    const recs = container.identification.listRecords(projectId);
    const runId = '01J00000000000000000BATCH1';

    container.screening.insertRunWithJobs(
      projectId,
      {
        id: runId,
        projectId,
        protocolVersionId: frozenProtocolId,
        stage: 'STAGE_1',
        runKind: 'PRODUCTION',
        provider: 'MOCK',
        modelId: 'mock-stage1',
        thinkingLevel: 'LOW',
        temperature: null,
        serviceTier: 'batch',
        maxOutputTokens: 4096,
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 10,
        spentUsd: 0,
        status: 'STOPPED_BUDGET',
        totalJobs: 2,
        completedJobs: 0,
        failedJobs: 0,
        promptSha256: 'p',
        schemaSha256: 's',
        modelDataSha256: null,
        pdfTokensPerPage: null,
        createdAt: now,
        startedAt: now,
        finishedAt: now,
      },
      [
        {
          id: '01J00000000000000000BJOB01',
          projectId,
          runId,
          recordId: recs[0]!.id,
          status: 'RUNNING',
          attempts: 1,
          lastError: null,
          claimedBy: 'batch:b1',
          claimedAt: now,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: '01J00000000000000000BJOB02',
          projectId,
          runId,
          recordId: recs[1]!.id,
          status: 'QUEUED',
          attempts: 0,
          lastError: null,
          claimedBy: null,
          claimedAt: null,
          createdAt: now,
          updatedAt: now,
        },
      ]
    );

    const cancelRes = controlStage1Run(container, projectId, runId, 'CANCEL');
    expect(cancelRes.ok).toBe(true);
    const jobs = container.screening.listJobsByRun(projectId, runId);
    expect(jobs.every((j) => j.status === 'CANCELLED')).toBe(true);
  });

  it('rejects invalid control transitions with CONFLICT', async () => {
    const startRes = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      targetScope: 'ALL_CANONICAL',
      skipPreRunBackup: true,
    });
    if (!startRes.ok) throw new Error(startRes.error);
    const runId = startRes.value.id;

    container.screening.updateRunStatusAndCounters(projectId, runId, {
      status: 'STOPPED_BUDGET',
      finishedAt: '2026-11-27T12:00:00.000Z',
    });

    const resumeBudgetStopped = controlStage1Run(container, projectId, runId, 'RESUME');
    expect(resumeBudgetStopped.ok).toBe(false);
    if (!resumeBudgetStopped.ok) expect(resumeBudgetStopped.code).toBe('CONFLICT');

    const pauseBudgetStopped = controlStage1Run(container, projectId, runId, 'PAUSE');
    expect(pauseBudgetStopped.ok).toBe(false);
    if (!pauseBudgetStopped.ok) expect(pauseBudgetStopped.code).toBe('CONFLICT');

    const cancelOk = controlStage1Run(container, projectId, runId, 'CANCEL');
    expect(cancelOk.ok).toBe(true);

    const cancelAlreadyCancelled = controlStage1Run(container, projectId, runId, 'CANCEL');
    expect(cancelAlreadyCancelled.ok).toBe(false);
    if (!cancelAlreadyCancelled.ok) expect(cancelAlreadyCancelled.code).toBe('CONFLICT');

    container.screening.updateRunStatusAndCounters(projectId, runId, { status: 'COMPLETED' });
    const cancelCompleted = controlStage1Run(container, projectId, runId, 'CANCEL');
    expect(cancelCompleted.ok).toBe(false);
    if (!cancelCompleted.ok) expect(cancelCompleted.code).toBe('CONFLICT');

    container.screening.updateRunStatusAndCounters(projectId, runId, { status: 'FAILED' });
    const cancelFailed = controlStage1Run(container, projectId, runId, 'CANCEL');
    expect(cancelFailed.ok).toBe(false);
    if (!cancelFailed.ok) expect(cancelFailed.code).toBe('CONFLICT');
  });
});
