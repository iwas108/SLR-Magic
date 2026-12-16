import { describe, expect, it } from 'vitest';
import { computePrismaIdentification } from '../identification/prisma-accounting';
import { renderPrismaSearchLogCsv } from '../identification/search-log-export';
import {
  SOURCE_DATABASES,
  derivePrismaColumn,
  type CanonicalRecord,
  type ImportBatch,
  type RecordSource,
  type SearchEntry,
} from '../identification/types';

describe('M5.21 Google Scholar as a named search source', () => {
  const nowIso = '2026-11-08T10:00:00.000Z';

  function makeSearch(
    id: string,
    sourceDb: SearchEntry['sourceDb'],
    searchArm: SearchEntry['searchArm'],
    hitsReported: number
  ): SearchEntry {
    return {
      id,
      projectId: 'proj-1',
      sourceDb,
      searchArm,
      prismaColumn: derivePrismaColumn(searchArm, sourceDb),
      platformInterface: sourceDb === 'Google Scholar' ? 'Google Scholar' : 'Elsevier Scopus',
      searchDate: '2026-11-07',
      searchString: '("digital twin") AND ("agriculture")',
      filters: 'None',
      hitsReported,
      notes: '',
      createdAt: nowIso,
    };
  }

  function makeBatch(
    id: string,
    searchId: string,
    rowsInFile: number,
    rowsInserted: number
  ): ImportBatch {
    return {
      id,
      projectId: 'proj-1',
      searchId,
      format: 'RIS',
      fileName: `${id}.ris`,
      fileSha256: `sha-${id}`,
      rowsInFile,
      rowsInvalid: 0,
      rowsDupWithinFile: 0,
      rowsDupExisting: 0,
      rowsInserted,
      automationRemovedCount: 0,
      automationRemovedReason: '',
      otherRemovedCount: 0,
      otherRemovedReason: '',
      isLegacy: false,
      notes: '',
      createdAt: nowIso,
    };
  }

  function makeRecord(id: string, title: string): CanonicalRecord {
    return {
      id,
      projectId: 'proj-1',
      canonicalIntoId: null,
      title,
      titleNorm: title.toLowerCase().replace(/[^a-z0-9]/g, ''),
      abstract: '',
      authors: 'Author, A.',
      year: 2026,
      doi: `10.1000/${id}`,
      doiNorm: `10.1000/${id}`,
      authorKeywords: '',
      indexTerms: '',
      venue: 'Journal',
      documentType: 'Article',
      dbRecordId: null,
      citationCount: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  function makeRecordSource(
    id: string,
    batchId: string,
    recordId: string
  ): RecordSource {
    return {
      id,
      projectId: 'proj-1',
      batchId,
      sourceRowId: `sr-${id}`,
      recordId,
      status: 'PRIMARY',
      matchedBy: null,
      createdAt: nowIso,
    };
  }

  it('puts a Google Scholar batch in other methods with arm S1 and arm GS1, leaving database counts unchanged', () => {
    // Baseline database: Scopus with 10 records
    const scopusSearch = makeSearch('s-scopus', 'Scopus', 'S1', 100);
    const scopusBatch = makeBatch('b-scopus', 's-scopus', 10, 10);
    const scopusRecords = Array.from({ length: 10 }, (_, i) =>
      makeRecord(`rec-scopus-${i}`, `Scopus Paper ${i}`)
    );
    const scopusSources = scopusRecords.map((r, i) =>
      makeRecordSource(`rs-scopus-${i}`, 'b-scopus', r.id)
    );

    const baselinePrisma = computePrismaIdentification({
      searches: [scopusSearch],
      batches: [scopusBatch],
      records: scopusRecords,
      recordSources: scopusSources,
    });

    expect(baselinePrisma.databases.length).toBe(1);
    expect(baselinePrisma.databases[0]!.sourceDb).toBe('Scopus');
    expect(baselinePrisma.databases[0]!.hitsReportedTotal).toBe(100);
    expect(baselinePrisma.databases[0]!.rowsInFileTotal).toBe(10);
    expect(baselinePrisma.recordsScreened).toBe(10);
    expect(baselinePrisma.otherMethodsRecordsIdentified).toBe(0);
    expect(baselinePrisma.otherMethodsReportsSought).toBe(0);

    // 1. Google Scholar with arm S1
    const scholarSearchS1 = makeSearch('s-gs-s1', 'Google Scholar', 'S1', 50);
    expect(scholarSearchS1.prismaColumn).toBe('OTHER_METHODS');

    const scholarBatchS1 = makeBatch('b-gs-s1', 's-gs-s1', 5, 5);
    const scholarRecordsS1 = Array.from({ length: 5 }, (_, i) =>
      makeRecord(`rec-gs-s1-${i}`, `Scholar S1 Paper ${i}`)
    );
    const scholarSourcesS1 = scholarRecordsS1.map((r, i) =>
      makeRecordSource(`rs-gs-s1-${i}`, 'b-gs-s1', r.id)
    );

    const prismaWithS1 = computePrismaIdentification({
      searches: [scopusSearch, scholarSearchS1],
      batches: [scopusBatch, scholarBatchS1],
      records: [...scopusRecords, ...scholarRecordsS1],
      recordSources: [...scopusSources, ...scholarSourcesS1],
    });

    // Database counts remain strictly unchanged
    expect(prismaWithS1.databases.length).toBe(1);
    expect(prismaWithS1.databases[0]!.sourceDb).toBe('Scopus');
    expect(prismaWithS1.databases[0]!.hitsReportedTotal).toBe(100);
    expect(prismaWithS1.databases[0]!.rowsInFileTotal).toBe(10);
    expect(prismaWithS1.recordsScreened).toBe(10);

    // Google Scholar is counted in other methods
    expect(prismaWithS1.otherMethodsRecordsIdentified).toBe(5);
    expect(prismaWithS1.otherMethodsReportsSought).toBe(5);
    expect(prismaWithS1.otherMethods.length).toBe(1);
    expect(prismaWithS1.otherMethods[0]!.rowsInFileTotal).toBe(5);

    // 2. Google Scholar with arm GS1
    const scholarSearchGS1 = makeSearch('s-gs-gs1', 'Google Scholar', 'GS1', 75);
    expect(scholarSearchGS1.prismaColumn).toBe('OTHER_METHODS');

    const scholarBatchGS1 = makeBatch('b-gs-gs1', 's-gs-gs1', 8, 8);
    const scholarRecordsGS1 = Array.from({ length: 8 }, (_, i) =>
      makeRecord(`rec-gs-gs1-${i}`, `Scholar GS1 Paper ${i}`)
    );
    const scholarSourcesGS1 = scholarRecordsGS1.map((r, i) =>
      makeRecordSource(`rs-gs-gs1-${i}`, 'b-gs-gs1', r.id)
    );

    const prismaWithGS1 = computePrismaIdentification({
      searches: [scopusSearch, scholarSearchGS1],
      batches: [scopusBatch, scholarBatchGS1],
      records: [...scopusRecords, ...scholarRecordsGS1],
      recordSources: [...scopusSources, ...scholarSourcesGS1],
    });

    // Database counts remain strictly unchanged
    expect(prismaWithGS1.databases.length).toBe(1);
    expect(prismaWithGS1.databases[0]!.sourceDb).toBe('Scopus');
    expect(prismaWithGS1.databases[0]!.hitsReportedTotal).toBe(100);
    expect(prismaWithGS1.databases[0]!.rowsInFileTotal).toBe(10);
    expect(prismaWithGS1.recordsScreened).toBe(10);

    // Google Scholar is counted in other methods under arm GS1
    expect(prismaWithGS1.otherMethodsRecordsIdentified).toBe(8);
    expect(prismaWithGS1.otherMethodsReportsSought).toBe(8);
    expect(prismaWithGS1.otherMethods.length).toBe(1);
    expect(prismaWithGS1.otherMethods[0]!.searchArm).toBe('GS1');
    expect(prismaWithGS1.otherMethods[0]!.rowsInFileTotal).toBe(8);
  });

  it('exports search log listing source Google Scholar with hits and import counts', () => {
    const s1 = makeSearch('s-gs1', 'Google Scholar', 'GS1', 120);
    const s2 = makeSearch('s-gs2', 'Google Scholar', 'GS2', 85);
    const b1 = makeBatch('b-gs1', 's-gs1', 25, 20);
    const b2 = makeBatch('b-gs2', 's-gs2', 15, 12);

    const csv = renderPrismaSearchLogCsv([s1, s2], [b1, b2]);

    expect(csv).toContain('batch_id,search_id,source_db,search_arm,prisma_column');
    expect(csv).toContain('b-gs1,s-gs1,Google Scholar,GS1,OTHER_METHODS,Google Scholar');
    expect(csv).toContain('b-gs2,s-gs2,Google Scholar,GS2,OTHER_METHODS,Google Scholar');
    expect(csv).toContain('120');
    expect(csv).toContain('85');
  });

  it('exposes SOURCE_DATABASES constant containing Google Scholar and Other', () => {
    expect(SOURCE_DATABASES).toContain('Google Scholar');
    expect(SOURCE_DATABASES).toContain('PubMed / MEDLINE');
    expect(SOURCE_DATABASES).toContain('Embase');
    expect(SOURCE_DATABASES).toContain('Other');
    expect(SOURCE_DATABASES.length).toBeGreaterThanOrEqual(15);
  });
});
