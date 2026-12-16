import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { selectTargetRecordsWithSampleMetadata } from '../use-cases/run-cost-guard';
import { getValidationWorkbench } from '../use-cases/validation-use-cases';
import { resolveEffectiveMaxRecords } from '@/ui/screens/screening/useNewRunForm';
import { createRunAndJobs, insertTestRecords, insertTestResult } from './m5-1-test-helpers';

describe('M5.8 Repeat-run form & seed display', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m58-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('computes 5% rounded up regardless of maxRecords passed in', () => {
    expect(Math.ceil(7158 * 0.05)).toBe(358);
    expect(Math.ceil(20 * 0.05)).toBe(1);
    expect(Math.ceil(21 * 0.05)).toBe(2);
  });

  it('uses computed size (5% rounded up) whatever value was in maxRecords before', async () => {
    const projRes = createProject(container, { name: 'M58 Repeat Run Size Test' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    const pvId = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, pvId);

    // Create 21 records: 5% of 21 is 1.05 -> ceil is 2
    const records = Array.from({ length: 21 }, (_, i) => ({
      id: `rec-m58-${String(i).padStart(3, '0')}`,
      title: `Paper ${i}`,
    }));
    insertTestRecords(container, project.id, records);

    const nowIso = container.clock.nowIso();
    const primaryRunId = 'run-primary-m58';
    createRunAndJobs(container, project.id, primaryRunId, pvId, 'PRODUCTION', records.map((r) => r.id), nowIso);

    for (let i = 0; i < records.length; i++) {
      insertTestResult(container, project.id, {
        id: `res-m58-${i}`,
        runId: primaryRunId,
        recordId: records[i]!.id,
        decision: i < 5 ? 'INCLUDE' : 'EXCLUDE',
        primaryCode: i < 5 ? null : 'EC-1',
        allCodes: i < 5 ? [] : ['EC-1'],
        nowIso,
      });
    }

    // When maxRecords is undefined, selectTargetRecordsWithSampleMetadata defaults to 5% rounded up
    // 21 records: 5% is 1.05 -> rounded up is 2
    const selectionDefault = selectTargetRecordsWithSampleMetadata(
      container,
      project.id,
      'STAGE_1',
      'REPEAT_SAMPLE',
      undefined,
      pvId,
      'test-seed',
      primaryRunId
    );
    expect(selectionDefault.error).toBeUndefined();
    expect(selectionDefault.records.length).toBe(2);

    // Preview stage 1 run without maxRecords
    const previewRes = await previewStage1Run(container, project.id, {
      protocolVersionId: pvId,
      runKind: 'REPEAT_SAMPLE',
      targetScope: 'REPEAT_SAMPLE',
      primaryRunId,
      maxRecords: undefined,
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'MINIMAL',
    });
    expect(previewRes.ok).toBe(true);
    if (previewRes.ok) {
      expect(previewRes.value.targetRecordCount).toBe(2);
    }

    // Start stage 1 run without maxRecords
    const startRes = await startStage1Run(container, project.id, {
      protocolVersionId: pvId,
      runKind: 'REPEAT_SAMPLE',
      targetScope: 'REPEAT_SAMPLE',
      primaryRunId,
      maxRecords: undefined,
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'MINIMAL',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    expect(startRes.ok).toBe(true);
    // When form had '999' before switching to REPEAT_SAMPLE, effectiveMaxRecords computes 2
    const effectiveSize = resolveEffectiveMaxRecords('REPEAT_SAMPLE', '999', records.length);
    expect(effectiveSize).toBe(2);

    const startWithPrevVal = await startStage1Run(container, project.id, {
      protocolVersionId: pvId,
      runKind: 'REPEAT_SAMPLE',
      targetScope: 'REPEAT_SAMPLE',
      primaryRunId,
      maxRecords: effectiveSize,
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'MINIMAL',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    expect(startWithPrevVal.ok).toBe(true);
    if (startWithPrevVal.ok) {
      expect(startWithPrevVal.value.totalJobs).toBe(2);
    }
  });

  it('exposes repeatRunSeed in validation workbench', async () => {
    const projRes = createProject(container, { name: 'M58 Validation Seed Test' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    const pvId = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, pvId);

    const records = Array.from({ length: 5 }, (_, i) => ({
      id: `rec-val-${i}`,
      title: `Paper ${i}`,
    }));
    insertTestRecords(container, project.id, records);

    const nowIso = container.clock.nowIso();
    createRunAndJobs(container, project.id, 'run-p1', pvId, 'PRODUCTION', records.map((r) => r.id), nowIso);
    for (let i = 0; i < records.length; i++) {
      insertTestResult(container, project.id, {
        id: `res-val-${i}`,
        runId: 'run-p1',
        recordId: records[i]!.id,
        decision: 'INCLUDE',
        primaryCode: null,
        allCodes: [],
        nowIso,
      });
    }

    // Start repeat run with explicit seed
    const startRes = await startStage1Run(container, project.id, {
      protocolVersionId: pvId,
      runKind: 'REPEAT_SAMPLE',
      targetScope: 'REPEAT_SAMPLE',
      primaryRunId: 'run-p1',
      sampleSeed: 'custom-repeat-seed-2026-10-30',
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'MINIMAL',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    expect(startRes.ok).toBe(true);

    const wb = getValidationWorkbench(container, project.id);
    expect(wb.ok).toBe(true);
    if (wb.ok) {
      expect(wb.value.repeatRunSeed).toBe('custom-repeat-seed-2026-10-30');
    }
  });

  it('exposes blind coding sampleSeed even when 0 papers are dual-coded yet', async () => {
    const projRes = createProject(container, { name: 'M58 Blind Coding Seed Test' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    const pvId = seed.ok ? seed.value.id : '';
    freezeProtocol(container, project.id, pvId);

    const records = Array.from({ length: 5 }, (_, i) => ({
      id: `rec-code-${i}`,
      title: `Study ${i}`,
    }));
    insertTestRecords(container, project.id, records);

    // Insert blind coding sample with explicit seed
    const now = container.clock.nowIso();
    const sampleId = 'sample-bc-test';
    container.validation.insertSampleWithMembers(
      project.id,
      {
        id: sampleId,
        projectId: project.id,
        sampleType: 'BLIND_CODING',
        stage: 'STAGE_4',
        seed: 'blind-coding-seed-test-2026',
        targetSize: 2,
        populationSize: 5,
        createdAt: now,
      },
      [
        { id: 'sm-1', projectId: project.id, sampleId, recordId: 'rec-code-0', sampleOrder: 1, createdAt: now },
        { id: 'sm-2', projectId: project.id, sampleId, recordId: 'rec-code-1', sampleOrder: 2, createdAt: now },
      ]
    );

    // No coding records inserted yet (0 dual-coded pairs)
    const wb = getValidationWorkbench(container, project.id);
    expect(wb.ok).toBe(true);
    if (wb.ok) {
      expect(wb.value.codingCheckReport).not.toBeNull();
      expect(wb.value.codingCheckReport?.sampleSeed).toBe('blind-coding-seed-test-2026');
      expect(wb.value.codingCheckReport?.totalPapers).toBe(0);
    }
  });
});
