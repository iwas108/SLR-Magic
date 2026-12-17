import { describe, expect, it } from 'vitest';
import {
  GROUP_LABELS,
  formatUnpaywallStatusChip,
  groupScannedFolderResults,
} from '../fulltext/folder-grouping';

describe('M5.13.2 folder-grouping unit tests', () => {
  it('correctly groups record-ID matches under recordIdMatches and never as DOI', () => {
    const res = groupScannedFolderResults({
      matches: [
        {
          fileName: '01JM12345678901234567890AB.pdf',
          recordId: '01JM12345678901234567890AB',
          recordTitle: 'Paper A',
          matchedBy: 'RECORD_ID_FILENAME',
          pageCount: 10,
        },
      ],
      proposals: [
        {
          fileName: '01JM98765432109876543210CD.pdf',
          recordId: '01JM98765432109876543210CD',
          recordTitle: 'Paper B',
          matchedBy: 'RECORD_ID_FILENAME',
          pageCount: 8,
        },
      ],
    });

    expect(GROUP_LABELS.recordIdMatches).toBe('Matched by record ID');
    expect(res.recordIdMatches).toHaveLength(2);
    expect(res.recordIdMatches[0]?.fileName).toBe('01JM12345678901234567890AB.pdf');
    expect(res.recordIdMatches[1]?.fileName).toBe('01JM98765432109876543210CD.pdf');
    expect(res.doiMatches).toHaveLength(0);
    expect(res.titleMatches).toHaveLength(0);
  });

  it('correctly groups DOI matches for all DOI matching methods', () => {
    const res = groupScannedFolderResults({
      proposals: [
        {
          fileName: 'paper_fn_doi.pdf',
          recordId: 'rec-1',
          recordTitle: 'Title 1',
          matchedBy: 'FILENAME_DOI',
          score: 1.0,
        },
        {
          fileName: 'paper_meta_doi.pdf',
          recordId: 'rec-2',
          recordTitle: 'Title 2',
          matchedBy: 'METADATA_DOI',
          score: 1.0,
        },
        {
          fileName: 'paper_p1_doi.pdf',
          recordId: 'rec-3',
          recordTitle: 'Title 3',
          matchedBy: 'PAGE1_DOI',
          score: 0.95,
        },
        {
          fileName: 'paper_p2_doi.pdf',
          recordId: 'rec-4',
          recordTitle: 'Title 4',
          matchedBy: 'FIRST_TWO_PAGES_DOI',
          score: 0.9,
        },
      ],
    });

    expect(GROUP_LABELS.doiMatches).toBe('Matched by DOI');
    expect(res.doiMatches).toHaveLength(4);
    expect(res.doiMatches.map((d) => d.matchedBy)).toEqual([
      'FILENAME_DOI',
      'METADATA_DOI',
      'PAGE1_DOI',
      'FIRST_TWO_PAGES_DOI',
    ]);
  });

  it('correctly groups title similarity matches', () => {
    const res = groupScannedFolderResults({
      proposals: [
        {
          fileName: 'machine_learning_paper.pdf',
          recordId: 'rec-10',
          recordTitle: 'Machine Learning in Farming',
          matchedBy: 'TITLE_SIMILARITY',
          score: 0.88,
          pageCount: 12,
        },
      ],
    });

    expect(GROUP_LABELS.titleMatches).toBe('Matched by title (needs a look)');
    expect(res.titleMatches).toHaveLength(1);
    expect(res.titleMatches[0]?.matchedBy).toBe('TITLE_SIMILARITY');
    expect(res.titleMatches[0]?.score).toBe(0.88);
  });

  it('correctly groups second files from secondFiles and duplicate proposals', () => {
    const res = groupScannedFolderResults({
      secondFiles: [
        {
          fileName: 'extra_rec1.pdf',
          recordId: 'rec-1',
          recordTitle: 'Paper 1',
          existingFileName: 'original_rec1.pdf',
        },
      ],
      proposals: [
        {
          fileName: 'duplicate_rec2.pdf',
          recordId: 'rec-2',
          recordTitle: 'Paper 2',
          matchedBy: 'FILENAME_DOI',
          isDuplicate: true,
        },
      ],
    });

    expect(GROUP_LABELS.secondFiles).toBe('Second file for a record that already has a PDF');
    expect(res.secondFiles).toHaveLength(2);
    expect(res.secondFiles[0]?.existingFileName).toBe('original_rec1.pdf');
    expect(res.secondFiles[1]?.fileName).toBe('duplicate_rec2.pdf');
  });

  it('correctly groups ambiguous, low confidence, unknown, and unmatched files', () => {
    const res = groupScannedFolderResults({
      proposals: [
        {
          fileName: 'ambiguous_study.pdf',
          recordId: 'rec-ambig',
          recordTitle: 'Ambig Title',
          matchedBy: 'TITLE_SIMILARITY',
          isAmbiguous: true,
        },
        {
          fileName: 'low_conf_study.pdf',
          recordId: 'rec-low',
          recordTitle: 'Low Title',
          matchedBy: 'TITLE_SIMILARITY',
          confidence: 'LOW_CONFIDENCE',
        },
        {
          fileName: 'weird_method.pdf',
          recordId: 'rec-weird',
          recordTitle: 'Weird Title',
          matchedBy: 'UNKNOWN_METHOD',
        },
      ],
      unmatchedFiles: ['random_document.pdf', '01UNKNOWN000000000000000000.pdf'],
    });

    expect(GROUP_LABELS.unmatched).toBe('Unknown record ID / unmatched');
    expect(res.unmatched).toHaveLength(5);
    expect(res.unmatched.some((u) => u.fileName === 'ambiguous_study.pdf')).toBe(true);
    expect(res.unmatched.some((u) => u.fileName === 'low_conf_study.pdf')).toBe(true);
    expect(res.unmatched.some((u) => u.fileName === 'weird_method.pdf')).toBe(true);
    expect(res.unmatched.some((u) => u.fileName === 'random_document.pdf')).toBe(true);
  });

  it('correctly groups failed checks', () => {
    const res = groupScannedFolderResults({
      failedChecks: [
        {
          fileName: 'corrupt_doc.pdf',
          recordId: 'rec-99',
          reason: 'Extraction failed: invalid PDF structure',
        },
      ],
    });

    expect(GROUP_LABELS.failedChecks).toBe('Failed checks');
    expect(res.failedChecks).toHaveLength(1);
    expect(res.failedChecks[0]?.reason).toContain('Extraction failed');
  });

  it('deduplicates across groups if the same filename appears in multiple raw inputs', () => {
    const res = groupScannedFolderResults({
      failedChecks: [
        {
          fileName: 'file_a.pdf',
          reason: 'Corrupt',
        },
      ],
      matches: [
        {
          fileName: 'file_a.pdf',
          recordId: 'rec-a',
          recordTitle: 'Title A',
          matchedBy: 'RECORD_ID_FILENAME',
          pageCount: 0,
        },
      ],
      unmatchedFiles: ['file_a.pdf'],
    });

    expect(res.failedChecks).toHaveLength(1);
    expect(res.recordIdMatches).toHaveLength(0);
    expect(res.unmatched).toHaveLength(0);
  });

  it('skips proposals whose fileName has already been seen in matches or earlier proposals', () => {
    const res = groupScannedFolderResults({
      matches: [
        {
          fileName: 'duplicate_proposal.pdf',
          recordId: 'rec-1',
          recordTitle: 'Paper 1',
          matchedBy: 'RECORD_ID_FILENAME',
          pageCount: 5,
        },
      ],
      proposals: [
        {
          fileName: 'duplicate_proposal.pdf',
          recordId: 'rec-2',
          recordTitle: 'Paper 2',
          matchedBy: 'FILENAME_DOI',
          score: 1.0,
        },
      ],
    });
    expect(res.recordIdMatches).toHaveLength(1);
    expect(res.doiMatches).toHaveLength(0);
  });

  it('formats unpaywall status chips according to spec', () => {
    expect(formatUnpaywallStatusChip(false)).toBe('Unpaywall: off');
    expect(formatUnpaywallStatusChip(false, 'some@email.com')).toBe('Unpaywall: off');
    expect(formatUnpaywallStatusChip(true, '')).toBe('Unpaywall: on · not configured');
    expect(formatUnpaywallStatusChip(true, null)).toBe('Unpaywall: on · not configured');
    expect(formatUnpaywallStatusChip(true, 'a@wur.nl')).toBe('Unpaywall: on · a@wur.nl');
    expect(formatUnpaywallStatusChip(true, 'aditya.suranata@wur.nl')).toBe('Unpaywall: on · a…@wur.nl');
    expect(formatUnpaywallStatusChip(true, 'researcher@institution.edu')).toBe('Unpaywall: on · r…@institution.edu');
  });
});
