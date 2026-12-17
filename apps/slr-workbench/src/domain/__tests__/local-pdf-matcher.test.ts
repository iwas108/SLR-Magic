import { describe, expect, it } from 'vitest';
import type { JourneyRecordRowDto, RecordJourneyDetailDto } from '@/domain/journey/types';
import {
  extractExpectedPdfEntries,
  hasPdfMagicHeader,
  matchLocalPdfToRecord,
  type ExpectedRecordPdfEntry,
} from '@/domain/reporting/local-pdf-matcher';
import { canonicalJsonStringify, sha256Bytes, sha256Hex } from '@/domain/shared/sha256';

function makeRecord(id: string, shortId = id.slice(-6)): JourneyRecordRowDto {
  return {
    recordId: id,
    shortId,
    title: `Title ${id}`,
    authors: 'A. Author',
    year: 2026,
    doi: null,
    arm: 'DATABASES',
    sourceDb: 'Scopus',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    isBenchmark: false,
    terminalBucket: 'total_included',
    terminalLabel: 'Included',
    primaryReason: null,
    decisionActor: 'HUMAN_CONFIRMED',
    qaBand: 'HIGH',
    codingStatus: 'CODED',
    rCount: 3,
    buckets: ['total_included'],
    steps: [],
  };
}

function makeDetail(
  id: string,
  files: RecordJourneyDetailDto['retrieval']['files'],
  derivatives: RecordJourneyDetailDto['retrieval']['derivatives'] = []
): RecordJourneyDetailDto {
  return {
    recordId: id,
    shortId: id.slice(-6),
    title: `Title ${id}`,
    authors: 'A. Author',
    year: 2026,
    venue: 'IEEE',
    doi: null,
    arm: 'DATABASES',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    isBenchmark: false,
    steps: [],
    stage0Sources: [],
    snowballLinks: [],
    dedupe: { canonicalTargetId: null, mergedChildren: [], companionRecords: [], decisions: [] },
    stage1: null,
    retrieval: { effectiveStatus: 'RETRIEVED', notRetrievedReason: null, files, derivatives, events: [] },
    stage2: null,
    stage3: null,
    stage4: {
      status: 'CODED',
      primaryStudyRecordId: null,
      coderType: 'HUMAN',
      codebookVersion: '2.3.0',
      codebookSha256: null,
      rCount: 3,
      mCount: 0,
      nCount: 0,
      rmnDimensions: null,
      validationFlags: [],
      supersessionCount: 0,
    },
    auditEvents: [],
  };
}

describe('sha256Bytes and local-pdf-matcher', () => {
  it('computes identical SHA-256 hex for bytes and UTF-8 strings', () => {
    const text = 'edge-digital-twin-pdf';
    const bytes = new TextEncoder().encode(text);
    expect(sha256Bytes(bytes)).toBe(sha256Hex(text));
    expect(sha256Bytes(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
    expect(canonicalJsonStringify({ b: [1, null], a: 'x' })).toBe('{"a":"x","b":[1,null]}');
  });

  it('detects PDF magic header within first 1024 bytes and rejects invalid payloads', () => {
    expect(hasPdfMagicHeader(new Uint8Array([0x25, 0x50, 0x44]))).toBe(false);
    expect(hasPdfMagicHeader(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]))).toBe(true);
    const padded = new Uint8Array(40);
    padded.set([0x25, 0x50, 0x44, 0x46, 0x2d], 12);
    expect(hasPdfMagicHeader(padded)).toBe(true);
    const tooFar = new Uint8Array(1100);
    tooFar.set([0x25, 0x50, 0x44, 0x46, 0x2d], 1025);
    expect(hasPdfMagicHeader(tooFar)).toBe(false);
    expect(hasPdfMagicHeader(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00]))).toBe(false);
    expect(hasPdfMagicHeader(new Uint8Array([0x25, 0x50, 0x44, 0x00, 0x2d]))).toBe(false);
    expect(hasPdfMagicHeader(new Uint8Array([0x25, 0x50, 0x00, 0x46, 0x2d]))).toBe(false);
    expect(hasPdfMagicHeader(new Uint8Array([0x25, 0x00, 0x44, 0x46, 0x2d]))).toBe(false);
  });

  it('extracts expected PDF metadata and matches by SHA-256, filename, explicit binding, and ambiguity', () => {
    const records = [makeRecord('rec-alpha', 'ALPHA1'), makeRecord('rec-beta', 'BETA2'), makeRecord('rec-gamma', 'GAMMA3')];
    const details: Record<string, RecordJourneyDetailDto> = {
      'rec-alpha': makeDetail(
        'rec-alpha',
        [{ id: 'f1', fileName: 'alpha-paper.pdf', fileSha256: 'AAAA1111', sizeBytes: 100, pageCount: 8, matchedBy: 'DOI', latestCheckStatus: null, latestDecision: null, latestDecisionNote: null }],
        [{ id: 'd1', ladderRung: 'OCR', sourcePdfSha256: 'AAAA1111', derivedPdfSha256: 'DDDD2222', status: 'READY' }, { id: 'd2', ladderRung: 'STRIP', sourcePdfSha256: 'AAAA1111', derivedPdfSha256: null, status: 'PENDING' }]
      ),
      'rec-beta': makeDetail('rec-beta', [
        { id: 'f2', fileName: 'shared.pdf', fileSha256: '', sizeBytes: 50, pageCount: null, matchedBy: 'MANUAL', latestCheckStatus: null, latestDecision: null, latestDecisionNote: null },
      ]),
    };

    const catalog = extractExpectedPdfEntries(records, details);
    expect(catalog).toHaveLength(3);
    expect(catalog[0]?.derivativeSha256s).toEqual(['dddd2222', 'aaaa1111']);

    // Auto-match by derivative sourcePdfSha256 when expectedFiles is empty
    const srcDerivOnly = [
      { ...catalog[0]!, recordId: 'rec-src-deriv', expectedFiles: [], derivativeSha256s: ['cccc4444'] },
    ];
    expect(matchLocalPdfToRecord({ fileName: 'src.pdf', sha256: 'cccc4444' }, srcDerivOnly).recordId).toBe('rec-src-deriv');

    // Auto-match by primary SHA-256 (case-insensitive)
    expect(matchLocalPdfToRecord({ fileName: 'renamed.pdf', sha256: 'aaaa1111' }, catalog)).toEqual({
      recordId: 'rec-alpha',
      status: 'SHA256_VERIFIED',
      expectedFileName: 'alpha-paper.pdf',
      expectedSha256: 'aaaa1111',
    });

    // Auto-match by derivative SHA-256
    expect(matchLocalPdfToRecord({ fileName: 'ocr.pdf', sha256: 'dddd2222' }, catalog).status).toBe('SHA256_VERIFIED');
    // Auto-match by derivative SHA-256 when expectedFiles is empty
    const derivOnlyCatalog = [
      { ...catalog[0]!, recordId: 'rec-deriv', expectedFiles: [], derivativeSha256s: ['eeee3333'] },
    ];
    expect(matchLocalPdfToRecord({ fileName: 'deriv.pdf', sha256: 'eeee3333' }, derivOnlyCatalog)).toEqual({
      recordId: 'rec-deriv',
      status: 'SHA256_VERIFIED',
      expectedFileName: null,
      expectedSha256: 'eeee3333',
    });

    // Filename match with recorded SHA-256 -> SHA256_MISMATCH
    expect(matchLocalPdfToRecord({ fileName: 'C:\\docs\\alpha-paper.pdf', sha256: 'other' }, catalog)).toEqual({
      recordId: 'rec-alpha',
      status: 'SHA256_MISMATCH',
      expectedFileName: 'alpha-paper.pdf',
      expectedSha256: 'aaaa1111',
    });

    // Filename match via shortId.pdf when no SHA-256 is recorded -> FILENAME_MATCH
    expect(matchLocalPdfToRecord({ fileName: 'BETA2.pdf', sha256: 'any' }, catalog)).toEqual({
      recordId: 'rec-beta',
      status: 'FILENAME_MATCH',
      expectedFileName: 'shared.pdf',
      expectedSha256: null,
    });

    // Filename match via recordId.pdf when expectedFiles is empty -> FILENAME_MATCH
    expect(matchLocalPdfToRecord({ fileName: 'rec-gamma.pdf', sha256: '' }, catalog)).toEqual({
      recordId: 'rec-gamma',
      status: 'FILENAME_MATCH',
      expectedFileName: null,
      expectedSha256: null,
    });

    // Explicit binding: verified, mismatch, manual unverified (no hashes), and missing from catalog
    expect(matchLocalPdfToRecord({ fileName: 'x.pdf', sha256: 'aaaa1111' }, catalog, 'rec-alpha').status).toBe('SHA256_VERIFIED');
    expect(matchLocalPdfToRecord({ fileName: 'x.pdf', sha256: 'wrong' }, catalog, 'rec-alpha').status).toBe('SHA256_MISMATCH');
    expect(matchLocalPdfToRecord({ fileName: 'x.pdf', sha256: 'any' }, catalog, 'rec-beta').status).toBe('MANUAL_UNVERIFIED');
    expect(matchLocalPdfToRecord({ fileName: 'x.pdf', sha256: 'any' }, catalog, 'rec-gamma').status).toBe('MANUAL_UNVERIFIED');
    expect(matchLocalPdfToRecord({ fileName: 'x.pdf', sha256: 'any' }, catalog, 'rec-missing')).toEqual({
      recordId: 'rec-missing',
      status: 'MANUAL_UNVERIFIED',
      expectedFileName: null,
      expectedSha256: null,
    });

    // Unmatched when empty filename or unknown filename/hash
    expect(matchLocalPdfToRecord({ fileName: '', sha256: '' }, catalog)).toEqual({
      recordId: null,
      status: 'UNMATCHED',
      expectedFileName: null,
      expectedSha256: null,
    });
    expect(matchLocalPdfToRecord({ fileName: 'unknown.pdf', sha256: 'ffff' }, catalog)).toEqual({
      recordId: null,
      status: 'UNMATCHED',
      expectedFileName: null,
      expectedSha256: null,
    });

    // Ambiguous SHA-256 or filename across two records stays UNMATCHED
    const dupCatalog: ExpectedRecordPdfEntry[] = [
      { ...catalog[0]! },
      { ...catalog[0]!, recordId: 'rec-dup', shortId: 'DUP1' },
    ];
    expect(matchLocalPdfToRecord({ fileName: 'alpha-paper.pdf', sha256: 'aaaa1111' }, dupCatalog).status).toBe('UNMATCHED');
  });
});
