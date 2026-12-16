import { describe, expect, it } from 'vitest';
import {
  PDFISH_CSV_HEADERS,
  buildPdfishQueueCsv,
  deriveDefaultPdfishFolderId,
  escapePdfishCsvField,
  extractPdfishDoi,
  isPdfishWorkableCandidate,
  sanitizePdfishCsvCell,
  validatePdfishFolderId,
  type PdfishQueueCandidate,
} from '../fulltext/pdfish-csv';

describe('domain/fulltext/pdfish-csv', () => {
  it('validates and derives PDFish folder IDs across edge cases', () => {
    expect(validatePdfishFolderId(null)).toEqual({ ok: false, error: 'PDFish folder ID is required.' });
    expect(validatePdfishFolderId('   ')).toEqual({ ok: false, error: 'PDFish folder ID is required.' });
    expect(validatePdfishFolderId('bad folder!')).toEqual({
      ok: false,
      error: 'PDFish folder ID may contain only letters, numbers, hyphens, and underscores (max 100 chars).',
    });
    expect(validatePdfishFolderId('a'.repeat(101)).ok).toBe(false);
    expect(validatePdfishFolderId('  edge_dt-2026  ')).toEqual({ ok: true, folderId: 'edge_dt-2026' });

    expect(
      deriveDefaultPdfishFolderId({
        configuredBatchId: 'batch_edge_dt_01',
        projectName: 'Ignored Name',
        projectId: '01PROJECT12345678',
      })
    ).toBe('edge_dt_01');
    expect(
      deriveDefaultPdfishFolderId({
        configuredBatchId: 'batch_!!!',
        projectName: 'Edge DT SLR v2 (search 1)',
        projectId: '01PROJECT12345678',
      })
    ).toBe('edge_dt_slr_v2_search_1');
    expect(
      deriveDefaultPdfishFolderId({
        configuredBatchId: null,
        projectName: '   ',
        projectId: '01PROJECT12345678',
      })
    ).toBe('slr_12345678');
    expect(
      deriveDefaultPdfishFolderId({
        configuredBatchId: undefined,
        projectName: undefined,
        projectId: '!!!',
      })
    ).toBe('slr_queue');
  });

  it('extracts PDFish-compatible DOIs and rejects missing or malformed ones', () => {
    expect(extractPdfishDoi('10.1016/j.compag.2024.101', null)).toBe('10.1016/j.compag.2024.101');
    expect(extractPdfishDoi(null, 'https://doi.org/10.1109/TII.2025.101.')).toBe('10.1109/tii.2025.101');
    expect(extractPdfishDoi('', 'doi: 10.1007/s001-23')).toBe('10.1007/s001-23');
    expect(extractPdfishDoi('not-a-doi', 'https://example.org/paper')).toBeNull();
    expect(extractPdfishDoi('10.1016/has space', null)).toBeNull();
    expect(extractPdfishDoi(null, undefined)).toBeNull();
  });

  it('sanitizes multiline cells and escapes RFC 4180 CSV fields', () => {
    expect(sanitizePdfishCsvCell(null)).toBe('');
    expect(sanitizePdfishCsvCell(undefined)).toBe('');
    expect(sanitizePdfishCsvCell(2025)).toBe('2025');
    expect(sanitizePdfishCsvCell('Line 1\r\nLine 2\u2028Line 3\t\tCol\u2029End')).toBe(
      'Line 1 Line 2 Line 3 Col End'
    );
    expect(escapePdfishCsvField('Plain Title')).toBe('Plain Title');
    expect(escapePdfishCsvField('Title with, comma and "quotes"\nnewline')).toBe(
      '"Title with, comma and ""quotes"" newline"'
    );
  });

  it('filters workable SOUGHT records with valid DOIs and formats clean 10-column CSV', () => {
    const candidates: PdfishQueueCandidate[] = [
      {
        recordId: 'REC_RETRIEVED',
        retrievalStatus: 'RETRIEVED',
        doiNorm: '10.1016/j.ret.2025.01',
        title: 'Already Retrieved',
        year: 2025,
      },
      {
        recordId: 'REC_NOT_RET',
        retrievalStatus: 'NOT_RETRIEVED',
        doiNorm: '10.1016/j.notret.2025.02',
        title: 'Marked Not Retrieved',
        year: 2025,
      },
      {
        recordId: 'REC_NO_DOI',
        retrievalStatus: 'SOUGHT',
        doiNorm: null,
        doi: '',
        title: 'Missing DOI',
        year: 2025,
      },
      {
        recordId: '   ',
        retrievalStatus: 'SOUGHT',
        doiNorm: '10.1016/j.blank.2025.03',
        title: 'Blank ID',
        year: 2025,
      },
      {
        recordId: 'REC_NULL_YEAR',
        retrievalStatus: 'SOUGHT',
        doiNorm: '10.1007/null-year',
        title: 'Null Year Paper',
        authors: 'Lee, K.',
        year: null,
        venue: 'LNCS',
        stage1DecisionDate: '2026-11-03T10:00:00.000Z',
      },
      {
        recordId: 'REC_B',
        retrievalStatus: 'SOUGHT',
        doiNorm: null,
        doi: 'https://doi.org/10.1109/ACCESS.2024.002',
        title: 'Paper B\nWith Multiline, and "Quotes"',
        authors: 'Smith, Jane; Doe, John',
        year: 2024,
        venue: null,
        stage1DecisionDate: null,
      },
      {
        recordId: 'REC_A',
        retrievalStatus: 'SOUGHT',
        doiNorm: '10.1016/j.compag.2024.001',
        title: 'Paper A',
        authors: 'Doe, John',
        year: 2024,
        venue: 'Comput. Electron. Agric.',
        stage1DecisionDate: '2026-11-01T10:00:00.000Z',
      },
      {
        recordId: 'REC_NEW',
        retrievalStatus: 'SOUGHT',
        doiNorm: '10.3390/s25010001',
        title: 'Newest Paper',
        authors: null,
        year: 2025,
        venue: 'Sensors',
        stage1DecisionDate: '2026-11-02T10:00:00.000Z',
      },
    ];

    expect(isPdfishWorkableCandidate(candidates[0]!)).toBe(false);
    expect(isPdfishWorkableCandidate(candidates[2]!)).toBe(false);
    expect(isPdfishWorkableCandidate(candidates[3]!)).toBe(false);
    expect(isPdfishWorkableCandidate(candidates[4]!)).toBe(true);

    const built = buildPdfishQueueCsv(candidates);
    expect(built.exportableCount).toBe(4);
    expect(built.missingDoiPendingCount).toBe(1);
    expect(built.csv.startsWith('\uFEFF')).toBe(false);
    expect(built.csv).not.toContain('# UNPAYWALL ERRORS');

    const lines = built.csv.trim().split('\r\n');
    expect(lines.length).toBe(5);
    expect(lines[0]).toBe(PDFISH_CSV_HEADERS.join(','));
    expect(lines[1]).toBe(
      'REC_NEW,10.3390/s25010001,https://doi.org/10.3390/s25010001,Newest Paper,,2025,Sensors,2026-11-02T10:00:00.000Z,SOUGHT,'
    );
    expect(lines[2]).toContain('REC_A,10.1016/j.compag.2024.001');
    expect(lines[3]).toContain(
      'REC_B,10.1109/access.2024.002,https://doi.org/10.1109/access.2024.002,"Paper B With Multiline, and ""Quotes""","Smith, Jane",2024,,,SOUGHT,'
    );
    expect(lines[4]).toBe(
      'REC_NULL_YEAR,10.1007/null-year,https://doi.org/10.1007/null-year,Null Year Paper,"Lee, K.",,LNCS,2026-11-03T10:00:00.000Z,SOUGHT,'
    );
  });

  it('returns header-only CSV when no workable candidates exist', () => {
    const empty = buildPdfishQueueCsv([]);
    expect(empty.exportableCount).toBe(0);
    expect(empty.missingDoiPendingCount).toBe(0);
    expect(empty.csv).toBe(`${PDFISH_CSV_HEADERS.join(',')}\r\n`);

    const sortedNulls = buildPdfishQueueCsv([
      { recordId: 'Z_NULL', retrievalStatus: 'SOUGHT', doiNorm: '10.1000/z', title: 'Z', year: null },
      { recordId: 'A_NULL', retrievalStatus: 'SOUGHT', doiNorm: '10.1000/a', title: 'A', year: null },
    ]);
    expect(sortedNulls.csv.trim().split('\r\n')[1]).toContain('A_NULL');
  });
});
