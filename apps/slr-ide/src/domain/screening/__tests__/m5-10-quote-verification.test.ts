import { describe, expect, it } from 'vitest';
import {
  joinPdfTextItems,
  type PdfTextItem,
} from '../../fulltext/pdf-geometry-join';
import {
  matchQuoteInFullText,
} from '../quote-verifier';
import { matchTableCellsQuote } from '../quote-table-matcher';
import { matchGapTolerantQuote, matchCompactQuoteOnPage } from '../quote-compact-matcher';

describe('M5.10 quote verification improvements', () => {
  describe('joinPdfTextItems (geometry-aware extraction)', () => {
    it('joins ligature items and subscripts without space when gap < 0.2 * fontHeight', () => {
      const items: PdfTextItem[] = [
        // 'fl' and 'atten'
        { str: 'fl', transform: [10, 0, 0, 10, 50, 700], width: 8, height: 10, hasEOL: false },
        { str: 'atten', transform: [10, 0, 0, 10, 58.5, 700], width: 25, height: 10, hasEOL: false },
        // normal space to 'the' (gap = 70 - (58.5 + 25) = 6.5 > 2.0)
        { str: 'the', transform: [10, 0, 0, 10, 90, 700], width: 15, height: 10, hasEOL: false },
        // subscript: 'V' and 'i' (gap = 115.5 - (90 + 15 + 10) ... let's specify)
        { str: 'curve', transform: [10, 0, 0, 10, 110, 700], width: 25, height: 10, hasEOL: false },
        { str: 'V', transform: [10, 0, 0, 10, 140, 700], width: 7, height: 10, hasEOL: false },
        { str: 'i', transform: [7, 0, 0, 7, 147.2, 698], width: 3, height: 7, hasEOL: true },
      ];

      const res = joinPdfTextItems(items);
      expect(res.text).toBe('flatten the curve Vi\n');
      expect(res.itemOffsets).toHaveLength(6);
    });
  });

  describe('Character and encoding normalizations', () => {
    it('matches broken font encoding ¼ as = before NFKC', () => {
      const pageText = '[Page 1]\nFor each index i ¼ 1–4, the experimental parameter was fixed.';
      const quote = 'For each index i = 1–4, the experimental parameter was fixed.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
    });

    it('matches verbatim fraction 1¼ in correctly', () => {
      const pageText = '[Page 1]\nThe pipeline diameter measured exactly 1¼ in throughout the trial.';
      const quote = 'The pipeline diameter measured exactly 1¼ in throughout the trial.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
    });

    it('handles soft hyphens and line-end hyphens with trailing space', () => {
      const pageText = '[Page 1]\nEarly diag-\n nosis of the fea-\n ture was confirmed in all subjects.';
      const quote = 'Early diagnosis of the feature was confirmed in all subjects.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
      expect(res.matchType).toBe('EXACT');
    });

    it('matches compound words split at a line end (real-\\ntime vs real-time) as EXACT (Item 11)', () => {
      const pageText = '[Page 1]\nThe controller processes real-\ntime telemetry and state-of-\nthe-art sensor feeds.';
      const quote = 'The controller processes real-time telemetry and state-of-the-art sensor feeds.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
      expect(res.matchType).toBe('EXACT');
    });

    it('maps mis-mapped ligature code point U+0D75 to ff in normaliser (Item 11)', () => {
      const pageText = '[Page 1]\nThe e\u0D75ective di\u0D75usion coe\u0D75icient remained constant across trials.';
      const quote = 'The effective diffusion coefficient remained constant across trials.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
      expect(res.matchType).toBe('EXACT');
    });
  });

  describe('Compact matching (spec 2b item 2)', () => {
    it('verifies quote via compact match when letters and digits match', () => {
      const pageText = '[Page 1]\nExtensive classi fi cation pro fi les indicated strong baseline separation.';
      const quote = 'Extensive classification profiles indicated strong baseline separation.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
      expect(res.matchType).toBe('NORMALISED');
      expect(res.page).toBe(1);
    });

    it('rejects compact match when segment length is below 25-char guard', () => {
      const pageText = '[Page 1]\nShort text here.';
      const quote = 'Short text here.'; // 13 compact chars < 25
      const res = matchQuoteInFullText({
        quote,
        sourceText: pageText.replace('Short text', 'Sh ort text'), // Break exact/fuzzy
      });
      expect(res.quoteVerified).toBe(false);
      expect(res.matchType).toBe('UNVERIFIED');
    });

    it('fails compact match when text has wrong characters (negative test)', () => {
      const pageText = '[Page 1]\nExtensive classification profiles indicated strong baseline separation.';
      const quote = 'Extensive classification profiles indicated weak baseline separation.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(false);
      expect(res.matchType).toBe('UNVERIFIED');
    });

    it('handles compact quote edge cases (empty segments, leading ellipsis, empty pageText)', () => {
      expect(matchCompactQuoteOnPage('...', 'Some valid page text', 1)).toBeNull();
      expect(matchCompactQuoteOnPage('... a very long valid first segment here ... and another very long valid second segment here', '', 1)).toBeNull();
      const res = matchCompactQuoteOnPage(
        '... a very long valid first segment here ... and another very long valid second segment here',
        'a very long valid first segment here with intervening and another very long valid second segment here',
        1
      );
      expect(res).not.toBeNull();
      expect(res?.quoteVerified).toBe(true);
    });
  });

  describe('Gap-tolerant matching (spec 2b item 3)', () => {
    it('matches clauses across page break or figure caption within 600 chars', () => {
      const pageText =
        '[Page 1]\nThe preliminary treatment phase began in January,\n' +
        'Fig 1: Schematic layout of the clinical protocol.\n' +
        '[Page 2]\nand continued until all primary endpoints were achieved.';
      const quote =
        'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
      expect(res.matchType).toBe('NORMALISED');
    });

    it('matches clauses across figure caption on same page without page break', () => {
      const pageText =
        '[Page 1]\nThe preliminary treatment phase began in January,\n' +
        'Figure 1: Schematic layout of the clinical protocol.\n' +
        'and continued until all primary endpoints were achieved.';
      const quote =
        'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
      expect(res.matchType).toBe('NORMALISED');
    });

    it('matches clauses across running header on same page', () => {
      const pageText =
        '[Page 1]\nThe preliminary treatment phase began in January,\n' +
        'ANNUAL REVIEW OF BIOMEDICAL INFORMATICS\n' +
        'and continued until all primary endpoints were achieved.';
      const quote =
        'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
      expect(res.matchType).toBe('NORMALISED');
    });

    it('rejects gap-tolerant match when clauses are scattered without interruption break', () => {
      const pageText =
        '[Page 1]\nThe preliminary treatment phase began in January, ' +
        'meanwhile researchers were evaluating unrelated parameters in adjacent laboratories ' +
        'and continued until all primary endpoints were achieved.';
      const quote =
        'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(false);
      expect(res.matchType).toBe('UNVERIFIED');
    });

    it('returns null when all clauses combined are shorter than 20 chars', () => {
      const res = matchGapTolerantQuote('Short, tiny', 'Short, tiny', [{ pageNumber: 1, text: 'Short, tiny' }]);
      expect(res).toBeNull();
    });

    it('merges trailing short clause into last clause when merged clauses exist', () => {
      const res = matchGapTolerantQuote(
        'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved, done',
        '[Page 1]\nThe preliminary treatment phase began in January,\nFigure 1: Diagram\nand continued until all primary endpoints were achieved, done',
        [{ pageNumber: 1, text: 'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved, done' }]
      );
      expect(res).not.toBeNull();
      expect(res?.quoteVerified).toBe(true);
    });

    it('returns null if fullText has no compact characters or second clause is missing', () => {
      const q = 'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved.';
      expect(matchGapTolerantQuote(q, '   ', [])).toBeNull();
      expect(matchGapTolerantQuote(q, 'The preliminary treatment phase began in January, but completely divergent text here.', [])).toBeNull();
    });

    it('returns null when gap length exceeds 600 characters', () => {
      const longGap = ' '.repeat(700);
      const text = `The preliminary treatment phase began in January, [Page 2] ${longGap} and continued until all primary endpoints were achieved.`;
      const quote = 'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved.';
      expect(matchGapTolerantQuote(quote, text, [])).toBeNull();
    });

    it('handles pages array without match returning page: null', () => {
      const quote = 'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved.';
      const text = 'The preliminary treatment phase began in January, [Page 1] and continued until all primary endpoints were achieved.';
      const res = matchGapTolerantQuote(quote, text, [{ pageNumber: 2, text: 'Unrelated page text' }]);
      expect(res).not.toBeNull();
      expect(res?.page).toBeNull();
    });
  });

  describe('Table cells matching (spec 2b item 4)', () => {
    it('identifies table cells match and keeps quoteVerified = false', () => {
      const pageText =
        '[Page 3]\n' +
        'Table 2: Hardware specifications and resource allocations\n' +
        'Component  Clock  Memory  Bandwidth\n' +
        'NodeA      3.2GHz 16GB    25GB/s\n\n' +
        'The primary cluster configuration consisted of standard dual-socket server nodes.';
      const quote = 'NodeA Clock 3.2GHz Memory 16GB';
      const res = matchQuoteInFullText({
        quote,
        sourceText: pageText,
        location: 'Table 2',
      });
      expect(res.matchType).toBe('TABLE_CELLS');
      expect(res.quoteVerified).toBe(false);
      expect(res.page).toBe(3);
    });

    it('does not match table cells when a number token is missing', () => {
      const pageText =
        '[Page 3]\n' +
        'Table 2: Hardware specifications\n' +
        'NodeA 3.2GHz 16GB\n\n' +
        'Next section begins here.';
      const quote = 'NodeA Clock 4.8GHz Memory 16GB'; // 4.8GHz not present
      const res = matchQuoteInFullText({
        quote,
        sourceText: pageText,
        location: 'Table 2',
      });
      expect(res.matchType).toBe('CHECK_IN_PDF_VISUAL');
      expect(res.quoteVerified).toBe(false);
    });

    it('returns null when quote has no word tokens', () => {
      const pageText = '[Page 3]\nTable 1: Test\nValue 100';
      const quote = '--- ... ---';
      const res = matchQuoteInFullText({
        quote,
        sourceText: pageText,
        location: 'Table 1',
      });
      expect(res.quoteVerified).toBe(false);
    });
    it('returns null directly when matchTableCellsQuote is called with empty quote tokens', () => {
      const res = matchTableCellsQuote({
        quote: '    ',
        pages: [{ pageNumber: 1, text: 'Table 1: Some data 123' }],
      });
      expect(res).toBeNull();
    });
  });

  describe('Gap-tolerant matcher boundaries', () => {
    it('matches across page break alone without figure caption', () => {
      const pageText = '[Page 1]\nThe preliminary treatment phase began in January,\nclinical trial report page 42 footer reference\n[Page 2]\nand continued until all primary endpoints were achieved.';
      const quote = 'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
      expect(res.matchType).toBe('NORMALISED');
    });

    it('rejects gap when length exceeds 600 characters', () => {
      const pageText = '[Page 1]\nThe preliminary treatment phase began in January,\nFig 1: ' + 'intervening description text '.repeat(30) + '\nand continued until all primary endpoints were achieved.';
      const quote = 'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(false);
    });

    it('accepts uppercase running header as valid gap interruption', () => {
      const pageText = '[Page 1]\nThe preliminary treatment phase began in January,\nJOURNAL OF EXPERIMENTAL METHODOLOGY VOL 42\nand continued until all primary endpoints were achieved.';
      const quote = 'The preliminary treatment phase began in January, and continued until all primary endpoints were achieved.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
      expect(res.matchType).toBe('NORMALISED');
    });
  });

  describe('LaTeX normalization fallback in verifier', () => {
    it('normalizes LaTeX commands in quote to match source', () => {
      const pageText = '[Page 1]\nExperimental measurement yielded score parameter values across cohorts.';
      const quote = 'Experimental measurement yielded $\\alpha \\times \\beta \\mathrm{score}$ parameter values across cohorts.';
      const res = matchQuoteInFullText({ quote, sourceText: pageText });
      expect(res.quoteVerified).toBe(true);
      expect(res.matchType).toBe('NORMALISED');
    });
  });
});
