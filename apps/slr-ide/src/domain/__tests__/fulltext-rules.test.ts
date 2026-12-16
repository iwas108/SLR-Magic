import { describe, expect, it } from 'vitest';
import {
  assembleFullTextForPrompt,
  assessFullTextHygiene,
  computeEffectiveRetrievalState,
  computePrismaFullTextCounts,
  extractNormalizedDoisFromText,
  matchCandidatePdfToRecord,
  validateNotRetrievedReason,
  type RetrievalEvent,
  type StoredFile,
} from '../fulltext/fulltext-rules';
import { normalizeTitle } from '../identification/normalizer';

describe('Full-text domain rules (C6)', () => {
  it('extracts normalized DOIs from filenames and text', () => {
    expect(
      extractNormalizedDoisFromText(
        'Paper_10.1109_JPROC.2026.001.pdf and https://doi.org/10.1016%2Fj.compag.2025.109.pdf'
      )
    ).toEqual(['10.1016/j.compag.2025.109', '10.1109/jproc.2026.001']);

    expect(extractNormalizedDoisFromText('no doi here 10.1234/   ')).toEqual([]);
    expect(extractNormalizedDoisFromText('10.1234_')).toEqual([]);
  });

  it('matches candidate PDFs by FILENAME_DOI, METADATA_DOI, PAGE1_DOI, and TITLE_SIMILARITY', () => {
    const records = [
      { id: 'r1', doiNorm: '10.1109/jproc.2026.001', title: 'Edge Digital Twin for Greenhouse Irrigation Control', titleNorm: normalizeTitle('Edge Digital Twin for Greenhouse Irrigation Control') },
      { id: 'r2', doiNorm: null, title: 'Real Time State Estimation on Microcontroller Testbed', titleNorm: normalizeTitle('Real Time State Estimation on Microcontroller Testbed') },
      { id: 'r3', doiNorm: null, title: 'ab cd', titleNorm: 'abcdefghij' },
      { id: 'r4', doiNorm: null, title: '', titleNorm: '' },
    ];

    const byFilename = matchCandidatePdfToRecord(
      {
        fileName: '10.1109_JPROC.2026.001.pdf',
        page1Text: 'Unrelated page 1 text',
      },
      records
    );
    expect(byFilename).toEqual({
      recordId: 'r1',
      matchedBy: 'FILENAME_DOI',
      score: 1,
    });

    const byMeta = matchCandidatePdfToRecord(
      {
        fileName: 'paper.pdf',
        metadataDoi: 'https://doi.org/10.1109/JPROC.2026.001',
        page1Text: 'Unrelated page 1 text',
      },
      records
    );
    expect(byMeta).toEqual({
      recordId: 'r1',
      matchedBy: 'METADATA_DOI',
      score: 1,
    });

    const byInvalidMetaThenPage1 = matchCandidatePdfToRecord(
      {
        fileName: 'paper_10.9999_notfound.pdf',
        metadataDoi: 'not-a-doi',
        page1Text: 'Published online: DOI 10.1109/JPROC.2026.001',
      },
      records
    );
    expect(byInvalidMetaThenPage1).toEqual({
      recordId: 'r1',
      matchedBy: 'PAGE1_DOI',
      score: 1,
    });

    const byUnmatchedMetaDoi = matchCandidatePdfToRecord(
      {
        fileName: 'paper.pdf',
        metadataDoi: '10.5555/unknown.999',
        page1Text:
          'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      },
      records
    );
    expect(byUnmatchedMetaDoi).toEqual({
      recordId: 'r1',
      matchedBy: 'TITLE_SIMILARITY',
      score: 0.9,
      confidence: 'LOW_CONFIDENCE',
      candidates: [
        {
          recordId: 'r1',
          matchedBy: 'TITLE_SIMILARITY',
          score: 0.9,
        },
      ],
    });

    const byTokenRecall = matchCandidatePdfToRecord(
      {
        fileName: 'study.pdf',
        page1Text:
          'A real time state estimation framework deployed on a microcontroller testbed for motors',
      },
      records
    );
    expect(byTokenRecall?.recordId).toBe('r2');
    expect(byTokenRecall?.matchedBy).toBe('TITLE_SIMILARITY');

    const noMatch = matchCandidatePdfToRecord(
      {
        fileName: 'unknown.pdf',
        page1Text: '10.8888/unmatched completely unrelated topic',
      },
      records
    );
    expect(noMatch).toBeNull();
  });

  it('assesses full-text hygiene, assembles prompt text, and computes retrieval states and PRISMA counts', () => {
    const cleanLongText = 'word '.repeat(1005);
    const cleanHygiene = assessFullTextHygiene([
      { pageNumber: 2, textRaw: 'Page two content.' },
      { pageNumber: 1, textRaw: cleanLongText },
    ]);
    expect(cleanHygiene.isShortText).toBe(false);
    expect(cleanHygiene.isGarbled).toBe(false);
    expect(cleanHygiene.needsHumanReview).toBe(false);

    const assembled = assembleFullTextForPrompt([
      { pageNumber: 2, textRaw: 'Second page' },
      { pageNumber: 1, textRaw: 'First page' },
    ]);
    expect(assembled).toBe('[Page 1]\nFirst page\n\n[Page 2]\nSecond page');

    const garbledText = '\uFFFD\x01\x0b\x0c\x0e'.repeat(30) + 'short';
    const badHygiene = assessFullTextHygiene([
      { pageNumber: 1, textRaw: garbledText },
    ]);
    expect(badHygiene.isShortText).toBe(true);
    expect(badHygiene.isGarbled).toBe(true);
    expect(badHygiene.needsHumanReview).toBe(true);
    expect(badHygiene.flags).toEqual(['SHORT_FULLTEXT', 'GARBLED_TEXT']);

    const emptyHygiene = assessFullTextHygiene([]);
    expect(emptyHygiene.totalChars).toBe(0);
    expect(emptyHygiene.garbledRatio).toBe(0);

    const file1: StoredFile = {
      id: 'f1',
      projectId: 'p1',
      recordId: 'r1',
      relativePath: 'files/r1.pdf',
      fileName: 'r1.pdf',
      fileSha256: 'abc',
      sizeBytes: 2048,
      pageCount: 2,
      matchedBy: 'MANUAL',
      createdAt: '2026-10-17T00:00:00.000Z',
    };
    const evRetrieved: RetrievalEvent = {
      id: 'e1',
      projectId: 'p1',
      recordId: 'r1',
      status: 'RETRIEVED',
      source: 'MANUAL',
      notRetrievedReason: null,
      fileId: 'f1',
      detailJson: '{}',
      createdAt: '2026-10-17T00:00:00.000Z',
    };
    const evNotRet: RetrievalEvent = {
      id: 'e2',
      projectId: 'p1',
      recordId: 'r2',
      status: 'NOT_RETRIEVED',
      source: 'MANUAL',
      notRetrievedReason: 'NO_ACCESS',
      fileId: null,
      detailJson: '{}',
      createdAt: '2026-10-17T00:00:00.000Z',
    };
    const evNotRetNullReason: RetrievalEvent = {
      ...evNotRet,
      id: 'e3',
      recordId: 'r3',
      notRetrievedReason: null,
    };

    const st1 = computeEffectiveRetrievalState({
      recordId: 'r1',
      events: [evRetrieved],
      files: [file1],
      pages: [{ pageNumber: 1, textRaw: cleanLongText }],
    });
    expect(st1.status).toBe('RETRIEVED');
    expect(st1.hygiene).not.toBeNull();

    const st2 = computeEffectiveRetrievalState({
      recordId: 'r2',
      events: [evNotRet],
      files: [],
      pages: [],
    });
    expect(st2.status).toBe('NOT_RETRIEVED');
    expect(st2.notRetrievedReason).toBe('NO_ACCESS');

    const evSoughtAfterNotRet: RetrievalEvent = {
      ...evNotRet,
      id: 'e-sought-after',
      status: 'SOUGHT',
      source: 'UNPAYWALL',
      notRetrievedReason: null,
      createdAt: '2026-10-18T00:00:00.000Z',
    };
    const stSubsequentSought = computeEffectiveRetrievalState({
      recordId: 'r2',
      events: [evNotRet, evSoughtAfterNotRet],
      files: [],
      pages: [],
    });
    expect(stSubsequentSought.status).toBe('NOT_RETRIEVED');
    expect(stSubsequentSought.notRetrievedReason).toBe('NO_ACCESS');

    const st3 = computeEffectiveRetrievalState({
      recordId: 'r3',
      events: [evNotRetNullReason],
      files: [],
      pages: [],
    });
    expect(st3.notRetrievedReason).toBe('OTHER');

    const st4 = computeEffectiveRetrievalState({
      recordId: 'r4',
      events: [],
      files: [],
      pages: [],
    });
    expect(st4.status).toBe('SOUGHT');

    const stRejected = computeEffectiveRetrievalState({
      recordId: 'r1',
      events: [evRetrieved],
      files: [file1],
      pages: [{ pageNumber: 1, textRaw: cleanLongText }],
      latestFileDecision: { action: 'REJECT' },
    });
    expect(stRejected.status).toBe('SOUGHT');

    const stReplaced = computeEffectiveRetrievalState({
      recordId: 'r1',
      events: [evRetrieved],
      files: [file1],
      pages: [{ pageNumber: 1, textRaw: cleanLongText }],
      latestFileDecision: { action: 'REPLACE' },
    });
    expect(stReplaced.status).toBe('SOUGHT');

    const stRejectedNoFiles = computeEffectiveRetrievalState({
      recordId: 'r1',
      events: [],
      files: [],
      pages: [],
      latestFileDecision: { action: 'REJECT' },
    });
    expect(stRejectedNoFiles.status).toBe('SOUGHT');
    expect(stRejectedNoFiles.activeFile).toBeNull();

    const evNotRetAfterRet: RetrievalEvent = { ...evNotRet, id: 'e-not-ret-after', recordId: 'r1', createdAt: '2026-10-18T00:00:00.000Z' };
    const stNotRetAfterRet = computeEffectiveRetrievalState({ recordId: 'r1', events: [evRetrieved, evNotRetAfterRet], files: [file1], pages: [] });
    expect(stNotRetAfterRet.status).toBe('NOT_RETRIEVED');

    const evRetAfterNotRet: RetrievalEvent = { ...evRetrieved, id: 'e-ret-after', recordId: 'r1', createdAt: '2026-10-19T00:00:00.000Z' };
    const stRetAfterNotRet = computeEffectiveRetrievalState({ recordId: 'r1', events: [evNotRetAfterRet, evRetAfterNotRet], files: [file1], pages: [] });
    expect(stRetAfterNotRet.status).toBe('RETRIEVED');
    expect(stRetAfterNotRet.hygiene).toBeNull();

    // When a manual SOUGHT event occurs after NOT_RETRIEVED (e.g. file deletion reset), status switches to SOUGHT
    const evManualSoughtAfterNotRet: RetrievalEvent = {
      ...evNotRet, id: 'e-man-sought', recordId: 'r1', status: 'SOUGHT', source: 'MANUAL', notRetrievedReason: null, createdAt: '2026-10-20T00:00:00.000Z',
    };
    const stManualSoughtAfterNotRet = computeEffectiveRetrievalState({
      recordId: 'r1', events: [evNotRetAfterRet, evManualSoughtAfterNotRet], files: [], pages: [],
    });
    expect(stManualSoughtAfterNotRet.status).toBe('SOUGHT');
    expect(stManualSoughtAfterNotRet.activeFile).toBeNull();
    expect(stManualSoughtAfterNotRet.notRetrievedReason).toBeNull();

    const counts = computePrismaFullTextCounts([st1, st2, { ...st3, notRetrievedReason: null }, st4]);
    expect(counts.reportsSought).toBe(4);
    expect(counts.reportsAssessed).toBe(1);
    expect(counts.reportsNotRetrieved).toBe(2);
    expect(counts.reportsPendingRetrieval).toBe(1);
    expect(counts.notRetrievedByReason.NO_ACCESS).toBe(1);
    expect(counts.notRetrievedByReason.OTHER).toBe(1);

    expect(validateNotRetrievedReason('no_access')).toEqual({ ok: true, value: 'NO_ACCESS' });
    expect(validateNotRetrievedReason('INVALID').ok).toBe(false);
  });
});
