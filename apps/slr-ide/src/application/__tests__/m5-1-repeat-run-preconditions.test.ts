import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { resolveSampleSeed, validateRepeatRunPreconditions } from '../use-cases/run-repeat-validator';
import {
  createRunAndJobs,
  insertTestRecords,
  insertTestResult,
} from './m5-1-test-helpers';

describe('M5.1.1 Repeat Run Preconditions & Target Scope Guard Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m511-pre-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('rejects RANDOM_SAMPLE with zero unscreened records and creates no jobs', async () => {
    const projRes = createProject(container, { name: 'Random Sample Zero Unscreened' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    expect(seed.ok).toBe(true);
    const pvId = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, pvId);

    const recordData = [
      { id: 'rec-001', title: 'Paper 1' },
      { id: 'rec-002', title: 'Paper 2' },
    ];
    insertTestRecords(container, project.id, recordData);

    const nowIso = container.clock.nowIso();
    const primaryRunId = 'run-primary-1';
    createRunAndJobs(container, project.id, primaryRunId, pvId, 'PRODUCTION', ['rec-001', 'rec-002'], nowIso);

    insertTestResult(container, project.id, {
      id: 'res-1', runId: primaryRunId, recordId: 'rec-001',
      decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso,
    });
    insertTestResult(container, project.id, {
      id: 'res-2', runId: primaryRunId, recordId: 'rec-002',
      decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], nowIso,
    });

    const initialRuns = container.screening.listRuns(project.id);
    expect(initialRuns.length).toBe(1);

    const res = await startStage1Run(container, project.id, {
      protocolVersionId: pvId,
      runKind: 'PILOT',
      targetScope: 'RANDOM_SAMPLE',
      maxRecords: 1,
      sampleSeed: 'seed-42',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('VALIDATION_ERROR');
      expect(res.error).toBe('No unscreened records. Use Repeat sample for a repeat run.');
    }

    const runsAfter = container.screening.listRuns(project.id);
    expect(runsAfter.length).toBe(1);
  });

  it('rejects target REPEAT_SAMPLE with kind PRODUCTION', async () => {
    const projRes = createProject(container, { name: 'Target REPEAT_SAMPLE Kind PRODUCTION' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    expect(seed.ok).toBe(true);
    const pvId = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, pvId);

    const res = await startStage1Run(container, project.id, {
      protocolVersionId: pvId,
      runKind: 'PRODUCTION',
      targetScope: 'REPEAT_SAMPLE',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('VALIDATION_ERROR');
      expect(res.error).toContain('Target REPEAT_SAMPLE requires run kind REPEAT_SAMPLE.');
    }
  });

  it('rejects a repeat run with a different model or thinking level from the primary run', async () => {
    const projRes = createProject(container, { name: 'Repeat Run Setting Mismatch' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    expect(seed.ok).toBe(true);
    const pvId = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, pvId);

    insertTestRecords(container, project.id, [{ id: 'rec-001', title: 'Paper 1' }]);
    const nowIso = container.clock.nowIso();
    const primaryRunId = 'run-primary-1';
    createRunAndJobs(container, project.id, primaryRunId, pvId, 'PRODUCTION', ['rec-001'], nowIso);
    insertTestResult(container, project.id, {
      id: 'res-1', runId: primaryRunId, recordId: 'rec-001',
      decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso,
    });

    // Mismatched model
    const resModel = await startStage1Run(container, project.id, {
      protocolVersionId: pvId,
      runKind: 'REPEAT_SAMPLE',
      targetScope: 'REPEAT_SAMPLE',
      provider: 'MOCK',
      modelId: 'mock-other-model',
      thinkingLevel: 'MINIMAL',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    expect(resModel.ok).toBe(false);
    if (!resModel.ok) {
      expect(resModel.code).toBe('VALIDATION_ERROR');
      expect(resModel.error).toContain('Repeat run must use the same model as the primary run.');
    }

    // Mismatched thinking level
    const resThinking = await startStage1Run(container, project.id, {
      protocolVersionId: pvId,
      runKind: 'REPEAT_SAMPLE',
      targetScope: 'REPEAT_SAMPLE',
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'HIGH',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    expect(resThinking.ok).toBe(false);
    if (!resThinking.ok) {
      expect(resThinking.code).toBe('VALIDATION_ERROR');
      expect(resThinking.error).toContain('Repeat run must use the same thinking level as the primary run.');
    }
  });

  it('stores generated seed on a repeat run when none is provided', async () => {
    const projRes = createProject(container, { name: 'Repeat Run Generated Seed' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    expect(seed.ok).toBe(true);
    const pvId = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, pvId);

    insertTestRecords(container, project.id, [{ id: 'rec-001', title: 'Paper 1' }]);
    const nowIso = container.clock.nowIso();
    const primaryRunId = 'run-primary-1';
    createRunAndJobs(container, project.id, primaryRunId, pvId, 'PRODUCTION', ['rec-001'], nowIso);
    insertTestResult(container, project.id, {
      id: 'res-1', runId: primaryRunId, recordId: 'rec-001',
      decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso,
    });

    const res = await startStage1Run(container, project.id, {
      protocolVersionId: pvId,
      runKind: 'REPEAT_SAMPLE',
      targetScope: 'REPEAT_SAMPLE',
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'MINIMAL',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.sampleSeed).toBeDefined();
    expect(typeof res.value.sampleSeed).toBe('string');
    expect(res.value.sampleSeed).toMatch(/^repeat-\d{4}-\d{2}-\d{2}-[a-z0-9]+$/);

    const fetchedRun = container.screening.findRunById(project.id, res.value.id);
    expect(fetchedRun).not.toBeNull();
    expect(fetchedRun?.sampleSeed).toBe(res.value.sampleSeed);
  });

  it('covers resolveSampleSeed and all precondition validation branches directly', async () => {
    const seed1 = resolveSampleSeed(container, '  custom-seed-1  ');
    expect(seed1).toBe('custom-seed-1');
    const seed2 = resolveSampleSeed(container, '');
    expect(seed2).toMatch(/^repeat-\d{4}-\d{2}-\d{2}-[a-z0-9]+$/);

    const projRes = createProject(container, { name: 'Direct Preconditions Test' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    const pvId = seed.ok ? seed.value.id : '';

    const res1 = validateRepeatRunPreconditions(container, project.id, 'STAGE_1', {
      targetScope: 'ALL_UNSCREENED',
      runKind: 'REPEAT_SAMPLE',
      protocolVersionId: pvId,
      provider: 'MOCK',
      modelId: 'm1',
    });
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.error).toBe('Run kind REPEAT_SAMPLE requires target scope REPEAT_SAMPLE.');
    }

    const res2 = validateRepeatRunPreconditions(container, project.id, 'STAGE_1', {
      targetScope: 'REPEAT_SAMPLE',
      runKind: 'REPEAT_SAMPLE',
      protocolVersionId: pvId,
      provider: 'MOCK',
      modelId: 'm1',
    });
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.error).toBe('No primary run found for this stage to repeat.');
    }

    const nowIso = container.clock.nowIso();
    insertTestRecords(container, project.id, [{ id: 'rec-1', title: 'Paper 1' }]);
    createRunAndJobs(container, project.id, 'run-p1', pvId, 'PRODUCTION', ['rec-1'], nowIso);

    const res3 = validateRepeatRunPreconditions(container, project.id, 'STAGE_1', {
      targetScope: 'REPEAT_SAMPLE',
      runKind: 'REPEAT_SAMPLE',
      protocolVersionId: 'other-pv',
      provider: 'MOCK',
      modelId: 'mock-model',
    });
    expect(res3.ok).toBe(false);
    if (!res3.ok) {
      expect(res3.error).toContain('same protocol version');
    }

    // Matching repeat validation
    const resOk = validateRepeatRunPreconditions(container, project.id, 'STAGE_1', {
      targetScope: 'REPEAT_SAMPLE',
      runKind: 'REPEAT_SAMPLE',
      protocolVersionId: pvId,
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'MINIMAL',
    });
    expect(resOk.ok).toBe(true);
  });
});
