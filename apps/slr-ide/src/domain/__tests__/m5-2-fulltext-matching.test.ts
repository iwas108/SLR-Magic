import { describe, expect, it } from 'vitest';
import {
  assessFullTextHygiene,
  matchCandidatePdfToRecord,
  type CandidateRecordInput,
} from '../fulltext/fulltext-rules';
import {
  DEFAULT_PDF_CHECK_SETTINGS,
  evaluatePdfChecks,
} from '../fulltext/pdf-checks';

describe('M5.2 Full-text candidate matching and hygiene unit tests', () => {
  const records: CandidateRecordInput[] = [
    {
      id: 'rec_01',
      doiNorm: '10.1109/tac.2026.1234567',
      title: 'Model Predictive Control in Microcontrollers with Constrained SRAM',
      titleNorm: 'model predictive control in microcontrollers with constrained sram',
    },
    {
      id: 'rec_02',
      doiNorm: '10.1016/j.automatica.2025.998877',
      title: 'Distributed Kalman Filtering for Wireless Sensor Networks',
      titleNorm: 'distributed kalman filtering for wireless sensor networks',
    },
  ];

  it('matches exact DOI from filename', () => {
    const res = matchCandidatePdfToRecord(
      { fileName: '10.1109_tac.2026.1234567.pdf', page1Text: 'Random text.' },
      records
    );
    expect(res).not.toBeNull();
    expect(res?.recordId).toBe('rec_01');
    expect(res?.matchedBy).toBe('FILENAME_DOI');
    expect(res?.score).toBe(1.0);
  });

  it('matches exact DOI from PDF metadata', () => {
    const res = matchCandidatePdfToRecord(
      { fileName: 'paper_42.pdf', metadataDoi: '10.1016/j.automatica.2025.998877', page1Text: 'Abstract.' },
      records
    );
    expect(res).not.toBeNull();
    expect(res?.recordId).toBe('rec_02');
    expect(res?.matchedBy).toBe('METADATA_DOI');
    expect(res?.score).toBe(1.0);
  });

  it('matches exact DOI on page 1', () => {
    const res = matchCandidatePdfToRecord(
      { fileName: 'scan_001.pdf', page1Text: 'Journal of Systems\nDOI: 10.1109/tac.2026.1234567\nOnline.' },
      records
    );
    expect(res).not.toBeNull();
    expect(res?.recordId).toBe('rec_01');
    expect(res?.matchedBy).toBe('PAGE1_DOI');
    expect(res?.score).toBe(1.0);
  });

  it('matches exact DOI on page 2 (first two pages)', () => {
    const res = matchCandidatePdfToRecord(
      {
        fileName: 'article_no_doi_p1.pdf',
        page1Text: 'Title page without explicit DOI header.',
        page2Text: 'Copyright IEEE 2026. DOI: 10.1109/tac.2026.1234567. All rights reserved.',
      },
      records
    );
    expect(res).not.toBeNull();
    expect(res?.recordId).toBe('rec_01');
    expect(res?.matchedBy).toBe('FIRST_TWO_PAGES_DOI');
    expect(res?.score).toBe(1.0);
  });

  it('matches title similarity >= 0.90 but rejects < 0.90', () => {
    // 0.99 similarity (single trailing 's') -> pass >= 0.90
    const passRes = matchCandidatePdfToRecord(
      {
        fileName: 'Model_Predictive_Control_in_Microcontrollers_with_Constrained_SRAMs.pdf',
        page1Text: 'Introduction to embedded optimization.',
      },
      records
    );
    expect(passRes).not.toBeNull();
    expect(passRes?.recordId).toBe('rec_01');
    expect(passRes?.matchedBy).toBe('TITLE_SIMILARITY');
    expect(passRes?.score).toBeGreaterThanOrEqual(0.90);

    // 0.89 similarity (different phrasing) -> rejected (< 0.90)
    const rejectRes = matchCandidatePdfToRecord(
      {
        fileName: 'Model_Predictive_Control_in_Microcontrollers_with_Small_SRAM_Space.pdf',
        page1Text: 'Introduction to embedded optimization.',
      },
      records
    );
    expect(rejectRes).toBeNull();
  });

  it('rejects candidate with length ratio < 0.60 despite partial keyword match', () => {
    const res = matchCandidatePdfToRecord(
      { fileName: 'Microcontrollers.pdf', page1Text: 'Short summary about microcontrollers.' },
      records
    );
    expect(res).toBeNull();
  });

  it('assesses full-text hygiene for short and garbled text', () => {
    const shortPages = [{ pageNumber: 1, textRaw: 'This is a short report with only eight words.' }];
    const shortHygiene = assessFullTextHygiene(shortPages);
    expect(shortHygiene.isShortText).toBe(true);
    expect(shortHygiene.flags).toContain('SHORT_FULLTEXT');
    expect(shortHygiene.needsHumanReview).toBe(true);

    const garbledText = 'Normal header.\n' + '\u0000\u0001\u0002\u0003\u0004\u0005\u0006\u0007\u0008\uFFFD'.repeat(20);
    const garbledPages = [{ pageNumber: 1, textRaw: garbledText }];
    const garbledHygiene = assessFullTextHygiene(garbledPages);
    expect(garbledHygiene.isGarbled).toBe(true);
    expect(garbledHygiene.flags).toContain('GARBLED_TEXT');

    const cleanWord = 'control optimization telemetry algorithm microcontroller ';
    const cleanPages = [
      { pageNumber: 1, textRaw: cleanWord.repeat(150) },
      { pageNumber: 2, textRaw: cleanWord.repeat(150) },
    ];
    const cleanHygiene = assessFullTextHygiene(cleanPages);
    expect(cleanHygiene.isShortText).toBe(false);
    expect(cleanHygiene.isGarbled).toBe(false);
    expect(cleanHygiene.needsHumanReview).toBe(false);
    expect(cleanHygiene.flags).toHaveLength(0);
  });

  it('evaluates PDF checks A.1 to A.6 correctly', () => {
    const headerPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    const headerNotPdf = new Uint8Array([0x48, 0x54, 0x4d, 0x4c, 0x20]); // HTML

    // A.1: Non-PDF header
    const checkA1 = evaluatePdfChecks(
      { fileSizeBytes: 200_000, rawHeaderBytes: headerNotPdf, pageCount: 10, pageTexts: ['Sample text'] },
      DEFAULT_PDF_CHECK_SETTINGS
    );
    expect(checkA1.status).toBe('INVALID');
    expect(checkA1.reasons).toContain('not a PDF');

    // A.2: File size < 5 KB
    const checkA2 = evaluatePdfChecks(
      { fileSizeBytes: 2_048, rawHeaderBytes: headerPdf, pageCount: 1, pageTexts: ['Tiny stub'] },
      DEFAULT_PDF_CHECK_SETTINGS
    );
    expect(checkA2.status).toBe('INVALID');
    expect(checkA2.reasons).toContain('file size < 5 KB');

    // A.4: Error phrase (Access denied)
    const checkA4 = evaluatePdfChecks(
      { fileSizeBytes: 100_000, rawHeaderBytes: headerPdf, pageCount: 3, pageTexts: ['Permission required. Access denied.'] },
      DEFAULT_PDF_CHECK_SETTINGS
    );
    expect(checkA4.status).toBe('NEEDS_REVIEW');
    expect(checkA4.reasons).toContain('error or access page');

    // A.5: Table of contents only
    const checkA5 = evaluatePdfChecks(
      { fileSizeBytes: 100_000, rawHeaderBytes: headerPdf, pageCount: 5, pageTexts: ['Conference guide table of contents schedule.'] },
      DEFAULT_PDF_CHECK_SETTINGS
    );
    expect(checkA5.status).toBe('NEEDS_REVIEW');
    expect(checkA5.reasons).toContain('not a paper (programme or contents page?)');
  });

  it('matches title similarity via metadataTitle and handles short titles', () => {
    const metaRes = matchCandidatePdfToRecord(
      {
        fileName: 'unrelated_filename.pdf',
        metadataTitle: 'Model Predictive Control in Microcontrollers with Constrained SRAMs',
        page1Text: 'Embedded control telemetry.',
      },
      records
    );
    expect(metaRes?.matchedBy).toBe('TITLE_SIMILARITY');

    const shortRec = [{ id: 'rec_short', doiNorm: null, title: 'Short title', titleNorm: 'short title' }];
    const shortRes = matchCandidatePdfToRecord(
      { fileName: 'unrelated_filename.pdf', page1Text: 'Short title appearing here.' },
      shortRec
    );
    expect(shortRes).toBeNull();

    const p2Res = matchCandidatePdfToRecord(
      { fileName: 'unrelated.pdf', page1Text: 'No doi.', page2Text: 'Unmatched DOI: 10.9999/unknown.doi.2026.' },
      records
    );
    expect(p2Res).toBeNull();
  });

  it('flags ambiguous match when pages 1-2 contain more than one pool DOI', () => {
    const res = matchCandidatePdfToRecord(
      {
        fileName: 'proceedings_article.pdf',
        page1Text: 'Article intro. Primary paper DOI: 10.1109/tac.2026.1234567.',
        page2Text: 'References: [1] Kalman filtering in WSNs, DOI: 10.1016/j.automatica.2025.998877.',
      },
      records
    );

    expect(res).not.toBeNull();
    expect(res?.isAmbiguous).toBe(true);
    expect(res?.confidence).toBe('AMBIGUOUS');
    expect(res?.candidates).toHaveLength(2);
    const candidateIds = res?.candidates?.map((c) => c.recordId);
    expect(candidateIds).toContain('rec_01');
    expect(candidateIds).toContain('rec_02');
  });

  it('flags ambiguous match when two pool records score >= 0.90 on title similarity', () => {
    const twoCloseRecords: CandidateRecordInput[] = [
      {
        id: 'rec_twin_a',
        doiNorm: null,
        title: 'Digital Twin Architectures for Edge Microcontrollers and Sensors',
        titleNorm: 'digital twin architectures for edge microcontrollers and sensors',
      },
      {
        id: 'rec_twin_b',
        doiNorm: null,
        title: 'Digital Twin Architecture for Edge Microcontrollers and Sensors',
        titleNorm: 'digital twin architecture for edge microcontrollers and sensors',
      },
    ];

    const res = matchCandidatePdfToRecord(
      {
        fileName: 'Digital_Twin_Architectures_for_Edge_Microcontrollers_and_Sensor.pdf',
        page1Text: 'Paper exploring edge digital twins.',
      },
      twoCloseRecords
    );

    expect(res).not.toBeNull();
    expect(res?.isAmbiguous).toBe(true);
    expect(res?.confidence).toBe('AMBIGUOUS');
    expect(res?.candidates).toHaveLength(2);
    const candidateIds = res?.candidates?.map((c) => c.recordId);
    expect(candidateIds).toContain('rec_twin_a');
    expect(candidateIds).toContain('rec_twin_b');
  });

  it('labels substring or token recall match as LOW_CONFIDENCE instead of automatic match', () => {
    const lowConfRec: CandidateRecordInput[] = [
      { id: 'rec_dt', doiNorm: null, title: 'Digital Twins', titleNorm: 'digital twins' },
    ];

    const res = matchCandidatePdfToRecord(
      { fileName: 'unrelated.pdf', page1Text: 'Section 1 mentions digital twins as a future work item.' },
      lowConfRec,
      { allowLowConfidence: true }
    );

    expect(res).not.toBeNull();
    expect(res?.recordId).toBe('rec_dt');
    expect(res?.confidence).toBe('LOW_CONFIDENCE');
    expect(res?.isAmbiguous).toBeFalsy();
  });

  it('handles empty candidate title and short title token recall', () => {
    const resEmpty = matchCandidatePdfToRecord(
      { fileName: '', metadataTitle: '', page1Text: '' },
      [{ id: 'rec_x', doiNorm: null, title: 'Some Long Paper Title Here', titleNorm: 'some long paper title here' }]
    );
    expect(resEmpty).toBeNull();

    const shortRec = [{ id: 'rec_short', doiNorm: null, title: 'Short One', titleNorm: 'short one' }];
    const resShort = matchCandidatePdfToRecord(
      { fileName: 'unrelated.pdf', page1Text: 'Totally unrelated text without match.' },
      shortRec,
      { allowLowConfidence: true }
    );
    expect(resShort).toBeNull();

    const jumbledRec = [{
      id: 'rec_jumbled',
      doiNorm: null,
      title: 'Neural Network Architectures for Medical Imaging',
      titleNorm: 'neural network architectures for medical imaging',
    }];
    const resJumbled = matchCandidatePdfToRecord(
      { fileName: 'unrelated.pdf', page1Text: 'Medical imaging architectures for neural network systems analysis.' },
      jumbledRec,
      { allowLowConfidence: true }
    );
    expect(resJumbled?.confidence).toBe('LOW_CONFIDENCE');
    expect(resJumbled?.recordId).toBe('rec_jumbled');
  });
});


