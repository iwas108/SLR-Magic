import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { getStage1ReviewWorkbench } from '../use-cases/review-use-cases';
import type {
  CanonicalRecord,
  ImportBatch,
  RecordSource,
  SearchEntry,
  SourceRow,
} from '@/domain/identification/types';

describe('M4.5 Review Workbench Payload & Latency Benchmark', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-bench-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'bench.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('measures payload size and execution time for 7,500 records', () => {
    const projRes = createProject(container, {
      name: 'Benchmark Project',
      description: 'M4.5 Payload Test',
    });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const isoDate = '2026-01-01T00:00:00.000Z';
    const search: SearchEntry = {
      id: 'search-bench-1',
      projectId: project.id,
      sourceDb: 'Other',
      searchArm: 'OTHER',
      prismaColumn: 'OTHER_METHODS',
      platformInterface: '',
      searchDate: '2026-01-01',
      searchString: 'benchmark query',
      filters: '',
      hitsReported: 7500,
      notes: '',
      createdAt: isoDate,
    };
    container.identification.insertSearch(project.id, search);

    const batch: ImportBatch = {
      id: 'batch-bench-1',
      projectId: project.id,
      searchId: search.id,
      format: 'RIS',
      fileName: 'benchmark.ris',
      fileSha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      rowsInFile: 7500,
      rowsInvalid: 0,
      rowsDupWithinFile: 0,
      rowsDupExisting: 0,
      rowsInserted: 7500,
      automationRemovedCount: 0,
      automationRemovedReason: '',
      otherRemovedCount: 0,
      otherRemovedReason: '',
      isLegacy: false,
      notes: '',
      createdAt: isoDate,
    };

    const records: CanonicalRecord[] = [];
    const sourceRows: SourceRow[] = [];
    const recordSources: RecordSource[] = [];

    for (let i = 0; i < 7500; i++) {
      const recId = `rec-${String(i).padStart(5, '0')}`;
      const rowId = `row-${String(i).padStart(5, '0')}`;
      records.push({
        id: recId,
        projectId: project.id,
        canonicalIntoId: null,
        title: `Study Number ${i}`,
        titleNorm: `study number ${i}`,
        abstract: `Abstract for study ${i}.`,
        authors: 'Author Alpha',
        year: 2020 + (i % 5),
        doi: `10.1000/bench.${i}`,
        doiNorm: `10.1000/bench.${i}`,
        authorKeywords: 'systematic review',
        indexTerms: '',
        venue: 'Journal of Testing',
        documentType: 'Journal Article',
        dbRecordId: null,
        citationCount: null,
        createdAt: isoDate,
        updatedAt: isoDate,
      });

      sourceRows.push({
        id: rowId,
        projectId: project.id,
        batchId: batch.id,
        rowIndex: i + 1,
        dbRecordId: null,
        rawDoi: `10.1000/bench.${i}`,
        rawTitle: `Study Number ${i}`,
        rawYear: '2020',
        rawAuthors: 'Author Alpha',
        rawRowJson: '{}',
        createdAt: isoDate,
      });

      recordSources.push({
        id: `rs-${String(i).padStart(5, '0')}`,
        projectId: project.id,
        batchId: batch.id,
        sourceRowId: rowId,
        recordId: recId,
        status: 'PRIMARY',
        matchedBy: null,
        createdAt: isoDate,
      });
    }

    container.identification.saveBatchAtomic(project.id, {
      batch,
      sourceRows,
      newRecords: records,
      updatedRecords: [],
      recordSources,
    });

    const t0 = performance.now();
    const result = getStage1ReviewWorkbench(container, project.id, {
      stage: 'STAGE_1',
      filter: 'UNSCREENED',
      limit: 7500,
    });
    const t1 = performance.now();
    const durationMs = t1 - t0;

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.items.length).toBe(7500);
    // Verification: full-text pages are NOT loaded into review items
    expect(result.value.items[0]?.fullTextPages).toEqual([]);

    const jsonStr = JSON.stringify(result.value);
    const sizeBytes = Buffer.byteLength(jsonStr, 'utf8');
    const sizeMb = sizeBytes / (1024 * 1024);

    console.log(
      `[Benchmark Result] 7,500 records: Duration = ${durationMs.toFixed(2)} ms, JSON Size = ${sizeMb.toFixed(2)} MB (${sizeBytes} bytes)`
    );
  }, 60000);
});
