import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import {
  previewStage1Run,
  selectTargetRecordsForStage,
  startStage1Run,
} from '../use-cases/run-use-cases';
import type {
  CanonicalRecord,
  ImportBatch,
  RecordSource,
  SearchArm,
  SearchEntry,
  SourceRow,
} from '@/domain/identification/types';

function seedArmRecords(
  container: AppContainer,
  projectId: string,
  armCounts: ReadonlyArray<{ readonly arm: SearchArm; readonly count: number }>
): CanonicalRecord[] {
  const allInserted: CanonicalRecord[] = [];
  let globalIdx = 0;

  for (const { arm, count } of armCounts) {
    const searchId = `search-${arm.toLowerCase()}`;
    const search: SearchEntry = {
      id: searchId, projectId, sourceDb: 'Scopus', searchArm: arm,
      prismaColumn: arm === 'S1' || arm === 'S2' ? 'DATABASES' : 'OTHER_METHODS',
      platformInterface: 'Web', searchDate: '2026-10-24', searchString: `query-${arm}`,
      filters: '', hitsReported: count, notes: '', createdAt: '2026-10-24T00:00:00.000Z',
    };
    container.identification.insertSearch(projectId, search);

    const batchId = `batch-${arm.toLowerCase()}`;
    const batch: ImportBatch = {
      id: batchId, projectId, searchId, format: 'SCOPUS_CSV', fileName: `${arm}.csv`,
      fileSha256: `sha-${arm}`, rowsInFile: count, rowsInvalid: 0, rowsDupWithinFile: 0,
      rowsDupExisting: 0, rowsInserted: count, automationRemovedCount: 0,
      automationRemovedReason: '', otherRemovedCount: 0, otherRemovedReason: '',
      isLegacy: false, notes: '', createdAt: '2026-10-24T00:00:00.000Z',
    };

    const records: CanonicalRecord[] = [];
    const sourceRows: SourceRow[] = [];
    const recordSources: RecordSource[] = [];

    for (let i = 0; i < count; i += 1) {
      globalIdx += 1;
      const recId = `rec-${arm}-${String(i + 1).padStart(3, '0')}`;
      const rowId = `row-${arm}-${String(i + 1).padStart(3, '0')}`;
      const rsId = `rs-${arm}-${String(i + 1).padStart(3, '0')}`;
      const rec: CanonicalRecord = {
        id: recId, projectId, canonicalIntoId: null,
        title: `Study ${globalIdx} (${arm}) on Edge Digital Twin Telemetry`,
        titleNorm: `study ${globalIdx} ${arm.toLowerCase()} on edge digital twin telemetry`,
        abstract:
          'We design and evaluate an online state-estimation digital twin running on an embedded microcontroller with physical sensor feedback.',
        authors: `Author ${globalIdx}`, year: 2025,
        doi: `10.1000/${arm.toLowerCase()}.${i + 1}`,
        doiNorm: `10.1000/${arm.toLowerCase()}.${i + 1}`,
        authorKeywords: 'digital twin; edge', indexTerms: 'embedded systems',
        venue: 'IEEE IoT J', documentType: 'Article', dbRecordId: null, citationCount: 5,
        createdAt: '2026-10-24T00:00:00.000Z', updatedAt: '2026-10-24T00:00:00.000Z',
      };
      records.push(rec);
      allInserted.push(rec);
      sourceRows.push({
        id: rowId, projectId, batchId, rowIndex: i + 1, dbRecordId: null,
        rawDoi: rec.doi, rawTitle: rec.title, rawYear: '2025', rawAuthors: rec.authors,
        rawRowJson: '{}', createdAt: '2026-10-24T00:00:00.000Z',
      });
      recordSources.push({
        id: rsId, projectId, batchId, sourceRowId: rowId, recordId: recId,
        status: 'PRIMARY', matchedBy: null, createdAt: '2026-10-24T00:00:00.000Z',
      });
    }

    container.identification.saveBatchAtomic(projectId, {
      batch, sourceRows, newRecords: records, updatedRecords: [], recordSources,
    });
  }

  return allInserted;
}

describe('M4.6.2 RANDOM_SAMPLE targetScope', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m462-sample-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projRes = createProject(container, {
      name: 'M4.6.2 Random Sample Run Project',
      description: 'Tests stratified seeded RANDOM_SAMPLE run target',
    });
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const frzRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!frzRes.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = frzRes.value.id;

    // Seed 50 canonical records across 3 search arms: S1=30 (60%), S2=15 (30%), BACKWARD_CITATION=5 (10%)
    seedArmRecords(container, projectId, [
      { arm: 'S1', count: 30 },
      { arm: 'S2', count: 15 },
      { arm: 'BACKWARD_CITATION', count: 5 },
    ]);
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('draws a deterministic stratified sample, counts tokens and previews cost for RANDOM_SAMPLE, stores sample details in audit event, and skips sampled records on subsequent ALL_UNSCREENED', async () => {
    const sampleSize = 10;
    const sampleSeed = 'pilot-2026-10-24-seed-alpha';

    // 1. Determinism & stratification proportions (S1=6, S2=3, BACKWARD_CITATION=1)
    const firstDraw = selectTargetRecordsForStage(
      container, projectId, 'STAGE_1', 'RANDOM_SAMPLE', sampleSize, frozenProtocolId, sampleSeed
    );
    const secondDraw = selectTargetRecordsForStage(
      container, projectId, 'STAGE_1', 'RANDOM_SAMPLE', sampleSize, frozenProtocolId, sampleSeed
    );
    const differentSeedDraw = selectTargetRecordsForStage(
      container, projectId, 'STAGE_1', 'RANDOM_SAMPLE', sampleSize, frozenProtocolId, 'pilot-2026-10-24-seed-beta'
    );

    expect(firstDraw.map((r) => r.id)).toEqual(secondDraw.map((r) => r.id));
    expect(firstDraw.map((r) => r.id)).not.toEqual(differentSeedDraw.map((r) => r.id));
    expect(firstDraw.length).toBe(10);

    expect(firstDraw.filter((r) => r.id.startsWith('rec-S1-')).length).toBe(6);
    expect(firstDraw.filter((r) => r.id.startsWith('rec-S2-')).length).toBe(3);
    expect(firstDraw.filter((r) => r.id.startsWith('rec-BACKWARD_CITATION-')).length).toBe(1);

    // 2. Cost preview for RANDOM_SAMPLE
    const previewRes = previewStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId, stage: 'STAGE_1', targetScope: 'RANDOM_SAMPLE',
      maxRecords: sampleSize, sampleSeed, provider: 'MOCK', modelId: 'mock-stage1',
    });
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;
    expect(previewRes.value.targetRecordCount).toBe(10);
    expect(previewRes.value.sampleSeed).toBe(sampleSeed);
    expect(previewRes.value.sampleStrata).toEqual([
      { arm: 'BACKWARD_CITATION', populationCount: 5, selectedCount: 1 },
      { arm: 'S1', populationCount: 30, selectedCount: 6 },
      { arm: 'S2', populationCount: 15, selectedCount: 3 },
    ]);

    // 3. Start and execute the RANDOM_SAMPLE run
    const sampleRunRes = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId, stage: 'STAGE_1', runKind: 'PILOT',
      targetScope: 'RANDOM_SAMPLE', maxRecords: sampleSize, sampleSeed,
      provider: 'MOCK', modelId: 'mock-stage1', thinkingLevel: 'LOW',
      concurrency: 2, minDelayMs: 0, budgetCapUsd: 0,
    });
    expect(sampleRunRes.ok).toBe(true);
    if (!sampleRunRes.ok) return;
    expect(sampleRunRes.value.totalJobs).toBe(10);

    // Verify RUN_STARTED audit event stores seed, N, strata, and chosen recordIds
    const auditEvents = container.auditEvents.listByProject(projectId);
    const runStartedEvent = auditEvents.find(
      (ev) => ev.eventType === 'RUN_STARTED' && ev.entityId === sampleRunRes.value.id
    );
    expect(runStartedEvent).toBeDefined();
    const auditPayload = JSON.parse(runStartedEvent!.payloadJson) as {
      targetScope: string; sampleSeed: string; sampleTargetSize: number;
      samplePopulationSize: number; selectedRecordIds: string[];
      sampleStrata: Array<{ arm: string; populationCount: number; selectedCount: number }>;
    };
    expect(auditPayload.targetScope).toBe('RANDOM_SAMPLE');
    expect(auditPayload.sampleSeed).toBe(sampleSeed);
    expect(auditPayload.sampleTargetSize).toBe(10);
    expect(auditPayload.samplePopulationSize).toBe(50);
    expect(auditPayload.selectedRecordIds).toEqual(firstDraw.map((r) => r.id));
    expect(auditPayload.sampleStrata).toEqual([
      { arm: 'BACKWARD_CITATION', populationCount: 5, selectedCount: 1 },
      { arm: 'S1', populationCount: 30, selectedCount: 6 },
      { arm: 'S2', populationCount: 15, selectedCount: 3 },
    ]);

    const stepSample = await executeStage1RunStep(container, projectId, sampleRunRes.value.id, 20);
    expect(stepSample.ok && stepSample.value.run.status).toBe('COMPLETED');

    // 4. Verify "All unscreened" (ALL_UNSCREENED) afterwards skips the 10 sampled records
    const remainingUnscreened = selectTargetRecordsForStage(
      container, projectId, 'STAGE_1', 'ALL_UNSCREENED', undefined, frozenProtocolId
    );
    expect(remainingUnscreened.length).toBe(40);
    const sampledIdSet = new Set(firstDraw.map((r) => r.id));
    for (const rec of remainingUnscreened) {
      expect(sampledIdSet.has(rec.id)).toBe(false);
    }

    const restRunRes = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId, stage: 'STAGE_1', runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED', provider: 'MOCK', modelId: 'mock-stage1',
      thinkingLevel: 'LOW', concurrency: 2, minDelayMs: 0, budgetCapUsd: 0,
    });
    expect(restRunRes.ok).toBe(true);
    if (!restRunRes.ok) return;
    expect(restRunRes.value.totalJobs).toBe(40);
  });
});
