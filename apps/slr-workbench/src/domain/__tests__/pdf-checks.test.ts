import { describe, expect, it } from 'vitest';
import {
  computeBestWindowSimilarity,
  computeLevenshteinRatio,
  computeSettingsHash,
  DEFAULT_PDF_CHECK_SETTINGS,
  evaluatePdfChecks,
  isFileEligibleForScreening,
  normalizeTextForIdentity,
  type PdfCheckInput,
} from '../fulltext/pdf-checks';

describe('evaluatePdfChecks', () => {
  const validHeader = Buffer.from('%PDF-1.4\n%...\n');
  const dummyPaperPage1 = 'Edge Digital Twin for Greenhouse Irrigation Control on STM32. Abstract: We present an executable state-estimation digital twin.';
  const dummyPaperPage2 = 'Introduction and methodology. References and DOI: 10.1109/JPROC.2026.001';
  const check = (input: PdfCheckInput, settings = DEFAULT_PDF_CHECK_SETTINGS) =>
    evaluatePdfChecks(input, settings);

  it('A.1: marks INVALID "not a PDF" when file header lacks %PDF-', () => {
    const res = check({
      fileSizeBytes: 60 * 1024,
      rawHeaderBytes: Buffer.from('NOT A PDF FILE'),
      pageCount: 3,
      pageTexts: [dummyPaperPage1, dummyPaperPage2, 'Page 3 text'],
      recordTitle: 'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      recordDoi: '10.1109/JPROC.2026.001',
    });
    expect(res.status).toBe('INVALID');
    expect(res.reasons).toContain('not a PDF');
  });

  it('A.2: marks INVALID "file size < 5 KB" when file is smaller than 5 KB', () => {
    const res = check({
      fileSizeBytes: 3 * 1024,
      rawHeaderBytes: validHeader,
      pageCount: 2,
      pageTexts: [dummyPaperPage1, dummyPaperPage2],
      recordTitle: 'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
    });
    expect(res.status).toBe('INVALID');
    expect(res.reasons).toContain('file size < 5 KB');
  });

  it('A.2: marks NEEDS_REVIEW "very small file" when file is between 5 KB and 55 KB', () => {
    const res = check({
      fileSizeBytes: 30 * 1024,
      rawHeaderBytes: validHeader,
      pageCount: 2,
      pageTexts: [dummyPaperPage1, dummyPaperPage2],
      recordTitle: 'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      recordDoi: '10.1109/JPROC.2026.001',
    });
    expect(res.status).toBe('NEEDS_REVIEW');
    expect(res.reasons).toContain('very small file');
  });

  it('A.3: marks INVALID "corrupt" when pageCount is 0 or extraction fails', () => {
    const res = check({
      fileSizeBytes: 100 * 1024,
      rawHeaderBytes: validHeader,
      pageCount: 0,
      pageTexts: [],
      extractionFailed: true,
      recordTitle: 'Edge Digital Twin',
    });
    expect(res.status).toBe('INVALID');
    expect(res.reasons).toContain('corrupt');
  });

  it('A.3: marks NEEDS_REVIEW "single page (stub or abstract only?)" when pageCount is 1', () => {
    const res = check({
      fileSizeBytes: 100 * 1024,
      rawHeaderBytes: validHeader,
      pageCount: 1,
      pageTexts: [dummyPaperPage1],
      recordTitle: 'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      recordDoi: '10.1109/JPROC.2026.001',
    });
    expect(res.status).toBe('NEEDS_REVIEW');
    expect(res.reasons).toContain('single page (stub or abstract only?)');
  });

  it('A.4: marks NEEDS_REVIEW "error or access page" when paywall/error phrases are on page 1', () => {
    const phrases = [
      'Access Denied - You do not have permission',
      'This page cannot be found (Error 404)',
      'Checking your browser before accessing',
      'Please enable cookies to continue',
      'Use of trademarks owned by the international doi foundation',
    ];
    for (const phrase of phrases) {
      const res = check({
        fileSizeBytes: 100 * 1024,
        rawHeaderBytes: validHeader,
        pageCount: 4,
        pageTexts: [`Welcome. ${phrase}. Additional text for length.`, dummyPaperPage2, 'p3', 'p4'],
        recordTitle: 'Edge Digital Twin',
      });
      expect(res.status).toBe('NEEDS_REVIEW');
      expect(res.reasons).toContain('error or access page');
    }
  });

  it('A.5: marks NEEDS_REVIEW "not a paper (programme or contents page?)" when TOC keywords exist without paper markers', () => {
    const res = check({
      fileSizeBytes: 100 * 1024,
      rawHeaderBytes: validHeader,
      pageCount: 5,
      pageTexts: [
        'Conference Program and Session Schedule for Day 2. Keynote at 09:00, lunch at 12:00.',
        'Session 1: Embedded systems. Session 2: Cloud computing.',
      ],
      recordTitle: 'Session Schedule Day 2',
    });
    expect(res.status).toBe('NEEDS_REVIEW');
    expect(res.reasons).toContain('not a paper (programme or contents page?)');
  });

  it('A.5: does NOT trigger when paper marker (e.g. abstract, introduction) is present', () => {
    const res = check({
      fileSizeBytes: 100 * 1024,
      rawHeaderBytes: validHeader,
      pageCount: 5,
      pageTexts: [
        'Conference program article. Abstract: We present our work on edge twins. Introduction follows.',
        dummyPaperPage2,
      ],
      recordTitle: 'Conference program article',
    });
    expect(res.reasons).not.toContain('not a paper (programme or contents page?)');
  });

  it('No text layer: marks NEEDS_REVIEW "no text layer (scanned?)" when all pages have < 20 chars', () => {
    const res = check({
      fileSizeBytes: 100 * 1024,
      rawHeaderBytes: validHeader,
      pageCount: 3,
      pageTexts: ['1', '   ', 'Scan img'],
      recordTitle: 'Edge Digital Twin',
    });
    expect(res.status).toBe('NEEDS_REVIEW');
    expect(res.reasons).toContain('no text layer (scanned?)');
  });

  it('A.6: matches DOI on pages 1–2 with status OK and DOI_MATCH', () => {
    const res = check({
      fileSizeBytes: 100 * 1024,
      rawHeaderBytes: validHeader,
      pageCount: 4,
      pageTexts: [
        'Edge Digital Twin Title Variant. Abstract text here.',
        'Published in IEEE Transactions. DOI: 10.1109/JPROC.2026.001.',
        'Methods...',
        'Results...',
      ],
      recordTitle: 'Some Slightly Different Title',
      recordDoi: '10.1109/JPROC.2026.001',
    });
    expect(res.status).toBe('OK');
    expect(res.matchedRule).toBe('DOI_MATCH');
    expect(res.titleSimilarityScore).toBe(1.0);
    expect(res.reasons).toHaveLength(0);
  });

  it('A.6: matches title fuzzy similarity >= 0.70 when DOI is absent or different', () => {
    const res = check({
      fileSizeBytes: 100 * 1024,
      rawHeaderBytes: validHeader,
      pageCount: 6,
      pageTexts: [
        'An Edge Digital Twin for Greenhouse Irrigation Control on STM32 Microcontrollers. Abstract: ...',
        'Section 1. Introduction. We study real-time control.',
      ],
      recordTitle: 'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      recordDoi: '10.9999/unmatched.doi',
    });
    expect(res.status).toBe('OK');
    expect(res.matchedRule).toBe('TITLE_FUZZY');
    expect(res.titleSimilarityScore).toBeGreaterThanOrEqual(0.70);
    expect(res.reasons).toHaveLength(0);
  });

  it('A.6: marks NEEDS_REVIEW "possible wrong PDF" when title similarity is < 0.70 and DOI is unmatched', () => {
    const res = check({
      fileSizeBytes: 100 * 1024,
      rawHeaderBytes: validHeader,
      pageCount: 6,
      pageTexts: [
        'Deep reinforcement learning for autonomous drone racing in GPS-denied tunnels.',
        'Introduction: Quadrotors navigating cluttered obstacles.',
      ],
      recordTitle: 'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      recordDoi: '10.1109/JPROC.2026.001',
    });
    expect(res.status).toBe('NEEDS_REVIEW');
    expect(res.matchedRule).toBe('NONE');
    expect(res.titleSimilarityScore).toBeLessThan(0.70);
    expect(res.reasons).toContain('possible wrong PDF');
  });

  it('handles edge cases in Levenshtein ratio and sliding window', () => {
    expect(computeLevenshteinRatio('', 'abc')).toBe(0);
    expect(computeLevenshteinRatio('abc', '')).toBe(0);
    expect(computeLevenshteinRatio('same', 'same')).toBe(1.0);
    expect(computeBestWindowSimilarity('???', 'some text')).toBe(0);
    expect(
      computeBestWindowSimilarity('alpha beta gamma', 'prefix alpha beta gamma suffix')
    ).toBe(1.0);
    expect(normalizeTextForIdentity('Edge-Native  Digital -- Twins (2026)!')).toBe(
      'edge native digital twins 2026'
    );
    expect(normalizeTextForIdentity(null)).toBe('');
    expect(computeBestWindowSimilarity('', 'text')).toBe(0);
    expect(computeBestWindowSimilarity('Edge Twin', '')).toBe(0);
    expect(
      computeBestWindowSimilarity(
        'Edge Digital Twin',
        'Here is the Edge Digital Twin paper for review'
      )
    ).toBe(1.0);
    expect(
      computeBestWindowSimilarity(
        'Edge Digital Twin Long Title Extension',
        'Short'
      )
    ).toBeGreaterThanOrEqual(0);
    expect(
      computeBestWindowSimilarity(
        'Exact Match',
        'Prefix Exact Match Suffix'
      )
    ).toBe(1.0);
  });

  it('respects custom settings overrides and handles empty pageTexts element', () => {
    const customSettings = {
      minSizeKbInvalid: 8, minSizeKbSuspicious: 40, fuzzyTitleThreshold: 0.85,
      errorPhrases: ['custom paywall detected'], tocKeywords: ['agenda breakdown'],
      paperMarkers: ['section 1 methodology'],
    };

    const res = check({
      fileSizeBytes: 60 * 1024, rawHeaderBytes: validHeader, pageCount: 3,
      pageTexts: [], recordTitle: null, recordDoi: null,
    }, customSettings);
    expect(res.status).toBe('OK');

    const res2 = check({
      fileSizeBytes: 50 * 1024, rawHeaderBytes: validHeader, pageCount: 3,
      pageTexts: ['Welcome! custom paywall detected on this page.'], recordTitle: 'Paper',
    }, customSettings);
    expect(res2.status).toBe('NEEDS_REVIEW');
    expect(res2.reasons).toContain('error or access page');

    const res3 = check({
      fileSizeBytes: 50 * 1024, rawHeaderBytes: validHeader, pageCount: 3,
      pageTexts: ['Conference agenda breakdown with no paper marker.'], recordTitle: 'Paper',
    }, customSettings);
    expect(res3.reasons).toContain('not a paper (programme or contents page?)');

    const res4 = check({
      fileSizeBytes: 50 * 1024, rawHeaderBytes: validHeader, pageCount: 3,
      pageTexts: ['Conference agenda breakdown with section 1 methodology present.'], recordTitle: 'Paper',
    }, customSettings);
    expect(res4.reasons).not.toContain('not a paper (programme or contents page?)');
  });

  it('evaluates isFileEligibleForScreening correctly', () => {
    expect(isFileEligibleForScreening({ status: 'OK' })).toBe(true);
    expect(isFileEligibleForScreening({ status: 'NEEDS_REVIEW' })).toBe(false);
    expect(isFileEligibleForScreening({ status: 'INVALID' })).toBe(false);
    expect(isFileEligibleForScreening(null)).toBe(false);
    expect(isFileEligibleForScreening(undefined)).toBe(false);
    expect(isFileEligibleForScreening({ status: 'INVALID' }, { action: 'CONFIRM' })).toBe(true);
    expect(isFileEligibleForScreening({ status: 'NEEDS_REVIEW' }, { action: 'CONFIRM' })).toBe(true);
    expect(isFileEligibleForScreening({ status: 'OK' }, { action: 'CONFIRM' })).toBe(true);
    expect(isFileEligibleForScreening({ status: 'OK' }, { action: 'REPLACE' })).toBe(false);
    expect(isFileEligibleForScreening({ status: 'OK' }, { action: 'REJECT' })).toBe(false);
    expect(isFileEligibleForScreening(null, { action: 'REPLACE' })).toBe(false);
    expect(isFileEligibleForScreening(null, { action: 'REJECT' })).toBe(false);
  });

  it('computes deterministic settings hash', () => {
    const h1 = computeSettingsHash(DEFAULT_PDF_CHECK_SETTINGS);
    const h2 = computeSettingsHash(DEFAULT_PDF_CHECK_SETTINGS);
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });
});
