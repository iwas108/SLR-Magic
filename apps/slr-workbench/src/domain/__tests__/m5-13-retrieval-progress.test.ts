import { describe, expect, it } from 'vitest';
import {
  extractDoiPrefix,
  extractFirstAuthor,
  resolvePublisherFromDoi,
} from '../fulltext/doi-publisher';
import {
  computeRetrievalProgressReport,
  matchesFullTextSearchQuery,
  matchRecordIdFromFilename,
  type ProgressRecordState,
  type ProgressSoughtRecord,
} from '../fulltext/retrieval-progress';

describe('domain/fulltext/doi-publisher', () => {
  it('extracts DOI prefixes correctly across multiple formats', () => {
    expect(extractDoiPrefix('10.1109/5.771073')).toBe('10.1109');
    expect(extractDoiPrefix('https://doi.org/10.1016/j.compag.2020.105432')).toBe('10.1016');
    expect(extractDoiPrefix('http://dx.doi.org/10.1007/s001')).toBe('10.1007');
    expect(extractDoiPrefix('doi: 10.3390/s20010001')).toBe('10.3390');
    expect(extractDoiPrefix(null)).toBeNull();
    expect(extractDoiPrefix(undefined)).toBeNull();
    expect(extractDoiPrefix('')).toBeNull();
    expect(extractDoiPrefix('not-a-doi')).toBeNull();
  });

  it('resolves publishers from DOI prefixes with fallback', () => {
    expect(resolvePublisherFromDoi('10.1109/foo')).toBe('IEEE');
    expect(resolvePublisherFromDoi('10.1016/bar')).toBe('Elsevier');
    expect(resolvePublisherFromDoi('10.1038/nature')).toBe('Springer Nature');
    expect(resolvePublisherFromDoi('10.9999/other')).toBe('Other (10.9999)');
    expect(resolvePublisherFromDoi(null)).toBe('Unknown');
    expect(resolvePublisherFromDoi('', 'Missing')).toBe('Missing');
  });

  it('extracts first author across various input formats', () => {
    expect(extractFirstAuthor('')).toBe('');
    expect(extractFirstAuthor(null)).toBe('');
    expect(extractFirstAuthor(undefined)).toBe('');
    expect(extractFirstAuthor('Doe, John; Smith, Jane')).toBe('Doe, John');
    expect(extractFirstAuthor('John Doe and Jane Smith')).toBe('John Doe');
    expect(extractFirstAuthor('Doe, John, Smith, Jane')).toBe('Doe, John');
    expect(extractFirstAuthor('Doe, John')).toBe('Doe, John');
    expect(extractFirstAuthor('["Alice Wonder", "Bob Builder"]')).toBe('Alice Wonder');
    expect(extractFirstAuthor('[{"name": "Charlie Chaplin"}]')).toBe('Charlie Chaplin');
    expect(extractFirstAuthor('[invalid json')).toBe('[invalid json');
    expect(extractFirstAuthor('[invalid json]')).toBe('[invalid json]');
    expect(extractFirstAuthor('[123]')).toBe('[123]');
    expect(extractFirstAuthor('SingleAuthor')).toBe('SingleAuthor');
  });
});

describe('domain/fulltext/retrieval-progress', () => {
  const nowMs = Date.parse('2026-11-01T12:00:00Z');

  it('computes headline counts, daily pace, estimated finish, and breakdowns', () => {
    const soughtRecords: ProgressSoughtRecord[] = [
      { id: 'REC0001', title: 'Paper 1', doi: '10.1109/1', year: 2024, authors: 'Smith, J.' },
      { id: 'REC0002', title: 'Paper 2', doi: '10.1016/2', year: 2023, authors: 'Doe, A.' },
      { id: 'REC0003', title: 'Paper 3', doi: '10.3390/3', year: 2022, authors: 'Lee, K.' },
      { id: 'REC0004', title: 'Paper 4', doi: '10.1016/4', year: null, authors: null },
      { id: 'REC0005', title: 'Paper 5', doi: '10.1007/5', year: 2021, authors: 'Brown, C.' },
      { id: 'REC0006', title: 'Paper 6', doi: '10.1007/6', year: 2020, authors: 'Evans, R.' },
    ];

    const states = new Map<string, ProgressRecordState>([
      [
        'REC0001',
        {
          status: 'RETRIEVED',
          notRetrievedReason: null,
          activeFile: {
            id: 'F1',
            fileName: 'REC0001.pdf',
            relativePath: 'rec1.pdf',
            checksPassed: true,
            isMissingOnDisk: false,
          },
          hasV2Text: true,
          latestRetrievedAt: '2026-10-28T10:00:00Z',
        },
      ],
      [
        'REC0002',
        {
          status: 'RETRIEVED',
          notRetrievedReason: null,
          activeFile: {
            id: 'F2',
            fileName: 'REC0002.pdf',
            relativePath: 'rec2.pdf',
            checksPassed: false,
            isMissingOnDisk: true,
          },
          hasV2Text: true,
          latestRetrievedAt: '2026-10-29T11:00:00Z',
        },
      ],
      [
        'REC0003',
        {
          status: 'NOT_RETRIEVED',
          notRetrievedReason: 'NO_ACCESS',
          activeFile: null,
        },
      ],
      [
        'REC0004',
        {
          status: 'SOUGHT',
          notRetrievedReason: null,
          activeFile: null,
          unpaywallStatus: 'OA_PDF',
        },
      ],
      [
        'REC0005',
        {
          status: 'SOUGHT',
          notRetrievedReason: null,
          activeFile: null,
          unpaywallStatus: 'CLOSED',
        },
      ],
    ]);

    const report = computeRetrievalProgressReport({
      soughtRecords,
      effectiveStates: states,
      nowMs,
    });

    expect(report.reportsSought).toBe(6);
    expect(report.retrievedCount).toBe(2);
    expect(report.retrievedChecksPassedCount).toBe(1);
    expect(report.retrievedNeedsReviewCount).toBe(1);
    expect(report.notRetrievedCount).toBe(1);
    expect(report.stillToRetrieveCount).toBe(3);
    expect(report.pdfishExportableCount).toBe(3);
    expect(report.stillToRetrieveMissingDoiCount).toBe(0);
    expect(report.pdfishExportableCount + report.stillToRetrieveMissingDoiCount).toBe(report.stillToRetrieveCount);
    expect(report.fileMissingOnDiskCount).toBe(1);
    expect(report.missingOnDiskFiles).toEqual([
      {
        recordId: 'REC0002',
        shortId: 'REC0002',
        title: 'Paper 2',
        fileName: 'REC0002.pdf',
        relativePath: 'rec2.pdf',
      },
    ]);
    expect(report.readyForStage2Count).toBe(1); // REC0001 only (REC0002 is missing on disk)
    expect(report.notRetrievedByReason).toEqual({ NO_ACCESS: 1 });

    // Daily series & pace
    expect(report.retrievedPerDay.length).toBe(2);
    expect(report.retrievedPerDay[0]).toEqual({ date: '2026-10-28', count: 1, cumulativeCount: 1 });
    expect(report.retrievedPerDay[1]).toEqual({ date: '2026-10-29', count: 1, cumulativeCount: 2 });
    expect(report.retrievedLast7Days).toBe(2);
    expect(report.dailyPace7d).toBe(0.29);
    expect(report.estimatedFinishDate).toBe('2026-11-12');

    // Still-to-retrieve breakdowns
    expect(report.byUnpaywallStatus).toEqual({
      oaPdf: 1,
      oaLandingOnly: 0,
      closed: 1,
      notChecked: 1,
    });
    expect(report.byPublisher).toEqual([
      { publisher: 'Springer Nature', count: 2 },
      { publisher: 'Elsevier', count: 1 },
    ]);
    expect(report.byYear).toEqual([
      { year: '2021', count: 1 },
      { year: '2020', count: 1 },
      { year: 'Unknown', count: 1 },
    ]);
  });

  it('handles 0 pace and 0 still-to-retrieve finish dates', () => {
    const reportDone = computeRetrievalProgressReport({
      soughtRecords: [],
      effectiveStates: new Map(),
      nowMs,
    });
    expect(reportDone.estimatedFinishDate).toBe('2026-11-01');

    const reportZeroPace = computeRetrievalProgressReport({
      soughtRecords: [{ id: 'R1', title: 'Pending' }],
      effectiveStates: new Map(),
      nowMs,
    });
    expect(reportZeroPace.dailyPace7d).toBe(0);
    expect(reportZeroPace.estimatedFinishDate).toBeNull();
    expect(reportZeroPace.pdfishExportableCount).toBe(0);
    expect(reportZeroPace.stillToRetrieveMissingDoiCount).toBe(1);
  });

  it('matches record-ID filenames safely without title guessing', () => {
    const knownIds = new Set(['01JM12345678901234567890AB', 'rec-002']);

    // Exact ID
    expect(
      matchRecordIdFromFilename('01JM12345678901234567890AB.pdf', knownIds)
    ).toEqual({ kind: 'MATCHED', recordId: '01JM12345678901234567890AB' });

    // Case insensitive & suffix
    expect(
      matchRecordIdFromFilename('01jm12345678901234567890ab_supp.PDF', knownIds)
    ).toEqual({ kind: 'MATCHED', recordId: '01JM12345678901234567890AB' });

    // Unknown ULID ID
    expect(
      matchRecordIdFromFilename('01UNKNOWN000000000000000000.pdf', knownIds)
    ).toEqual({ kind: 'UNKNOWN_RECORD_ID', candidateId: '01UNKNOWN000000000000000000' });

    // Unknown rec- pattern ID
    expect(
      matchRecordIdFromFilename('rec-unknown-999_final.pdf', knownIds)
    ).toEqual({ kind: 'UNKNOWN_RECORD_ID', candidateId: 'rec-unknown-999' });
    expect(
      matchRecordIdFromFilename('rec_custom_unknown.pdf', knownIds)
    ).toEqual({ kind: 'UNKNOWN_RECORD_ID', candidateId: 'rec_custom_unknown' });

    // Regular author title filename
    expect(
      matchRecordIdFromFilename('Smith_2020_DeepLearning.pdf', knownIds)
    ).toEqual({ kind: 'NOT_RECORD_ID_PATTERN' });

    // Non-PDF
    expect(
      matchRecordIdFromFilename('README.txt', knownIds)
    ).toEqual({ kind: 'NOT_RECORD_ID_PATTERN' });
  });

  it('matches full-text search query across ID, last 8 chars, DOI, title words, author, and filename', () => {
    const rec = {
      id: '01M5EY8ESFGC4H1FH8JPFRQ4N5',
      doi: '10.1016/j.compag.2024.101',
      doiNorm: '10.1016/j.compag.2024.101',
      title: 'Deep learning for crop disease classification in precision agriculture',
      authors: 'Smith, John; Doe, Jane',
    };

    expect(matchesFullTextSearchQuery(rec, null, '')).toBe(true);
    expect(matchesFullTextSearchQuery(rec, null, '01M5EY8ESFGC4H1FH8JPFRQ4N5')).toBe(true);
    expect(matchesFullTextSearchQuery(rec, null, 'PFRQ4N5')).toBe(true);
    expect(matchesFullTextSearchQuery(rec, null, 'JPFRQ4N5')).toBe(true);
    expect(matchesFullTextSearchQuery(rec, null, '10.1016/j.compag')).toBe(true);
    expect(matchesFullTextSearchQuery(rec, null, 'Smith')).toBe(true);
    expect(matchesFullTextSearchQuery(rec, null, 'Jane')).toBe(true);
    expect(matchesFullTextSearchQuery({ ...rec, doi: null, doiNorm: '10.1016/norm' }, null, '10.1016/norm')).toBe(true);
    expect(matchesFullTextSearchQuery(rec, null, 'crop disease agriculture')).toBe(true);
    expect(matchesFullTextSearchQuery(rec, 'my_harvest_paper.pdf', 'harvest')).toBe(true);
    expect(matchesFullTextSearchQuery(rec, null, 'quantum computing')).toBe(false);
  });
});
