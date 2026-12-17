import { describe, expect, it } from 'vitest';
import type { CanonicalRecord, ImportBatch, RecordSource, SearchEntry } from '@/domain/identification/types';
import type { CodingRecordEntity } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import {
  classifyD38OtherMethodsArmRecordIds,
  filterD38PoolRecordIds,
  findExposedBeforeCutoffRecordIds,
  matchesExcludedIdSuffix,
} from '../independent-core-pool';
import {
  generateIndependentCoreDetailCsv,
  generateIndependentCoreSummaryCsv,
} from '../independent-core-export';
import { computeIndependentCoreAgreement } from '../independent-core-check';

function makeSearch(id: string, searchArm: SearchEntry['searchArm'], prismaColumn: SearchEntry['prismaColumn']): SearchEntry {
  return {
    id,
    projectId: 'p1',
    sourceDb: prismaColumn === 'DATABASES' ? 'Scopus' : 'Citation chasing',
    searchArm,
    prismaColumn,
    platformInterface: 'web',
    searchDate: '2026-11-01',
    searchString: '',
    filters: '',
    hitsReported: null,
    notes: '',
    createdAt: '2026-11-01T00:00:00.000Z',
  };
}

function makeBatch(id: string, searchId: string): ImportBatch {
  return {
    id,
    projectId: 'p1',
    searchId,
    format: 'RIS',
    fileName: `${id}.ris`,
    fileSha256: id,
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
}

function makeRecord(id: string, overrides?: Partial<CanonicalRecord>): CanonicalRecord {
  return {
    id,
    projectId: 'p1',
    dbRecordId: null,
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    title: `Paper ${id}`,
    titleNorm: `paper ${id.toLowerCase()}`,
    year: 2025,
    authors: 'Doe, J.',
    venue: 'Conf',
    doi: null,
    doiNorm: null,
    abstract: 'Abstract',
    authorKeywords: '',
    indexTerms: '',
    citationCount: null,
    documentType: 'Article',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSource(id: string, batchId: string, recordId: string, status: RecordSource['status'] | 'POST_IMPORT_MERGED'): RecordSource {
  return {
    id,
    projectId: 'p1',
    batchId,
    sourceRowId: `sr-${id}`,
    recordId,
    status: status as RecordSource['status'],
    matchedBy: null,
    createdAt: '2026-11-01T00:00:00.000Z',
  };
}

describe('D38 other-methods (snowball) pool & export redaction', () => {
  it('allows BACKWARD_CITATION, FORWARD_CITATION, GS1, GS2 and excludes MANUAL, REVIEW_SEEDS, OTHER, and DB duplicates', () => {
    const searches: SearchEntry[] = [
      makeSearch('s-db', 'S1', 'DATABASES'),
      makeSearch('s-bw', 'BACKWARD_CITATION', 'OTHER_METHODS'),
      makeSearch('s-fw', 'FORWARD_CITATION', 'OTHER_METHODS'),
      makeSearch('s-gs1', 'GS1', 'OTHER_METHODS'),
      makeSearch('s-gs2', 'GS2', 'OTHER_METHODS'),
      makeSearch('s-man', 'MANUAL', 'OTHER_METHODS'),
      makeSearch('s-seed', 'REVIEW_SEEDS', 'OTHER_METHODS'),
      makeSearch('s-oth', 'OTHER', 'OTHER_METHODS'),
    ];
    const batches: ImportBatch[] = searches.map((s) => makeBatch(`b-${s.id}`, s.id));
    const records: CanonicalRecord[] = [
      makeRecord('rec-bw'),
      makeRecord('rec-fw'),
      makeRecord('rec-gs1'),
      makeRecord('rec-gs2'),
      makeRecord('rec-man'),
      makeRecord('rec-seed'),
      makeRecord('rec-oth'),
      makeRecord('rec-dup-db'),
      makeRecord('rec-post-merged'),
      makeRecord('rec-rev-target'),
      makeRecord('rec-rev-db-child', { canonicalIntoId: 'rec-rev-target' }),
      makeRecord('rec-companion', { primaryStudyRecordId: 'rec-bw' }),
    ];
    const recordSources: RecordSource[] = [
      makeSource('rs1', 'b-s-bw', 'rec-bw', 'PRIMARY'),
      makeSource('rs2', 'b-s-fw', 'rec-fw', 'PRIMARY'),
      makeSource('rs3', 'b-s-gs1', 'rec-gs1', 'PRIMARY'),
      makeSource('rs4', 'b-s-gs2', 'rec-gs2', 'PRIMARY'),
      makeSource('rs5', 'b-s-man', 'rec-man', 'PRIMARY'),
      makeSource('rs6', 'b-s-seed', 'rec-seed', 'PRIMARY'),
      makeSource('rs7', 'b-s-oth', 'rec-oth', 'PRIMARY'),
      // Duplicate of database arm (via DUP_EXISTING on same canonical)
      makeSource('rs8a', 'b-s-db', 'rec-dup-db', 'PRIMARY'),
      makeSource('rs8b', 'b-s-bw', 'rec-dup-db', 'DUP_EXISTING'),
      // Snowball primary + DB post-import merged duplicate
      makeSource('rs9a', 'b-s-gs1', 'rec-post-merged', 'PRIMARY'),
      makeSource('rs9b', 'b-s-db', 'rec-post-merged', 'POST_IMPORT_MERGED'),
      // Reverse merge: snowball canonical root, DB child merged into it (child came first in sources)
      makeSource('rs10a', 'b-s-db', 'rec-rev-db-child', 'PRIMARY'),
      makeSource('rs10b', 'b-s-bw', 'rec-rev-target', 'PRIMARY'),
      // Companion report primary
      makeSource('rs11', 'b-s-fw', 'rec-companion', 'PRIMARY'),
    ];

    const qualifying = classifyD38OtherMethodsArmRecordIds({ searches, batches, records, recordSources });
    expect([...qualifying].sort()).toEqual(['rec-bw', 'rec-fw', 'rec-gs1', 'rec-gs2']);
  });

  it('filters pilot, superseded members, 4HCEGGZ7, and AI codings created before 2026-11-27 cutoff', () => {
    const cutoffMs = new Date(2026, 10, 27, 0, 0, 0, 0).getTime();
    const beforeCutoffIso = new Date(2026, 10, 26, 23, 59, 0, 0).toISOString();
    const atCutoffIso = new Date(2026, 10, 27, 0, 0, 0, 0).toISOString();
    const codings: Array<Pick<CodingRecordEntity, 'recordId' | 'coderType' | 'createdAt'>> = [
      { recordId: 'rec-exposed', coderType: 'AI', createdAt: beforeCutoffIso },
      { recordId: 'rec-human-old', coderType: 'HUMAN', createdAt: beforeCutoffIso },
      { recordId: 'rec-batch-new', coderType: 'AI', createdAt: atCutoffIso },
    ];
    const exposed = findExposedBeforeCutoffRecordIds(codings, cutoffMs);
    expect([...exposed]).toEqual(['rec-exposed']);
    expect(matchesExcludedIdSuffix('01ABC4HCEGGZ7', ['4HCEGGZ7'])).toBe(true);

    const pool = filterD38PoolRecordIds({
      stage4IncludedRecords: [
        makeRecord('rec-ok'),
        makeRecord('rec-human-old'),
        makeRecord('rec-batch-new'),
        makeRecord('rec-pilot'),
        makeRecord('rec-superseded'),
        makeRecord('rec-exposed'),
        makeRecord('01JXYZ4HCEGGZ7'),
      ],
      qualifyingArmRecordIds: new Set([
        'rec-ok',
        'rec-human-old',
        'rec-batch-new',
        'rec-pilot',
        'rec-superseded',
        'rec-exposed',
        '01JXYZ4HCEGGZ7',
      ]),
      pilotRecordIds: new Set(['rec-pilot']),
      supersededSampleMemberIds: new Set(['rec-superseded']),
      exposedBeforeCutoffIds: exposed,
    });
    expect(pool).toEqual(['rec-ok', 'rec-human-old', 'rec-batch-new']);
  });

  it('emits D38 sample metadata columns and redacts summary/detail CSVs when blindLocked is true', () => {
    const codebook: CodebookDef = { version: '2.3.0', fields: [] };
    const report = computeIndependentCoreAgreement(codebook, [], 2);
    const meta = {
      sampleId: 'samp-old',
      sampleStatus: 'SUPERSEDED' as const,
      supersededDecision: 'D38',
      supersededAt: '2026-11-28T10:00:00.000Z',
      supersededReason: 'Redrawn from snowball arm',
      poolScope: 'ALL_STAGE2_INCLUDES' as const,
      poolFrozenAt: '2026-11-29T10:00:00.000Z',
      blindLocked: true,
    };
    const roster = [
      {
        sampleOrder: 1,
        recordId: 'r1',
        shortId: 'r1',
        title: 'Paper r1',
        drawRole: 'ORIGINAL' as const,
        drawStatus: 'ACTIVE' as const,
        replacesSampleOrder: null,
        replacesRecordId: null,
        populationSource: null,
        reason: null,
        drawnAt: '2026-11-28T09:00:00.000Z',
        withdrawnAt: null,
      },
    ];
    const summary = generateIndependentCoreSummaryCsv('stage4-independent-core', report, roster, meta);
    expect(summary).toContain('sample_id,sample_status,superseded_decision,superseded_at,superseded_reason,pool_scope,pool_frozen_at');
    expect(summary).toContain('2026-11-29T10:00:00.000Z');
    expect(summary).toContain('BLIND_LOCKED');
    expect(summary).toContain('SUPERSEDED');
    expect(summary).toContain('D38');

    const detail = generateIndependentCoreDetailCsv('stage4-independent-core', codebook, [], roster, meta);
    expect(detail).toContain('pool_frozen_at');
    expect(detail).toContain('BLIND_LOCKED');
    expect(detail).toContain('Redrawn from snowball arm');
  });

  it('covers remaining edge branches in suffix matching, arm classification, and pool filtering', () => {
    expect(matchesExcludedIdSuffix('   ', ['4HCEGGZ7'])).toBe(false);
    expect(matchesExcludedIdSuffix('REC1', ['  ', 'NOMATCH'])).toBe(false);

    const searches: SearchEntry[] = [
      makeSearch('s-bw', 'BACKWARD_CITATION', 'OTHER_METHODS'),
      makeSearch('s-non-other-col', 'BACKWARD_CITATION', 'UNKNOWN_COL' as unknown as SearchEntry['prismaColumn']),
    ];
    const batches: ImportBatch[] = [
      makeBatch('b-bw', 's-bw'),
      makeBatch('b-orphan-search', 's-missing'),
      makeBatch('b-non-other-col', 's-non-other-col'),
    ];
    const records: CanonicalRecord[] = [
      makeRecord('rec-child-primary-root'),
      makeRecord('rec-child-src', { canonicalIntoId: 'rec-child-primary-root' }),
      makeRecord('rec-dup-only'),
      makeRecord('rec-non-other-col'),
      makeRecord('rec-merged', { canonicalIntoId: 'rec-child-primary-root' }),
      makeRecord('rec-comp', { primaryStudyRecordId: 'rec-child-primary-root' }),
      makeRecord('rec-not-qualifying'),
    ];
    const recordSources: RecordSource[] = [
      makeSource('rs-null', 'b-bw', 'rec-dup-only', 'SKIPPED' as unknown as RecordSource['status']),
      makeSource('rs-orphan-batch', 'b-missing', 'rec-dup-only', 'PRIMARY'),
      makeSource('rs-orphan-search', 'b-orphan-search', 'rec-dup-only', 'PRIMARY'),
      makeSource('rs-dup-only', 'b-bw', 'rec-dup-only', 'DUP_EXISTING'),
      makeSource('rs-child-primary', 'b-bw', 'rec-child-src', 'PRIMARY'),
      makeSource('rs-non-other-col', 'b-non-other-col', 'rec-non-other-col', 'PRIMARY'),
    ];

    const qualifying = classifyD38OtherMethodsArmRecordIds({ searches, batches, records, recordSources });
    expect([...qualifying]).toEqual(['rec-child-primary-root']);

    const pool = filterD38PoolRecordIds({
      stage4IncludedRecords: [
        ...records,
        makeRecord('01CUSTOM_SUFFIX'),
      ],
      qualifyingArmRecordIds: new Set(['rec-child-primary-root', '01CUSTOM_SUFFIX']),
      pilotRecordIds: new Set(),
      supersededSampleMemberIds: new Set(),
      exposedBeforeCutoffIds: new Set(),
      excludedIdSuffixes: ['CUSTOM_SUFFIX'],
    });
    expect(pool).toEqual(['rec-child-primary-root']);
  });
});
