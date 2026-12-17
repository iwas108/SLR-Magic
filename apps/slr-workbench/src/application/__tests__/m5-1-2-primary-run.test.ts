import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createAmendedProtocolDraft, freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { resolvePrimaryRun, validateRepeatRunPreconditions } from '../use-cases/run-repeat-validator';
import { getValidationWorkbench } from '../use-cases/validation-use-cases';
import { createRunAndJobs, insertTestRecords, insertTestResult } from './m5-1-test-helpers';
import type { RunRecord } from '@/domain/screening/types';

describe('M5.1.2 Point 4 Primary Run Preconditions, Sampling & Agreement Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m512-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('defaults to the production run when benchmark, pilot, and production runs are present', async () => {
    const projRes = createProject(container, { name: 'Default Primary Run Test' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    expect(seed.ok).toBe(true);
    const v100Id = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, v100Id);

    const v110Res = createAmendedProtocolDraft(container, project.id, v100Id, {
      bumpKind: 'minor',
      changeNote: 'Updated protocol',
    });
    expect(v110Res.ok).toBe(true);
    const v110Id = v110Res.ok ? v110Res.value.id : '';
    freezeProtocol(container, project.id, v110Id);

    insertTestRecords(container, project.id, [
      { id: 'rec-1', title: 'Paper 1' },
      { id: 'rec-2', title: 'Paper 2' },
      { id: 'rec-3', title: 'Paper 3' },
    ]);

    const nowMs = container.clock.nowMs();
    createRunAndJobs(container, project.id, 'run-bm-v100', v100Id, 'PILOT', ['rec-1'], new Date(nowMs - 50000).toISOString());
    createRunAndJobs(container, project.id, 'run-pilot-v110', v110Id, 'PILOT', ['rec-1', 'rec-2'], new Date(nowMs - 30000).toISOString());
    createRunAndJobs(container, project.id, 'run-prod-v110', v110Id, 'PRODUCTION', ['rec-1', 'rec-2', 'rec-3'], new Date(nowMs - 20000).toISOString());
    createRunAndJobs(container, project.id, 'run-conn-v110', v110Id, 'CONNECTION_TEST', ['rec-1'], new Date(nowMs - 10000).toISOString());

    const resolved = resolvePrimaryRun(container, project.id, 'STAGE_1', v110Id);
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.value.id).toBe('run-prod-v110');
      expect(resolved.value.runKind).toBe('PRODUCTION');
    }

    const named = resolvePrimaryRun(container, project.id, 'STAGE_1', v110Id, 'run-pilot-v110');
    expect(named.ok).toBe(true);
    if (named.ok) {
      expect(named.value.id).toBe('run-pilot-v110');
    }

    const notFound = resolvePrimaryRun(container, project.id, 'STAGE_1', v110Id, 'non-existent-run');
    expect(notFound.ok).toBe(false);
  });

  it('rejects a repeat whose tier is empty when the stage setting differs from the primary run', async () => {
    const projRes = createProject(container, { name: 'Effective Tier Test' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    const pvId = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, pvId);

    insertTestRecords(container, project.id, [{ id: 'rec-1', title: 'Paper 1' }]);
    const nowIso = container.clock.nowIso();

    const primaryRun: RunRecord = {
      id: 'run-primary-standard', projectId: project.id, protocolVersionId: pvId,
      stage: 'STAGE_1', runKind: 'PRODUCTION', provider: 'MOCK', modelId: 'mock-model',
      thinkingLevel: 'MINIMAL', temperature: null, serviceTier: 'standard', maxOutputTokens: 4096,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, status: 'COMPLETED',
      totalJobs: 1, completedJobs: 1, failedJobs: 0, promptSha256: 'p1', schemaSha256: 's1',
      modelDataSha256: null, pdfTokensPerPage: null, startedAt: nowIso, finishedAt: nowIso, createdAt: nowIso,
    };
    container.screening.insertRunWithJobs(project.id, primaryRun, [
      { id: 'job-1', projectId: project.id, runId: primaryRun.id, recordId: 'rec-1', status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
    ]);

    container.screening.saveProjectStageSettings(project.id, 'STAGE_1', {
      modelId: 'mock-model', serviceTier: 'flex', thinkingLevel: 'MINIMAL', maxOutputTokens: 4096, changeReason: 'Flex tier',
    }, 'researcher');

    const resEmptyTier = validateRepeatRunPreconditions(container, project.id, 'STAGE_1', {
      targetScope: 'REPEAT_SAMPLE', runKind: 'REPEAT_SAMPLE', protocolVersionId: pvId,
      provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'MINIMAL', serviceTier: undefined,
    });
    expect(resEmptyTier.ok).toBe(false);
    if (!resEmptyTier.ok) {
      expect(resEmptyTier.error).toBe('Repeat run must use the same service tier as the primary run.');
    }

    const resMatchingTier = validateRepeatRunPreconditions(container, project.id, 'STAGE_1', {
      targetScope: 'REPEAT_SAMPLE', runKind: 'REPEAT_SAMPLE', protocolVersionId: pvId,
      provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'MINIMAL', serviceTier: 'standard',
    });
    expect(resMatchingTier.ok).toBe(true);
  });

  it('draws sample containing only records screened by the named primary run', async () => {
    const projRes = createProject(container, { name: 'Sampling Isolation Test' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    const pvId = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, pvId);

    const recs = [
      { id: 'rec-a1', title: 'Paper A1' }, { id: 'rec-a2', title: 'Paper A2' }, { id: 'rec-a3', title: 'Paper A3' },
      { id: 'rec-b1', title: 'Paper B1' }, { id: 'rec-b2', title: 'Paper B2' }, { id: 'rec-b3', title: 'Paper B3' },
    ];
    insertTestRecords(container, project.id, recs);

    const nowMs = container.clock.nowMs();
    const runAId = 'run-primary-a';
    const runBId = 'run-primary-b';

    createRunAndJobs(container, project.id, runAId, pvId, 'PRODUCTION', ['rec-a1', 'rec-a2', 'rec-a3'], new Date(nowMs - 20000).toISOString());
    insertTestResult(container, project.id, { id: 'res-a1', runId: runAId, recordId: 'rec-a1', decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: new Date(nowMs - 20000).toISOString() });
    insertTestResult(container, project.id, { id: 'res-a2', runId: runAId, recordId: 'rec-a2', decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], nowIso: new Date(nowMs - 20000).toISOString() });
    insertTestResult(container, project.id, { id: 'res-a3', runId: runAId, recordId: 'rec-a3', decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: new Date(nowMs - 20000).toISOString() });

    createRunAndJobs(container, project.id, runBId, pvId, 'PILOT', ['rec-b1', 'rec-b2', 'rec-b3'], new Date(nowMs - 10000).toISOString());
    insertTestResult(container, project.id, { id: 'res-b1', runId: runBId, recordId: 'rec-b1', decision: 'EXCLUDE', primaryCode: 'EC-2', allCodes: ['EC-2'], nowIso: new Date(nowMs - 10000).toISOString() });
    insertTestResult(container, project.id, { id: 'res-b2', runId: runBId, recordId: 'rec-b2', decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: new Date(nowMs - 10000).toISOString() });
    insertTestResult(container, project.id, { id: 'res-b3', runId: runBId, recordId: 'rec-b3', decision: 'EXCLUDE', primaryCode: 'EC-3', allCodes: ['EC-3'], nowIso: new Date(nowMs - 10000).toISOString() });

    const baseInput = { protocolVersionId: pvId, runKind: 'REPEAT_SAMPLE' as const, targetScope: 'REPEAT_SAMPLE' as const, maxRecords: 2, provider: 'MOCK' as const, modelId: 'mock-model', thinkingLevel: 'MINIMAL', concurrency: 1, minDelayMs: 0, budgetCapUsd: 10 };
    const resA = await startStage1Run(container, project.id, { ...baseInput, primaryRunId: runAId, sampleSeed: 'seed-a' });
    expect(resA.ok).toBe(true);
    if (!resA.ok) return;

    expect(resA.value.primaryRunId).toBe(runAId);
    const jobsA = container.screening.listJobsByRun(project.id, resA.value.id);
    expect(jobsA.length).toBe(2);
    for (const job of jobsA) {
      expect(['rec-a1', 'rec-a2', 'rec-a3']).toContain(job.recordId);
      expect(['rec-b1', 'rec-b2', 'rec-b3']).not.toContain(job.recordId);
    }

    const resB = await startStage1Run(container, project.id, { ...baseInput, primaryRunId: runBId, sampleSeed: 'seed-b' });
    expect(resB.ok).toBe(true);
    if (!resB.ok) return;

    expect(resB.value.primaryRunId).toBe(runBId);
    const jobsB = container.screening.listJobsByRun(project.id, resB.value.id);
    expect(jobsB.length).toBe(2);
    for (const job of jobsB) {
      expect(['rec-b1', 'rec-b2', 'rec-b3']).toContain(job.recordId);
      expect(['rec-a1', 'rec-a2', 'rec-a3']).not.toContain(job.recordId);
    }
  });

  it('compares repeat run validation agreement with the named primary run results', async () => {
    const projRes = createProject(container, { name: 'Validation Agreement Named Primary' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    const pvId = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, pvId);

    insertTestRecords(container, project.id, [{ id: 'rec-1', title: 'Paper 1' }, { id: 'rec-2', title: 'Paper 2' }]);

    const nowMs = container.clock.nowMs();
    const runPrimaryId = 'run-target-primary';
    const runOtherId = 'run-other-primary';

    createRunAndJobs(container, project.id, runPrimaryId, pvId, 'PRODUCTION', ['rec-1', 'rec-2'], new Date(nowMs - 30000).toISOString());
    insertTestResult(container, project.id, { id: 'res-p1', runId: runPrimaryId, recordId: 'rec-1', decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: new Date(nowMs - 30000).toISOString() });
    insertTestResult(container, project.id, { id: 'res-p2', runId: runPrimaryId, recordId: 'rec-2', decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], nowIso: new Date(nowMs - 30000).toISOString() });

    createRunAndJobs(container, project.id, runOtherId, pvId, 'PILOT', ['rec-1', 'rec-2'], new Date(nowMs - 20000).toISOString());
    insertTestResult(container, project.id, { id: 'res-o1', runId: runOtherId, recordId: 'rec-1', decision: 'EXCLUDE', primaryCode: 'EC-2', allCodes: ['EC-2'], nowIso: new Date(nowMs - 20000).toISOString() });
    insertTestResult(container, project.id, { id: 'res-o2', runId: runOtherId, recordId: 'rec-2', decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: new Date(nowMs - 20000).toISOString() });

    const repeatRunId = 'run-repeat-1';
    createRunAndJobs(container, project.id, repeatRunId, pvId, 'REPEAT_SAMPLE', ['rec-1', 'rec-2'], new Date(nowMs - 10000).toISOString());
    container.auditEvents.insertProjectScoped(project.id, {
      id: 'aud-rep-1', eventType: 'RUN_STARTED', entityType: 'run', entityId: repeatRunId,
      payloadJson: JSON.stringify({ primaryRunId: runPrimaryId, sampleSeed: 'seed-repeat' }),
      createdAt: new Date(nowMs - 10000).toISOString(),
    });

    insertTestResult(container, project.id, { id: 'res-r1', runId: repeatRunId, recordId: 'rec-1', decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: new Date(nowMs - 10000).toISOString() });
    insertTestResult(container, project.id, { id: 'res-r2', runId: repeatRunId, recordId: 'rec-2', decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], nowIso: new Date(nowMs - 10000).toISOString() });

    const wbRes = getValidationWorkbench(container, project.id);
    expect(wbRes.ok).toBe(true);
    if (!wbRes.ok) return;

    expect(wbRes.value.repeatRunStage1.matrix.total).toBe(2);
    expect(wbRes.value.repeatRunStage1.percentAgreement).toBe(1);
  });
});
