import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import {
  createOrUpdateStage3_4PilotSample,
  loadStage3_4PilotSample,
} from '../use-cases/pilot-sample-use-cases';
import { selectTargetRecordsWithSampleMetadata } from '../use-cases/run-cost-guard';
import { setupFrozenProtocol, setupRecordsWithFiles } from './m5-3-stage2-setup';

describe('M5.14 Stage 3 & 4 Pilot Sampling Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m514-samp-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('enforces Stage 2 human INCLUDE requirement and sample size bounds', () => {
    const projRes = createProject(container, { name: 'M5.14 Sample Bounds' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;
    const records = setupRecordsWithFiles(container, projectId, 5);
    const ids = records.map((r) => r.id);

    // No Stage 2 human decision -> fails
    const failRes1 = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: [ids[0]!],
    });
    expect(failRes1.ok).toBe(false);

    // Human Stage 2 EXCLUDE -> fails
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-1',
      projectId,
      recordId: ids[0]!,
      stage: 'STAGE_2',
      mode: 'STANDARD',
      sampleId: null,
      decision: 'EXCLUDE',
      primaryCode: 'EC-1',
      allCodes: ['EC-1'],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'Wrong population',
      createdAt: '2026-01-02T00:00:00Z',
    });
    const failRes2 = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: [ids[0]!],
    });
    expect(failRes2.ok).toBe(false);

    // Human Stage 2 INCLUDE on rec-2 and rec-3
    for (const recId of [ids[1]!, ids[2]!]) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd-s2-${recId}`,
        projectId,
        recordId: recId,
        stage: 'STAGE_2',
        mode: 'STANDARD',
        sampleId: null,
        decision: 'INCLUDE',
        primaryCode: null,
        allCodes: [],
        qaScoresJson: null,
        qaTotal: null,
        qaBand: null,
        rationale: 'Included full-text',
        createdAt: '2026-01-02T00:00:00Z',
      });
    }

    const okRes = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: [ids[1]!, ids[2]!],
    });
    expect(okRes.ok).toBe(true);
    if (!okRes.ok) return;
    expect(okRes.value.sample.sampleType).toBe('STAGE3_4_PILOT');
    expect(okRes.value.recordIds).toEqual([ids[1]!, ids[2]!]);

    const loaded = loadStage3_4PilotSample(container, projectId);
    expect(loaded).not.toBeNull();
    expect(loaded?.recordIds).toHaveLength(2);
    expect(loaded?.isLocked).toBe(false);

    // Empty list rejected
    const failEmpty = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: [],
    });
    expect(failEmpty.ok).toBe(false);

    // Over 30 rejected
    const over30Ids = Array.from({ length: 31 }, (_, i) => `rec-${i}`);
    expect(createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: over30Ids }).ok).toBe(false);

    // Auto-draw when recordIds omitted
    const autoDraw = createOrUpdateStage3_4PilotSample(container, projectId, { targetSize: 2 });
    expect(autoDraw.ok).toBe(true);

    // Load without validation port
    expect(loadStage3_4PilotSample({ validation: undefined as unknown as typeof container.validation }, projectId)).toBeNull();
  });

  it('locks pilot sample if an execution run is attached', () => {
    const projRes = createProject(container, { name: 'M5.14 Pilot Lock' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;
    const pvId = setupFrozenProtocol(container, projectId);

    const records = setupRecordsWithFiles(container, projectId, 2);
    const ids = records.map((r) => r.id);
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-1',
      projectId,
      recordId: ids[0]!,
      stage: 'STAGE_2',
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: null,
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'Included',
      createdAt: '2026-01-02T00:00:00Z',
    });

    const okRes = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: [ids[0]!],
    });
    expect(okRes.ok).toBe(true);
    if (!okRes.ok) return;

    container.screening.insertRunWithJobs(
      projectId,
      {
        id: 'run-1',
        projectId,
        stage: 'STAGE_3',
        provider: 'MOCK',
        modelId: 'mock-model',
        thinkingLevel: 'LOW',
        serviceTier: 'standard',
        status: 'RUNNING',
        runKind: 'PILOT',
        protocolVersionId: pvId,
        promptSha256: 'p-abc',
        schemaSha256: 's-abc',
        modelDataSha256: null,
        pdfTokensPerPage: null,
        sampleId: okRes.value.sample.id,
        sampleSeed: null,
        primaryRunId: null,
        sourceRunId: null,
        totalJobs: 1,
        completedJobs: 0,
        failedJobs: 0,
        spentUsd: 0,
        budgetCapUsd: 10,
        concurrency: 1,
        minDelayMs: 0,
        temperature: null,
        maxOutputTokens: null,
        startedAt: '2026-01-03T00:00:00Z',
        finishedAt: null,
        createdAt: '2026-01-03T00:00:00Z',
      },
      []
    );

    const locked = loadStage3_4PilotSample(container, projectId);
    expect(locked?.isLocked).toBe(true);

    const failLock = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: [ids[0]!],
    });
    expect(failLock.ok).toBe(false);
    if (!failLock.ok) {
      expect(failLock.code).toBe('CONFLICT');
    }
  });

  it('selects STAGE3_4_PILOT target records for Stage 3 execution', () => {
    const projRes = createProject(container, { name: 'M5.14 Pilot Scope' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;
    const pvId = setupFrozenProtocol(container, projectId);

    // Scope without pilot returns error
    const noPilotRes = selectTargetRecordsWithSampleMetadata(
      container, projectId, 'STAGE_3', 'STAGE3_4_PILOT', undefined, pvId
    );
    expect(noPilotRes.error).toContain('No Stage 3 & 4 pilot sample drawn yet');

    const records = setupRecordsWithFiles(container, projectId, 2);
    const ids = records.map((r) => r.id);
    for (const id of ids) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd-${id}`,
        projectId,
        recordId: id,
        stage: 'STAGE_2',
        mode: 'STANDARD',
        sampleId: null,
        decision: 'INCLUDE',
        primaryCode: null,
        allCodes: [],
        qaScoresJson: null,
        qaTotal: null,
        qaBand: null,
        rationale: 'Included',
        createdAt: '2026-01-02T00:00:00Z',
      });
    }
    createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: ids });

    const targetRes = selectTargetRecordsWithSampleMetadata(
      container,
      projectId,
      'STAGE_3',
      'STAGE3_4_PILOT',
      undefined,
      pvId
    );
    expect(targetRes.error).toBeUndefined();
    expect(targetRes.records.map((r) => r.id)).toEqual(ids);

    // Reject file for record 2 so it is skipped from eligible pool
    container.fulltexts.insertFileCheckDecision(projectId, {
      id: 'dec-reject-file',
      projectId,
      fileId: `file-${ids[1]!}`,
      action: 'REJECT',
      note: 'Corrupt file',
      actor: 'HUMAN',
      createdAt: '2026-12-31T00:00:00Z',
    });

    const withSkipped = selectTargetRecordsWithSampleMetadata(
      container, projectId, 'STAGE_3', 'STAGE3_4_PILOT', undefined, pvId
    );
    expect(withSkipped.records).toHaveLength(1);
    expect(withSkipped.skippedRecords).toBeDefined();
    expect(withSkipped.skippedRecords?.length).toBe(1);
    expect(withSkipped.skippedRecords?.[0]?.recordId).toBe(ids[1]!);
  });
});
