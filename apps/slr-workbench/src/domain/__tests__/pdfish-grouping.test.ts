import { describe, expect, it } from 'vitest';
import {
  classifyPdfishQueryResults,
  doesRecordNeedVerifiedFile,
  formatPdfishStatusChip,
  formatPdfishRecordChip,
  validatePdfishBaseUrl,
  type PdfishClassificationResult,
  type PdfishRecordSummary,
  type PdfishSoughtRecordInput,
  type PdfishRecordStateInput,
} from '../fulltext/pdfish-grouping';

describe('pdfish-grouping domain rules', () => {
  describe('validatePdfishBaseUrl', () => {
    it('rejects empty or whitespace URL', () => {
      expect(validatePdfishBaseUrl('')).toEqual({
        ok: false,
        error: 'PDFish Base URL or IP is required.',
      });
      expect(validatePdfishBaseUrl('   ')).toEqual({
        ok: false,
        error: 'PDFish Base URL or IP is required.',
      });
      expect(validatePdfishBaseUrl(null)).toEqual({
        ok: false,
        error: 'PDFish Base URL or IP is required.',
      });
    });

    it('rejects URL without http/https protocol', () => {
      expect(validatePdfishBaseUrl('192.168.1.50:5000')).toEqual({
        ok: false,
        error: "PDFish URL must begin with 'http://' or 'https://'.",
      });
      expect(validatePdfishBaseUrl('ftp://localhost:5000')).toEqual({
        ok: false,
        error: "PDFish URL must begin with 'http://' or 'https://'.",
      });
    });

    it('accepts and normalizes valid http/https URLs and LAN IPs', () => {
      expect(validatePdfishBaseUrl('http://localhost:5000')).toEqual({
        ok: true,
        url: 'http://localhost:5000',
      });
      expect(validatePdfishBaseUrl('http://192.168.1.100:5000/')).toEqual({
        ok: true,
        url: 'http://192.168.1.100:5000',
      });
      expect(validatePdfishBaseUrl('https://pdfish.lan:8443/subpath/')).toEqual({
        ok: true,
        url: 'https://pdfish.lan:8443/subpath',
      });
    });

    it('handles malformed URL exceptions', () => {
      expect(validatePdfishBaseUrl('http://')).toEqual({
        ok: false,
        error: 'Invalid URL format.',
      });
      expect(validatePdfishBaseUrl('http://:5000')).toEqual({
        ok: false,
        error: 'Invalid URL format.',
      });
    });
  });

  describe('formatPdfishStatusChip', () => {
    it('returns off when disabled', () => {
      expect(formatPdfishStatusChip(false)).toBe('PDFish: off');
      expect(formatPdfishStatusChip(false, 'http://localhost:5000')).toBe('PDFish: off');
    });

    it('returns not configured when enabled but empty', () => {
      expect(formatPdfishStatusChip(true, '')).toBe('PDFish: on · not configured');
      expect(formatPdfishStatusChip(true, null)).toBe('PDFish: on · not configured');
    });

    it('formats host when enabled', () => {
      expect(formatPdfishStatusChip(true, 'http://192.168.1.200:5000')).toBe(
        'PDFish: on · 192.168.1.200:5000'
      );
      expect(formatPdfishStatusChip(true, 'localhost:5000')).toBe(
        'PDFish: on · localhost:5000'
      );
    });

    it('handles unparseable host string gracefully', () => {
      // In case URL constructor throws with special characters
      const malformed = '://invalid';
      expect(formatPdfishStatusChip(true, malformed)).toContain('PDFish: on');
    });
  });

  describe('formatPdfishRecordChip', () => {
    it('returns success chip when valid', () => {
      expect(formatPdfishRecordChip({ isValid: true, retrievalStatus: 'VERIFIED' })).toEqual({
        label: 'Verified',
        badgeClass: 'success',
      });
      expect(formatPdfishRecordChip({ isValid: true, retrievalStatus: 'DOWNLOADED' })).toEqual({
        label: 'Downloaded',
        badgeClass: 'success',
      });
      expect(formatPdfishRecordChip({ isValid: true })).toEqual({
        label: 'Verified',
        badgeClass: 'success',
      });
    });

    it('returns error chip when invalid', () => {
      expect(formatPdfishRecordChip({ isValid: false, retrievalStatus: 'FAILED' })).toEqual({
        label: 'Failed',
        badgeClass: 'error',
      });
      expect(formatPdfishRecordChip({ isValid: false, retrievalStatus: 'CORRUPT' })).toEqual({
        label: 'Corrupt',
        badgeClass: 'error',
      });
      expect(formatPdfishRecordChip({ isValid: false, retrievalStatus: 'CUSTOM' })).toEqual({
        label: 'CUSTOM',
        badgeClass: 'error',
      });
      expect(formatPdfishRecordChip({ isValid: false })).toEqual({
        label: 'UNAVAILABLE',
        badgeClass: 'error',
      });
    });
  });

  describe('doesRecordNeedVerifiedFile', () => {
    it('returns true when state is undefined or status is not RETRIEVED', () => {
      expect(doesRecordNeedVerifiedFile(undefined)).toBe(true);
      expect(doesRecordNeedVerifiedFile({ status: 'SOUGHT' })).toBe(true);
      expect(doesRecordNeedVerifiedFile({ status: 'NOT_RETRIEVED' })).toBe(true);
    });

    it('returns true if RETRIEVED but activeFile is missing or missing on disk or checks failed', () => {
      expect(doesRecordNeedVerifiedFile({ status: 'RETRIEVED', activeFile: null })).toBe(true);
      expect(
        doesRecordNeedVerifiedFile({
          status: 'RETRIEVED',
          activeFile: { id: 'f1', fileName: 'test.pdf', isMissingOnDisk: true, checksPassed: true },
        })
      ).toBe(true);
      expect(
        doesRecordNeedVerifiedFile({
          status: 'RETRIEVED',
          activeFile: { id: 'f1', fileName: 'test.pdf', isMissingOnDisk: false, checksPassed: false },
        })
      ).toBe(true);
    });

    it('returns false when record is RETRIEVED with existing verified file on disk', () => {
      expect(
        doesRecordNeedVerifiedFile({
          status: 'RETRIEVED',
          activeFile: { id: 'f1', fileName: 'test.pdf', isMissingOnDisk: false, checksPassed: true },
        })
      ).toBe(false);
    });
  });

  describe('classifyPdfishQueryResults', () => {
    const records: PdfishSoughtRecordInput[] = [
      { id: 'REC001', title: 'Paper 1', doi: '10.1000/1' },
      { id: 'REC002', title: 'Paper 2', doi: '10.1000/2' },
      { id: 'REC003', title: 'Paper 3', doi: '10.1000/3' },
      { id: 'REC004', title: 'Paper 4', doi: '10.1000/4' },
      { id: 'REC005', title: 'Paper 5', doi: '10.1000/5' },
    ];

    it('classifies records into readyToAttach, alreadyVerifiedOnDisk, and unavailableInPdfish', () => {
      const states = new Map<string, PdfishRecordStateInput>([
        // REC001: sought -> needs file
        ['REC001', { status: 'SOUGHT' }],
        // REC002: retrieved + verified -> does NOT need file
        [
          'REC002',
          {
            status: 'RETRIEVED',
            activeFile: { id: 'f2', fileName: 'REC002.pdf', isMissingOnDisk: false, checksPassed: true },
          },
        ],
        // REC003: missing on disk -> needs file
        [
          'REC003',
          {
            status: 'RETRIEVED',
            activeFile: { id: 'f3', fileName: 'REC003.pdf', isMissingOnDisk: true, checksPassed: true },
          },
        ],
        // REC004: not retrieved -> needs file
        ['REC004', { status: 'NOT_RETRIEVED' }],
        // REC005: not in states -> needs file
      ]);

      const pdfishRecords: Record<string, PdfishRecordSummary> = {
        REC001: {
          recordId: 'REC001',
          isValid: true,
          retrievalStatus: 'VERIFIED',
          titleMatchScore: 98.5,
          pageCount: 12,
          fileSizeBytes: 2000000,
          sha256: 'sha1',
          validityReason: 'Verified on disk',
        },
        REC002: {
          recordId: 'REC002',
          isValid: true,
          retrievalStatus: 'VERIFIED',
          sha256: 'sha2',
        },
        REC003: {
          recordId: 'REC003',
          isValid: true,
          retrievalStatus: 'DOWNLOADED',
          titleMatchScore: 85.0,
          pageCount: 6,
          fileSizeBytes: 1200000,
          sha256: 'sha3',
          validityReason: 'Downloaded from host',
        },
        REC004: {
          recordId: 'REC004',
          isValid: false,
          retrievalStatus: 'FAILED',
          validityReason: 'Status FAILED not eligible',
        },
        // REC005 not in pdfishRecords
      };

      const result: PdfishClassificationResult = classifyPdfishQueryResults({
        soughtRecords: records,
        effectiveStates: states,
        pdfishRecords,
      });

      // readyToAttach: REC001 (sought), REC003 (missing on disk, needs file)
      expect(result.readyToAttach.map((r) => r.recordId)).toEqual(['REC001', 'REC003']);
      expect(result.readyToAttach[0]?.pdfishStatus).toBe('VERIFIED');
      expect(result.readyToAttach[1]?.pdfishStatus).toBe('DOWNLOADED');

      // alreadyVerifiedOnDisk: REC002
      expect(result.alreadyVerifiedOnDisk.map((r) => r.recordId)).toEqual(['REC002']);

      // unavailableInPdfish: REC004 (failed in pdfish), REC005 (not found in pdfish)
      expect(result.unavailableInPdfish.map((r) => r.recordId)).toEqual(['REC004', 'REC005']);
      expect(result.unavailableInPdfish[0]?.reason).toBe('Status FAILED not eligible');
      expect(result.unavailableInPdfish[1]?.reason).toBe('Not found in PDFish database');
    });

    it('falls back to default reason if validityReason is empty on invalid pdfish record', () => {
      const states = new Map<string, PdfishRecordStateInput>([['REC001', { status: 'SOUGHT' }]]);
      const pdfishRecords: Record<string, PdfishRecordSummary> = {
        REC001: {
          recordId: 'REC001',
          isValid: false,
          retrievalStatus: 'CORRUPT',
        },
      };

      const result = classifyPdfishQueryResults({
        soughtRecords: [{ id: 'REC001', title: 'Paper 1' }],
        effectiveStates: states,
        pdfishRecords,
      });

      expect(result.unavailableInPdfish[0]?.reason).toBe(
        "Status 'CORRUPT' not eligible for valid PDF retrieval"
      );

      const resultUnknown = classifyPdfishQueryResults({
        soughtRecords: [{ id: 'REC001', title: 'Paper 1' }],
        effectiveStates: states,
        pdfishRecords: {
          REC001: {
            recordId: 'REC001',
            isValid: false,
          },
        },
      });

      expect(resultUnknown.unavailableInPdfish[0]?.reason).toBe(
        "Status 'UNKNOWN' not eligible for valid PDF retrieval"
      );
    });
  });
});
