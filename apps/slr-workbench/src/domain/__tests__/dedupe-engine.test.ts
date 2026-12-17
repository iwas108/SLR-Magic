import { describe, expect, it } from 'vitest';
import {
  matchExactDuplicate,
  processImportBatchRows,
} from '../identification/dedupe-engine';
import { computePrismaIdentification } from '../identification/prisma-accounting';
import { renderPrismaSearchLogCsv } from '../identification/search-log-export';
import type {
  CanonicalRecord,
  MappedImportRow,
  SearchEntry,
} from '../identification/types';

function makeMappedRow(
  overrides: Partial<MappedImportRow> & { rowIndex: number }
): MappedImportRow {
  return {
    rowIndex: overrides.rowIndex,
    title: overrides.title ?? '',
    abstract: overrides.abstract ?? '',
    authors: overrides.authors ?? '',
    year: overrides.year ?? '',
    doi: overrides.doi ?? '',
    authorKeywords: overrides.authorKeywords ?? '',
    indexTerms: overrides.indexTerms ?? '',
    venue: overrides.venue ?? '',
    documentType: overrides.documentType ?? '',
    dbRecordId: overrides.dbRecordId ?? '',
    citationCount: overrides.citationCount ?? '',
    rawRow: overrides.rawRow ?? { title: overrides.title ?? '' },
  };
}

describe('Exact deduplication and batch import engine', () => {
  it('enforces exact deduplication rules including never merging different DOIs', () => {
    const titleNorm = 'realtimeedgedigitaltwinforwindturbines';
    expect(
      matchExactDuplicate(
        { doiNorm: '10.1109/a.1', titleNorm, year: 2024 },
        { doiNorm: '10.1109/a.1', titleNorm: 'differenttitle12345', year: 2024 }
      )
    ).toBe('DOI');
    expect(
      matchExactDuplicate(
        { doiNorm: '10.1109/conf.1', titleNorm, year: 2024 },
        { doiNorm: '10.1109/jour.2', titleNorm, year: 2024 }
      )
    ).toBeNull();
    expect(
      matchExactDuplicate(
        { doiNorm: null, titleNorm, year: 2024 },
        { doiNorm: '10.1109/jour.2', titleNorm, year: 2024 }
      )
    ).toBe('TITLE_YEAR');
    expect(
      matchExactDuplicate(
        { doiNorm: null, titleNorm: 'shorttitle', year: 2024 },
        { doiNorm: null, titleNorm: 'shorttitle', year: 2024 }
      )
    ).toBeNull();
    expect(
      matchExactDuplicate(
        { doiNorm: null, titleNorm, year: 2023 },
        { doiNorm: null, titleNorm, year: 2024 }
      )
    ).toBeNull();
  });

  it('processes import batches, enriches records, handles removed automation rows, and computes PRISMA', () => {
    let seq = 0;
    const nextId = (): string => `id-${++seq}`;
    const nowIso = '2026-10-17T12:00:00.000Z';
    const title1 =
      'Real-Time Edge Digital Twin for Wind Turbine Blade Monitoring';
    const title2 =
      'Autonomous Greenhouse Climate Control via Edge Digital Twins';
    const doi1 = '10.1016/j.compind.2024.01';
    const abs1 = 'Enriched abstract from in-file duplicate';

    const batch1Out = processImportBatchRows({
      projectId: 'proj-1',
      searchId: 'search-s1-scopus',
      batchId: 'batch-1',
      format: 'SCOPUS_CSV',
      fileName: 'scopus_s1.csv',
      fileSha256: 'sha-1',
      rows: [
        makeMappedRow({
          rowIndex: 1,
          title: title1,
          doi: `https://doi.org/${doi1.toUpperCase()}`,
          year: '2024',
          authors: 'Smith J.',
        }),
        makeMappedRow({
          rowIndex: 2,
          title: title1,
          doi: doi1,
          abstract: abs1,
          year: '2024',
        }),
        makeMappedRow({
          rowIndex: 3,
          title: title1,
          doi: doi1,
          abstract: abs1,
          authors: 'Smith J.',
          year: '2024',
        }),
        makeMappedRow({ rowIndex: 4, title: '   ' }),
        makeMappedRow({ rowIndex: 5, title: title2, year: '2025' }),
      ],
      automationRemovedCount: 5,
      automationRemovedReason: 'field_filter.py rule',
      otherRemovedCount: 2,
      otherRemovedReason: 'Book chapters',
      notes: 'Scopus S1 batch',
      existingActiveRecords: [
        {
          id: 'merged-rec',
          projectId: 'proj-1',
          canonicalIntoId: 'other-id',
          title: 'Merged',
          titleNorm: 'merged',
          abstract: '',
          authors: '',
          year: 2024,
          doi: null,
          doiNorm: null,
          authorKeywords: '',
          indexTerms: '',
          venue: '',
          documentType: '',
          dbRecordId: null,
          citationCount: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      nowIso,
      nextId,
    });

    expect(batch1Out.batch.rowsInFile).toBe(5);
    expect(batch1Out.batch.rowsInvalid).toBe(1);
    expect(batch1Out.batch.rowsDupWithinFile).toBe(2);
    expect(batch1Out.batch.rowsDupExisting).toBe(0);
    expect(batch1Out.batch.rowsInserted).toBe(2);
    expect(batch1Out.insertedRecords[0]!.abstract).toBe(abs1);

    const batch2Out = processImportBatchRows({
      projectId: 'proj-1',
      searchId: 'search-s1-ieee',
      batchId: 'batch-2',
      format: 'IEEE_CSV',
      fileName: 'ieee_s1.csv',
      fileSha256: 'sha-2',
      rows: [
        makeMappedRow({
          rowIndex: 1,
          title: title1,
          doi: '10.1109/CONF.2024.99',
          year: '2024',
        }),
        makeMappedRow({
          rowIndex: 2,
          title: title2,
          year: '2025',
          venue: 'IEEE IoT Journal',
        }),
        makeMappedRow({
          rowIndex: 3,
          title: title1,
          doi: doi1,
          abstract: abs1,
          authors: 'Smith J.',
          year: '2024',
        }),
      ],
      removedAutomationRows: [
        makeMappedRow({ rowIndex: 1, title: 'Removed', doi: '10.1109/rem.1', year: '2024', authors: 'Rem A.', dbRecordId: 'rem-id' }),
        makeMappedRow({ rowIndex: 2, title: '' }),
      ],
      automationRemovedCount: 0,
      automationRemovedReason: 'Attached removed file',
      otherRemovedCount: 0,
      otherRemovedReason: '',
      notes: '',
      existingActiveRecords: batch1Out.insertedRecords,
      nowIso,
      nextId,
    });

    expect(batch2Out.batch.rowsInserted).toBe(1);
    expect(batch2Out.batch.rowsDupExisting).toBe(2);
    expect(batch2Out.batch.automationRemovedCount).toBe(2);
    expect(batch2Out.updatedExistingRecords[0]!.venue).toBe('IEEE IoT Journal');

    const allActiveBeforeB3 = [
      batch1Out.insertedRecords[0]!,
      batch2Out.updatedExistingRecords[0]!,
      ...batch2Out.insertedRecords,
    ];
    const batch3Out = processImportBatchRows({
      projectId: 'proj-1',
      searchId: 'search-citation',
      batchId: 'batch-3',
      format: 'RIS',
      fileName: 'snowball.ris',
      fileSha256: 'sha-3',
      rows: [makeMappedRow({ rowIndex: 1, title: 'Battery State-of-Health Estimation on Embedded Edge Twin', year: '2024' })],
      automationRemovedCount: 0,
      automationRemovedReason: '',
      otherRemovedCount: 0,
      otherRemovedReason: '',
      notes: '',
      existingActiveRecords: allActiveBeforeB3,
      nowIso,
      nextId,
    });

    const makeSearch = (
      id: string,
      sourceDb: SearchEntry['sourceDb'],
      searchArm: SearchEntry['searchArm'],
      prismaColumn: SearchEntry['prismaColumn'],
      searchString: string,
      hitsReported: number | null
    ): SearchEntry => ({
      id,
      projectId: 'proj-1',
      sourceDb,
      searchArm,
      prismaColumn,
      platformInterface: 'Web',
      searchDate: '2026-10-13',
      searchString,
      filters: 'English',
      hitsReported,
      notes: 'Note',
      createdAt: nowIso,
    });
    const searches: SearchEntry[] = [
      makeSearch('search-s1-scopus', 'Scopus', 'S1', 'DATABASES', 'TITLE-ABS-KEY("digital twin" AND "edge")', 4),
      makeSearch('search-s1-ieee', 'IEEE Xplore', 'S1', 'DATABASES', 'dt', null),
      makeSearch('search-citation', 'Citation chasing', 'BACKWARD_CITATION', 'OTHER_METHODS', '', 1),
    ];

    const allRecords: CanonicalRecord[] = [...allActiveBeforeB3, ...batch3Out.insertedRecords];
    const allRecordSources = [...batch1Out.recordSources, ...batch2Out.recordSources, ...batch3Out.recordSources];
    const allBatches = [batch1Out.batch, batch2Out.batch, batch3Out.batch];

    const prisma = computePrismaIdentification({
      searches,
      batches: allBatches,
      records: allRecords,
      recordSources: allRecordSources,
    });

    expect(prisma.reconciliation.ok).toBe(true);
    expect(prisma.totalCanonicalRecords).toBe(4);
    expect(prisma.recordsScreened).toBe(3);
    expect(prisma.otherMethodsReportsSought).toBe(1);
    expect(prisma.duplicatesRemoved.total).toBe(4);
    expect(prisma.databaseOverlap['IEEE Xplore + Scopus']).toBe(2);

    const csvLog = renderPrismaSearchLogCsv(searches, allBatches);
    expect(csvLog).toContain('batch_id,search_id,source_db');
    expect(csvLog).toContain('"TITLE-ABS-KEY(""digital twin"" AND ""edge"")"');
  });
});
