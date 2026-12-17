import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { SimulatedUnpaywallClient } from '@/test-support/retrieval/simulated-unpaywall-client';
import type { CanonicalRecord, ImportBatch, RecordSource, SourceRow } from '@/domain/identification/types';
import { updateRecordDoi } from '../use-cases/record-doi-use-cases';
import { exportRecordsCsv } from '../use-cases/records-export-use-cases';
import { listProjectRecords } from '../use-cases/dedupe-and-records-use-cases';
import { getFullTextWorkbench } from '../use-cases/fulltext-use-cases';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { setupM513WorkflowFixture } from './helpers/m5-13-test-setup.test';
import { getResolvedPdfRoot } from '../use-cases/pdf-storage-config';

describe('M5.23 Application: Record DOI Use Cases & Invariants', () => {
  let tempDir: string;
  let container: AppContainer;
  const projectId = 'proj-m523-doi-test';
  const recMissingId = '01M5EY8ESFGC4H1FH8JPFRQ4N5';
  const recReadyId = '01M5READY00000000000000001';
  const recOaId = '01M5OA000000000000000000002';
  const recLandingId = '01M5LANDING000000000000003';
  const recClosedId = '01M5CLOSED00000000000000004';
  const recNoDoiId = '01M5NODOI000000000000000005';

  function insertRecordHelper(c: AppContainer, pId: string, record: CanonicalRecord) {
    const batchId = `batch-extra-${record.id}`;
    const batch: ImportBatch = {
      id: batchId,
      projectId: pId,
      searchId: `search-${pId}`,
      format: 'SCOPUS_CSV',
      fileName: `extra-${record.id}.csv`,
      fileSha256: `sha256-${record.id}`.padEnd(64, '0'),
      rowsInFile: 1,
      rowsInvalid: 0,
      rowsDupWithinFile: 0,
      rowsDupExisting: 0,
      rowsInserted: 1,
      automationRemovedCount: 0,
      automationRemovedReason: '',
      otherRemovedCount: 0,
      otherRemovedReason: '',
      isLegacy: false,
      notes: '',
      createdAt: '2026-11-01T00:00:00.000Z',
    };
    const sourceRows: SourceRow[] = [{
      id: `row-${record.id}`,
      projectId: pId,
      batchId,
      rowIndex: 1,
      dbRecordId: null,
      rawDoi: record.doi,
      rawTitle: record.title,
      rawYear: String(record.year ?? ''),
      rawAuthors: record.authors,
      rawRowJson: JSON.stringify({ title: record.title }),
      createdAt: '2026-11-01T00:00:00.000Z',
    }];
    const recordSources: RecordSource[] = [{
      id: `rs-${record.id}`,
      projectId: pId,
      batchId,
      sourceRowId: `row-${record.id}`,
      recordId: record.id,
      status: 'PRIMARY',
      matchedBy: null,
      createdAt: '2026-11-01T00:00:00.000Z',
    }];
    c.identification.saveBatchAtomic(pId, {
      batch,
      sourceRows,
      newRecords: [record],
      updatedRecords: [],
      recordSources,
    });
    c.screening.insertHumanDecision(pId, {
      id: `hd-${record.id}`,
      projectId: pId,
      recordId: record.id,
      stage: 'STAGE_1',
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: null,
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'Included for full text testing',
      protocolVersionId: null,
      createdAt: '2026-11-01T00:00:00.000Z',
    });
  }

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m523-test-'));
    const libraryDir = path.join(tempDir, 'pdf_library');
    fs.mkdirSync(libraryDir, { recursive: true });

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: libraryDir,
      unpaywallClient: new SimulatedUnpaywallClient(),
    });

    await setupM513WorkflowFixture({
      container,
      projectId,
      recMissingId,
      recReadyId,
      recOaId,
      recLandingId,
      recClosedId,
    });

    // Insert canonical record with NO DOI
    insertRecordHelper(container, projectId, {
      id: recNoDoiId,
      projectId,
      title: 'Digital Twins in Precision Agriculture: A Survey',
      titleNorm: 'digital twins in precision agriculture a survey',
      authors: 'Walker, Alan',
      year: 2026,
      doi: null,
      doiNorm: null,
      venue: 'Agronomy Journal',
      documentType: 'article',
      abstract: 'Survey of digital twin applications without DOI',
      authorKeywords: 'digital twins, agriculture',
      indexTerms: '',
      canonicalIntoId: null,
      dbRecordId: null,
      citationCount: 5,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    });
  });

  afterAll(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
      fs.rmSync(path.resolve(getResolvedPdfRoot(), 'pdfs', projectId), { recursive: true, force: true });
    } catch { /* ignore */ }
  });

  it('rejects invalid or malformed DOIs', () => {
    const res = updateRecordDoi(container, projectId, {
      recordId: recNoDoiId,
      doi: 'not-a-valid-doi',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('VALIDATION_ERROR');
    }
  });

  it('Review Item 2: detects conflicting DOI with existing canonical record and returns 409 Conflict details', () => {
    // recReadyId already has doi: '10.1109/access.2023.202'
    const res = updateRecordDoi(container, projectId, {
      recordId: recNoDoiId,
      doi: 'https://doi.org/10.1109/access.2023.202',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('CONFLICT');
      expect(res.error).toContain('Edge Digital Twin Architecture for Microcontrollers');
      expect(res.error).toContain('Scopus (test-file.csv)');
      expect(res.error).toContain('This is probably a duplicate; review it in Duplicates.');
      const details = res.details as { conflictRecord: { id: string; title: string; source: string } };
      expect(details?.conflictRecord?.id).toBe(recReadyId);
      expect(details?.conflictRecord?.source).toBe('Scopus (test-file.csv)');
    }
  });

  it('Review Item 5: PRISMA metrics remain 100% identical before and after DOI edit', () => {
    const beforePrisma = getPrismaFlowDiagram(container, projectId);
    expect(beforePrisma.ok).toBe(true);
    const beforeMetrics = beforePrisma.ok ? beforePrisma.value.metrics : null;

    // Perform successful DOI update
    const updateRes = updateRecordDoi(container, projectId, {
      recordId: recNoDoiId,
      doi: 'https://doi.org/10.1016/j.compag.2026.999888',
    });
    expect(updateRes.ok).toBe(true);

    const afterPrisma = getPrismaFlowDiagram(container, projectId);
    expect(afterPrisma.ok).toBe(true);
    const afterMetrics = afterPrisma.ok ? afterPrisma.value.metrics : null;

    expect(afterMetrics).toEqual(beforeMetrics);
  });

  it('Review Item 1: writes audit trail RECORD_DOI_EDITED and preserves source rows provenance', () => {
    // Verify updated record in canonical_records
    const updated = container.identification.findRecordById(projectId, recNoDoiId);
    expect(updated?.doi).toBe('10.1016/j.compag.2026.999888');
    expect(updated?.doiNorm).toBe('10.1016/j.compag.2026.999888');

    // Verify audit event
    const events = container.auditEvents.listByProject(projectId);
    const doiEvents = events.filter((e) => e.eventType === 'RECORD_DOI_EDITED' && e.entityId === recNoDoiId);
    expect(doiEvents.length).toBeGreaterThan(0);
    const latestEvent = doiEvents[doiEvents.length - 1];
    expect(latestEvent).toBeDefined();
    const payload = JSON.parse(latestEvent?.payloadJson ?? '{}');
    expect(payload.field).toBe('doi');
    expect(payload.oldValue).toBeNull();
    expect(payload.newValue).toBe('10.1016/j.compag.2026.999888');
    expect(payload.source).toBe('MANUAL');

    // Verify source rows untouched
    const recordSources = container.identification.listRecordSources(projectId);
    const sourceRowIds = recordSources.map((rs) => rs.sourceRowId);
    const sourceRows = container.identification.listSourceRowsByIds(projectId, sourceRowIds);
    for (const row of sourceRows) {
      if (row.rawRowJson) {
        expect(row.rawRowJson).not.toContain('10.1016/j.compag.2026.999888');
      }
    }
  });

  it('Review Item 1: exports records CSV with doi_source MANUAL vs IMPORTED', () => {
    const csv = exportRecordsCsv(container, projectId);
    expect(csv).toContain('doi_source');

    // recNoDoiId was manually edited
    expect(csv).toContain(recNoDoiId);
    const lines = csv.split('\r\n');
    const manualLine = lines.find((l) => l.startsWith(recNoDoiId));
    expect(manualLine).toBeDefined();
    expect(manualLine).toContain(',10.1016/j.compag.2026.999888,MANUAL,CANONICAL');

    // recReadyId was imported
    const importedLine = lines.find((l) => l.startsWith(recReadyId));
    expect(importedLine).toBeDefined();
    expect(importedLine).toContain(',IMPORTED,CANONICAL');
  });

  it('filters records by EMPTY_DOI in listProjectRecords', () => {
    // Insert another record with no DOI to test filter
    const anotherEmptyId = '01M5EMPTYDOI00000000000006';
    insertRecordHelper(container, projectId, {
      id: anotherEmptyId,
      projectId,
      title: 'Empty DOI Paper',
      titleNorm: 'empty doi paper',
      authors: 'Author, A.',
      year: 2025,
      doi: null,
      doiNorm: null,
      venue: 'Journal of Testing',
      documentType: 'article',
      abstract: '',
      authorKeywords: '',
      indexTerms: '',
      canonicalIntoId: null,
      dbRecordId: null,
      citationCount: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    });

    const emptyRecordsRes = listProjectRecords(container, projectId, {
      status: 'EMPTY_DOI',
    });
    expect(emptyRecordsRes.ok).toBe(true);
    const emptyRecords = emptyRecordsRes.ok ? emptyRecordsRes.value.records : [];
    expect(emptyRecords.some((r) => r.id === anotherEmptyId)).toBe(true);
    expect(emptyRecords.every((r) => !r.doi || r.doi.trim().length === 0)).toBe(true);
  });

  it('filters workbench items by EMPTY_DOI and calculates emptyDoi count', () => {
    const bench = getFullTextWorkbench(container, projectId, {
      filter: 'EMPTY_DOI',
    });
    expect(bench.ok).toBe(true);
    if (bench.ok) {
      expect(bench.value.filterCounts).toBeDefined();
      expect(typeof bench.value.filterCounts?.emptyDoi).toBe('number');
      // All returned items must have no DOI
      for (const item of bench.value.items) {
        expect(!item.record.doi || item.record.doi.trim().length === 0).toBe(true);
      }
    }
  });
});
