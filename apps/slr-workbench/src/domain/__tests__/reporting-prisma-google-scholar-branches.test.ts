import { describe, expect, it } from 'vitest';
import { computePrismaIdentification } from '../identification/prisma-accounting';
import type { CanonicalRecord, ImportBatch, RecordSource, SearchArm, SearchEntry, SourceDatabase } from '../identification/types';
import { derivePrismaColumn } from '../identification/types';
import {
  assertOtherMethodsPrismaCloses,
  buildOtherMethodsBreakdown,
  computeOtherMethodsIdentificationDiff,
  deriveSearchDateSummary,
  formatOtherMethodArmLabel,
  formatSearchDates,
  summarizeOtherMethodsAutomationReason,
} from '../reporting/prisma-helpers';
import { derivePrismaSubtitle, renderPrisma2020Svg } from '../reporting/prisma-svg';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import type { ComputePrismaFlowInput } from '../reporting/types';

describe('domain/reporting Google Scholar branch coverage & edge cases', () => {
  const nowIso = '2026-11-08T12:00:00.000Z';

  function makeSearch(id: string, sourceDb: SourceDatabase, searchArm: SearchArm): SearchEntry {
    return {
      id,
      projectId: 'proj-1',
      sourceDb,
      searchArm,
      prismaColumn: derivePrismaColumn(searchArm, sourceDb),
      platformInterface: sourceDb,
      searchDate: '2026-11-07',
      searchString: 'test query',
      filters: '',
      hitsReported: 10,
      notes: '',
      createdAt: nowIso,
    };
  }

  function makeBatch(
    id: string,
    searchId: string,
    automationRemovedCount: number,
    automationRemovedReason: string,
    otherRemovedCount: number,
    otherRemovedReason: string
  ): ImportBatch {
    return {
      id,
      projectId: 'proj-1',
      searchId,
      format: 'GENERIC_CSV',
      fileName: `${id}.csv`,
      fileSha256: `sha-${id}`,
      rowsInFile: 10,
      rowsInvalid: 0,
      rowsDupWithinFile: 0,
      rowsDupExisting: 0,
      rowsInserted: 5,
      automationRemovedCount,
      automationRemovedReason,
      otherRemovedCount,
      otherRemovedReason,
      isLegacy: false,
      notes: '',
      createdAt: nowIso,
    };
  }

  it('accumulates other methods automation and other removals with reasons in prisma-accounting', () => {
    const ident = computePrismaIdentification({
      searches: [
        makeSearch('s-gs', 'Google Scholar', 'GS1'),
        makeSearch('s-db', 'Scopus', 'S1'),
      ],
      batches: [
        makeBatch('b-gs', 's-gs', 3, 'Pre-import doc types', 2, 'Malformed CSV rows'),
        makeBatch('b-db', 's-db', 1, 'Year filter', 0, ''),
      ],
      records: [],
      recordSources: [],
      provMap: new Map(),
    });

    expect(ident.automationRemoved.otherMethodsTotal).toBe(3);
    expect(ident.automationRemoved.otherMethodsReasons).toEqual(['Pre-import doc types']);
    expect(ident.otherRemoved.otherMethodsTotal).toBe(2);
    expect(ident.otherRemoved.otherMethodsReasons).toEqual(['Malformed CSV rows']);
    expect(ident.automationRemoved.databaseTotal).toBe(1);
    expect(ident.automationRemoved.databaseReasons).toEqual(['Year filter']);
  });

  it('handles invalid dates and edge date ranges in formatSearchDates', () => {
    // Month / day bounds
    expect(formatSearchDates(['2026-00-10'])).toBe(''); // month < 1
    expect(formatSearchDates(['2026-13-10'])).toBe(''); // month > 12
    expect(formatSearchDates(['2026-10-00'])).toBe(''); // day < 1
    expect(formatSearchDates(['2026-10-32'])).toBe(''); // day > 31
    expect(formatSearchDates(['invalid-iso-date'])).toBe('');

    // Cross-month same-year range
    expect(formatSearchDates(['2026-09-28', '2026-10-03'])).toBe('28 Sep – 3 Oct 2026');

    // Cross-year range
    expect(formatSearchDates(['2025-11-20', '2026-02-14'])).toBe('20 Nov 2025 – 14 Feb 2026');
  });

  it('handles empty dates and missing sourceDb in deriveSearchDateSummary', () => {
    // Empty / whitespace date
    const emptyDates = [
      { sourceDb: 'Scopus', prismaColumn: 'DATABASES', searchDate: '' },
      { sourceDb: 'Scopus', prismaColumn: 'DATABASES', searchDate: '   ' },
    ];
    expect(deriveSearchDateSummary(emptyDates)).toBe('');

    // Empty sourceDb falls back to 'Other methods'
    const fallbackSource = [
      { sourceDb: '', prismaColumn: 'OTHER_METHODS', searchDate: '2026-11-07' },
    ];
    expect(deriveSearchDateSummary(fallbackSource)).toBe('Other methods 7 Nov 2026');

    // Only other methods searches (no databases)
    const onlyOther = [
      { sourceDb: 'Google Scholar', prismaColumn: 'OTHER_METHODS', searchDate: '2026-11-07' },
    ];
    expect(deriveSearchDateSummary(onlyOther)).toBe('Google Scholar 7 Nov 2026');
  });

  it('covers derivePrismaSubtitle defaults, replacements, and missing summaries', () => {
    expect(derivePrismaSubtitle(undefined, undefined)).toBe('Systematic Literature Review');
    expect(derivePrismaSubtitle('', undefined)).toBe('Systematic Literature Review');
    expect(derivePrismaSubtitle('   ', 'search 13 Oct 2026')).toBe(
      'Systematic Literature Review (search 13 Oct 2026)'
    );
    expect(
      derivePrismaSubtitle('SLR Edge (searches 13–14 Oct)', 'searches 13–14 Oct 2026; GS 7 Nov 2026')
    ).toBe('SLR Edge (searches 13–14 Oct 2026; GS 7 Nov 2026)');
    expect(derivePrismaSubtitle('SLR Edge', undefined)).toBe('SLR Edge');
  });

  it('renders otherMethodsOtherRemoved and fallback automation reason in renderPrisma2020Svg', () => {
    const input: ComputePrismaFlowInput = {
      databaseSearches: [],
      databaseRecordsIdentified: 10,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 50,
      otherMethodsDuplicatesRemoved: 10,
      otherMethodsBreakdown: [
        { name: 'Google Scholar', count: 50 }, // No armBreakdown
      ],
      otherMethodsAutomationRemoved: 5,
      otherMethodsAutomationReason: undefined, // Falls back to 'ineligible document types'
      otherMethodsOtherRemoved: 3,
      stage1Decisions: [],
      retrievalEvents: [],
      stage2Decisions: [],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set(),
      codedRecordIds: new Set(),
    };

    const metrics = computePrisma2020Flow(input);
    const svg = renderPrisma2020Svg(metrics);

    expect(svg).toContain('Google Scholar: n = 50');
    expect(svg).not.toContain('Google Scholar: n = 50 (');
    expect(svg).toContain('Removed before screening — ineligible document type or language: n = 5');
    expect(svg).toContain('Removed for other reasons: n = 3');
    expect(svg).toContain('Unique records: n = 32');
  });

  it('covers other-methods helpers, arm labels, reason summarization, breakdown accumulation, and manual merge split', () => {
    expect(formatOtherMethodArmLabel('BACKWARD_CITATION')).toBe('backward');
    expect(formatOtherMethodArmLabel('FORWARD_CITATION')).toBe('forward');
    expect(formatOtherMethodArmLabel('REVIEW_SEEDS')).toBe('review seeds');
    expect(formatOtherMethodArmLabel('MANUAL')).toBe('manual');
    expect(formatOtherMethodArmLabel('OTHER')).toBe('other');
    expect(formatOtherMethodArmLabel('GS1')).toBe('GS1');

    expect(summarizeOtherMethodsAutomationReason([])).toBeUndefined();
    expect(summarizeOtherMethodsAutomationReason(['Document type not Article and non-English (6 Chinese)'])).toBe(
      'ineligible document type or language'
    );
    expect(summarizeOtherMethodsAutomationReason(['Ineligible document types removed'])).toBe(
      'ineligible document types'
    );
    expect(summarizeOtherMethodsAutomationReason(['Custom year threshold'])).toBe('Custom year threshold');

    const searches = [
      { ...makeSearch('s-cc-b', 'Citation chasing', 'BACKWARD_CITATION'), hitsReported: 1173 },
      { ...makeSearch('s-cc-f', 'Citation chasing', 'FORWARD_CITATION'), hitsReported: 463 },
      { ...makeSearch('s-gs-1', 'Google Scholar', 'GS1'), hitsReported: 44900 },
      { ...makeSearch('s-gs-nohits', '' as SourceDatabase, '' as SearchArm), hitsReported: null },
      { ...makeSearch('s-db', 'Scopus', 'S1'), hitsReported: 100 },
    ];
    const batches = [
      { ...makeBatch('b-cc-b1', 's-cc-b', 100, '', 0, ''), rowsInFile: 1000 },
      { ...makeBatch('b-cc-b2', 's-cc-b', 40, '', 0, ''), rowsInFile: 33 },
      { ...makeBatch('b-cc-f', 's-cc-f', 97, '', 0, ''), rowsInFile: 366 },
      { ...makeBatch('b-gs-1', 's-gs-1', 15, '', 0, ''), rowsInFile: 285 },
      { ...makeBatch('b-gs-fb', 's-gs-nohits', 0, '', 2, ''), rowsInFile: 5 },
      { ...makeBatch('b-db', 's-db', 0, '', 0, ''), rowsInFile: 10 },
      { ...makeBatch('b-missing', 'missing-search', 0, '', 0, ''), rowsInFile: 5 },
    ];
    const breakdown = buildOtherMethodsBreakdown(searches, batches);
    expect(breakdown).toEqual([
      {
        name: 'Citation chasing',
        count: 1636,
        armBreakdown: 'backward 1,173, forward 463',
        hitsReported: 1636,
      },
      {
        name: 'Google Scholar',
        count: 300,
        armBreakdown: undefined,
        hitsReported: 44900,
      },
      {
        name: 'Other methods',
        count: 7,
        armBreakdown: undefined,
        hitsReported: undefined,
      },
    ]);

    expect(
      computeOtherMethodsIdentificationDiff({
        identified: 10,
        automationRemoved: 2,
        otherRemoved: 1,
        duplicatesRemoved: 3,
      })
    ).toEqual({ expectedUnique: 4, uniqueRecords: 4, diff: 0 });
    expect(() =>
      assertOtherMethodsPrismaCloses({
        otherMethodsRecordsIdentified: 10,
        otherMethodsDuplicatesRemoved: 2,
        otherMethodsUniqueRecords: 8,
      })
    ).not.toThrow();

    // Verify computePrismaIdentification splits postImportMerged and INVALID rows across columns
    const recDb: CanonicalRecord = {
      id: 'rec-db',
      projectId: 'proj-1',
      canonicalIntoId: null,
      title: 'DB Paper',
      titleNorm: 'dbpaper',
      abstract: '',
      authors: 'A',
      year: 2026,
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
    };
    const recOtherMerged: CanonicalRecord = { ...recDb, id: 'rec-om-merged', canonicalIntoId: 'rec-db' };
    const recDbMerged: CanonicalRecord = { ...recDb, id: 'rec-db-merged', canonicalIntoId: 'rec-db' };
    const sources: RecordSource[] = [
      { id: 'rs-1', projectId: 'proj-1', batchId: 'b-db', sourceRowId: 'sr-1', recordId: 'rec-db', status: 'PRIMARY', matchedBy: null, createdAt: nowIso },
      { id: 'rs-2', projectId: 'proj-1', batchId: 'b-db', sourceRowId: 'sr-2', recordId: 'rec-db-merged', status: 'PRIMARY', matchedBy: null, createdAt: nowIso },
      { id: 'rs-3', projectId: 'proj-1', batchId: 'b-cc-b1', sourceRowId: 'sr-3', recordId: 'rec-om-merged', status: 'PRIMARY', matchedBy: null, createdAt: nowIso },
      { id: 'rs-4', projectId: 'proj-1', batchId: 'b-cc-b1', sourceRowId: 'sr-4', recordId: null, status: 'INVALID', matchedBy: null, createdAt: nowIso },
    ];
    const ident = computePrismaIdentification({
      searches: [makeSearch('s-db', 'Scopus', 'S1'), makeSearch('s-cc-b', 'Citation chasing', 'BACKWARD_CITATION')],
      batches: [
        { ...makeBatch('b-db', 's-db', 0, '', 1, 'Book chapters'), rowsInFile: 2, rowsInserted: 2 },
        { ...makeBatch('b-cc-b1', 's-cc-b', 2, 'doc type', 1, 'bad row'), rowsInFile: 2, rowsInvalid: 1, rowsInserted: 1 },
      ],
      records: [recDb, recDbMerged, recOtherMerged],
      recordSources: sources,
    });
    expect(ident.otherMethodsRecordsIdentified).toBe(5); // 2 + 2 + 1
    expect(ident.databaseDuplicatesRemoved).toBe(1);
    expect(ident.otherMethodsDuplicatesRemoved).toBe(1);
    expect(ident.duplicatesRemoved.postImportMerged).toBe(2);
    expect(ident.otherRemoved.databaseReasons).toEqual(['Book chapters']);
    expect(ident.otherRemoved.otherMethodsTotal).toBe(2); // 1 pre-import + 1 invalid

    const noFrozenMetrics = computePrisma2020Flow({
      databaseSearches: [], databaseRecordsIdentified: 0, databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 0, otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [], retrievalEvents: [], stage2Decisions: [], stage3Decisions: [],
      finalIncludedRecordIds: new Set(), codedRecordIds: new Set(),
      hasNoFrozenProtocolVersion: true,
    });
    expect(noFrozenMetrics.reconciliation.status).toBe('Consistent (No frozen protocol version)');
    const noFrozenSvg = renderPrisma2020Svg(noFrozenMetrics);
    expect(noFrozenSvg).not.toContain('Reconciliation');
  });
});
