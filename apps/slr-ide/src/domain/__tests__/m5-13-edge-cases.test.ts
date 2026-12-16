import { describe, it, expect } from 'vitest';
import {
  extractDoiPrefix,
  resolvePublisherFromDoi,
  extractFirstAuthor,
} from '../fulltext/doi-publisher';
import {
  matchesFullTextSearchQuery,
  matchRecordIdFromFilename,
} from '../fulltext/retrieval-matching';
import {
  computeRetrievalProgressReport,
  type ProgressSoughtRecord,
  type ProgressRecordState,
} from '../fulltext/retrieval-progress';

describe('M5.13 Domain Edge Cases & Branch Coverage', () => {
  it('covers doi-publisher edge cases (blank string, non-string JSON, unparseable)', () => {
    expect(extractDoiPrefix(null)).toBeNull();
    expect(extractDoiPrefix('')).toBeNull();
    expect(extractDoiPrefix('invalid_doi')).toBeNull();

    expect(resolvePublisherFromDoi(null)).toBe('Unknown');
    expect(resolvePublisherFromDoi('')).toBe('Unknown');
    expect(resolvePublisherFromDoi('10.99999/test')).toBe('Other (10.99999)');

    expect(extractFirstAuthor('')).toBe('');
    expect(extractFirstAuthor('   ')).toBe('');
    expect(extractFirstAuthor(null)).toBe('');
    expect(extractFirstAuthor(undefined)).toBe('');
    expect(extractFirstAuthor('[123, 456]')).toBe('[123, 456]');
    expect(extractFirstAuthor('["Smith, John", "Doe, Jane"]')).toBe('Smith, John');
    expect(extractFirstAuthor('[{"name": "Alice Cooper"}, {"name": "Bob"}]')).toBe('Alice Cooper');
    expect(extractFirstAuthor('[{"other": 123}]')).toBe('[{"other": 123}]');
    expect(extractFirstAuthor('[]')).toBe('[]');
    expect(extractFirstAuthor('[invalid json')).toBe('[invalid json');
    expect(extractFirstAuthor('Taylor, K.; Brown, M.')).toBe('Taylor, K.');
    expect(extractFirstAuthor('Smith, John and Doe, Jane')).toBe('Smith, John');
    expect(extractFirstAuthor('Doe, Jane')).toBe('Doe, Jane');
    expect(extractFirstAuthor('SingleAuthor')).toBe('SingleAuthor');
  });

  it('covers retrieval-matching query branches', () => {
    const rec = {
      id: '01ABCDEF1234567890XYZ',
      doi: '10.1109/test.1',
      doiNorm: '10.1109/test.1',
      title: 'Agricultural IoT sensor networks',
      authors: 'Taylor, K. and Smith, J.',
    };

    // Substring match in the middle of record ID
    expect(matchesFullTextSearchQuery(rec, null, 'cdef1234')).toBe(true);
    // Direct title match (single word)
    expect(matchesFullTextSearchQuery(rec, null, 'agricultural')).toBe(true);
    // Multi-word title match
    expect(matchesFullTextSearchQuery(rec, null, 'sensor agricultural')).toBe(true);
    // DOI match
    expect(matchesFullTextSearchQuery(rec, null, 'test.1')).toBe(true);
    // First author match
    expect(matchesFullTextSearchQuery(rec, null, 'taylor')).toBe(true);
    // Co-author match
    expect(matchesFullTextSearchQuery(rec, null, 'smith')).toBe(true);
    // Filename match
    expect(matchesFullTextSearchQuery(rec, 'my_special_paper.pdf', 'special_paper')).toBe(true);
    // Non-matching query
    expect(matchesFullTextSearchQuery(rec, 'file.pdf', 'unrelated_term_xyz')).toBe(false);
    // Query with whitespace
    expect(matchesFullTextSearchQuery(rec, null, '   ')).toBe(true);

    // Unknown ID regex variations
    const known = new Set(['REC1']);
    expect(matchRecordIdFromFilename('rec-123.PDF', known)).toEqual({
      kind: 'UNKNOWN_RECORD_ID',
      candidateId: 'rec-123',
    });
    expect(matchRecordIdFromFilename('rec_xyz_123.pdf', known)).toEqual({
      kind: 'UNKNOWN_RECORD_ID',
      candidateId: 'rec_xyz_123',
    });
    expect(matchRecordIdFromFilename('not_a_pdf.txt', known)).toEqual({
      kind: 'NOT_RECORD_ID_PATTERN',
    });
    expect(matchRecordIdFromFilename('random_document.pdf', known)).toEqual({
      kind: 'NOT_RECORD_ID_PATTERN',
    });
  });

  it('covers retrieval-progress publisher & year grouping edge cases', () => {
    const soughtRecords: ProgressSoughtRecord[] = [
      { id: 'rec-2', title: 'Study 2024', doi: '10.1016/j.compag.2024.01', authors: 'Smith, J.', year: 2024 },
      { id: 'rec-1', title: 'No DOI No Year Study', doi: null, authors: null, year: null },
      { id: 'rec-3', title: 'Study 2023', doi: '10.1109/ACCESS.2023.01', authors: 'Doe, A.', year: 2023 },
      { id: 'rec-4', title: 'Study OA Landing', doi: '10.3390/s2401', authors: null, year: 2025 },
      { id: 'rec-6', title: 'Study OA Preprint', doi: '10.3390/s2402', authors: null, year: 2025 },
      { id: 'rec-7', title: 'Study OA Not Downloadable', doi: '10.3390/s2403', authors: null, year: 2025 },
      { id: 'rec-5', title: 'Not Retrieved Unspecified', doi: null, authors: null, year: 2022 },
    ];

    const effectiveStates = new Map<string, ProgressRecordState>([
      ['rec-1', { status: 'SOUGHT', notRetrievedReason: null, activeFile: null }],
      ['rec-2', { status: 'SOUGHT', notRetrievedReason: null, activeFile: null, unpaywallStatus: 'CLOSED' }],
      ['rec-3', { status: 'SOUGHT', notRetrievedReason: null, activeFile: null, unpaywallStatus: 'OA_PDF' }],
      ['rec-4', { status: 'SOUGHT', notRetrievedReason: null, activeFile: null, unpaywallStatus: 'OA_LANDING_ONLY' }],
      ['rec-6', { status: 'SOUGHT', notRetrievedReason: null, activeFile: null, unpaywallStatus: 'OA_PREPRINT_ONLY' }],
      ['rec-7', { status: 'SOUGHT', notRetrievedReason: null, activeFile: null, unpaywallStatus: 'OA_PDF_NOT_DOWNLOADABLE' }],
      ['rec-5', { status: 'NOT_RETRIEVED', notRetrievedReason: null, activeFile: null }],
    ]);

    const report = computeRetrievalProgressReport({
      soughtRecords,
      effectiveStates,
      nowMs: Date.parse('2026-10-24T12:00:00.000Z'),
    });

    expect(report.notRetrievedByReason['UNSPECIFIED']).toBe(1);
    expect(report.byUnpaywallStatus.oaLandingOnly).toBe(3);
    expect(report.byPublisher).toEqual(
      expect.arrayContaining([
        { publisher: 'Elsevier', count: 1 },
        { publisher: 'IEEE', count: 1 },
        { publisher: 'MDPI', count: 3 },
        { publisher: 'Unknown', count: 1 },
      ])
    );
    expect(report.pdfishExportableCount).toBe(5);
    expect(report.stillToRetrieveMissingDoiCount).toBe(1);
    expect(report.byYear).toEqual(
      expect.arrayContaining([
        { year: '2025', count: 3 },
        { year: '2024', count: 1 },
        { year: '2023', count: 1 },
        { year: 'Unknown', count: 1 },
      ])
    );
  });
});
