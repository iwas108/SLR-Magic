import { describe, expect, it } from 'vitest';
import {
  extractWordTokens,
  normalizeTextForQuoteMatch,
  splitQuoteIntoEllipsisSegments,
  verifyQuoteAgainstSource,
} from '../screening/quote-verifier';

describe('Quote tokenizer Unicode NFKC and multilingual verification (M4.1.10)', () => {
  it('verifies a German quote with umlauts and ß', () => {
    const paperText =
      '[Page 1] Die Überprüfung der Zuverlässigkeit ergab eine Genauigkeit von 98 % für die Ausführung.';
    const quote = 'Die Überprüfung der Zuverlässigkeit ergab eine Genauigkeit von 98 %';

    const check = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote,
      sourceText: paperText,
    });
    expect(check.quoteVerified).toBe(true);
    expect(check.matchType).toBe('EXACT');
    expect(check.page).toBe(1);
  });

  it('verifies that "15 µs" does not match "15 ms"', () => {
    const paperText = '[Page 2] The round-trip execution latency was measured at 15 ms on the target board.';
    const check = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote: 'latency was measured at 15 µs on the target',
      sourceText: paperText,
    });
    expect(check.quoteVerified).toBe(false);
    expect(check.matchType).toBe('UNVERIFIED');
  });

  it('normalizes Unicode characters and preserves word tokens in extractWordTokens', () => {
    const tokensMicro = extractWordTokens(normalizeTextForQuoteMatch('15 µs'));
    const tokensMilli = extractWordTokens(normalizeTextForQuoteMatch('15 ms'));
    expect(tokensMicro).toEqual(['15', 'μs']);
    expect(tokensMilli).toEqual(['15', 'ms']);
    expect(tokensMicro).not.toEqual(tokensMilli);

    const tokensGerman = extractWordTokens(normalizeTextForQuoteMatch('Änderungen und Grüße'));
    expect(tokensGerman).toEqual(['änderungen', 'und', 'grüße']);
  });

  it('verifies a 30-word quote with 4 inserted words as FUZZY (M4.1.11 Item 1)', () => {
    const quoteWords = [
      'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
      'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen',
      'eighteen', 'nineteen', 'twenty', 'twentyone', 'twentytwo', 'twentythree',
      'twentyfour', 'twentyfive', 'twentysix', 'twentyseven', 'twentyeight', 'twentynine', 'thirty',
    ];
    const quote = quoteWords.join(' ');

    const sourceWords = [...quoteWords];
    sourceWords.splice(5, 0, 'extraone');
    sourceWords.splice(15, 0, 'extratwo');
    sourceWords.splice(22, 0, 'extrathree');
    sourceWords.splice(30, 0, 'extrafour');
    const paperText = `[Page 3] Prefix context text here. ${sourceWords.join(' ')} Suffix context.`;

    const check = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote,
      sourceText: paperText,
    });

    expect(check.quoteVerified).toBe(true);
    expect(check.matchType).toBe('FUZZY');
    expect(check.page).toBe(3);
    expect(check.similarityScore).toBeGreaterThanOrEqual(0.90);
  });

  describe('Smart quote matching: ellipses, outer wrappers, and monotonicity guards', () => {
    const study406Abstract =
      'The emerging dynamic architectures of autonomous digital ecosystems raise new challenges ' +
      'in the process of assuring trust and safety. In particular, the admission of software smart ' +
      'agents into autonomous dynamic ecosystems will become a significant future topic. ' +
      'In this work we propose the concept of predictive simulation, which elevates from the ' +
      'concept of virtual Hardware-in-the-Loop (vHiL) testbed, to support rapid runtime evaluation ' +
      'of software smart agents in autonomous digital ecosystems. Based on this testbed, we introduce ' +
      'a novel strategy for building trust in software components that enter an ecosystem as black ' +
      'boxes without executing their behavior which can be potentially malicious, but by executing ' +
      'corresponding digital twins which are abstract models fed with real-time data. © 2022 IEEE.';

    it('verifies real study 406R283A quote with ellipsis as ELLIPSIS match', () => {
      const quote =
        '"In this work we propose the concept of predictive simulation, which elevates from the concept ' +
        'of virtual Hardware-in-the-Loop (vHiL) testbed... Based on this testbed, we introduce a novel strategy"';

      const check = verifyQuoteAgainstSource({
        criterionCode: 'EC-3',
        status: 'VIOLATED',
        quote,
        sourceText: study406Abstract,
      });

      expect(check.quoteVerified).toBe(true);
      expect(check.matchType).toBe('ELLIPSIS');
      expect(check.similarityScore).toBeGreaterThanOrEqual(0.95);
    });

    it('verifies quotes with bracketed ellipsis [...] and unicode ellipsis …', () => {
      const quoteBracketed =
        'In this work we propose the concept of predictive simulation [...] Based on this testbed, we introduce a novel strategy';
      const checkBracketed = verifyQuoteAgainstSource({
        criterionCode: 'EC-3',
        status: 'VIOLATED',
        quote: quoteBracketed,
        sourceText: study406Abstract,
      });
      expect(checkBracketed.quoteVerified).toBe(true);
      expect(checkBracketed.matchType).toBe('ELLIPSIS');

      const quoteUnicode =
        'In this work we propose the concept of predictive simulation… Based on this testbed, we introduce a novel strategy';
      const checkUnicode = verifyQuoteAgainstSource({
        criterionCode: 'EC-3',
        status: 'VIOLATED',
        quote: quoteUnicode,
        sourceText: study406Abstract,
      });
      expect(checkUnicode.quoteVerified).toBe(true);
      expect(checkUnicode.matchType).toBe('ELLIPSIS');
    });

    it('strips boundary quotes and boundary ellipses for contiguous matching', () => {
      const quoteWithBoundaryEllipsis =
        '“...elevates from the concept of virtual Hardware-in-the-Loop (vHiL) testbed...”';
      const check = verifyQuoteAgainstSource({
        criterionCode: 'EC-3',
        status: 'VIOLATED',
        quote: quoteWithBoundaryEllipsis,
        sourceText: study406Abstract,
      });
      expect(check.quoteVerified).toBe(true);
      expect(check.matchType).toBe('EXACT');
    });

    it('rejects quotes when segments appear out of chronological order (monotonicity guard)', () => {
      const reversedQuote =
        'Based on this testbed, we introduce a novel strategy... In this work we propose the concept of predictive simulation';
      const check = verifyQuoteAgainstSource({
        criterionCode: 'EC-3',
        status: 'VIOLATED',
        quote: reversedQuote,
        sourceText: study406Abstract,
      });
      expect(check.quoteVerified).toBe(false);
      expect(check.matchType).toBe('UNVERIFIED');
    });

    it('rejects quotes when one segment is hallucinated', () => {
      const partiallyInvented =
        'In this work we propose the concept of predictive simulation... but we also built an interplanetary spacecraft';
      const check = verifyQuoteAgainstSource({
        criterionCode: 'EC-3',
        status: 'VIOLATED',
        quote: partiallyInvented,
        sourceText: study406Abstract,
      });
      expect(check.quoteVerified).toBe(false);
      expect(check.matchType).toBe('UNVERIFIED');
    });

    it('rejects quotes when a number in any segment is altered', () => {
      const alteredNumber =
        'In this work we propose the concept of predictive simulation... © 2099 IEEE.';
      const check = verifyQuoteAgainstSource({
        criterionCode: 'EC-3',
        status: 'VIOLATED',
        quote: alteredNumber,
        sourceText: study406Abstract,
      });
      expect(check.quoteVerified).toBe(false);
      expect(check.matchType).toBe('UNVERIFIED');
    });

    it('verifies multi-segment quotes with fuzzy segment and matching numbers', () => {
      const sourceWithYearAndCitation =
        'In this work we propose [12] the concept of predictive simulation for the testbed. ' +
        'Based on this testbed, we introduce [34] a novel strategy in 2022.';
      const fuzzyQuote =
        'In this work we propose the concept of predictive simulation... introduce a novel strategy in 2022';
      const check = verifyQuoteAgainstSource({
        criterionCode: 'EC-3',
        status: 'VIOLATED',
        quote: fuzzyQuote,
        sourceText: sourceWithYearAndCitation,
      });
      expect(check.quoteVerified).toBe(true);
      expect(check.matchType).toBe('ELLIPSIS');
    });

    it('rejects quotes when an internal segment contains no word tokens', () => {
      expect(splitQuoteIntoEllipsisSegments('" ... [...] "')).toEqual([]);
      const emptySegmentQuote = 'predictive simulation... ??? ... novel strategy';
      const check = verifyQuoteAgainstSource({
        criterionCode: 'EC-3',
        status: 'VIOLATED',
        quote: emptySegmentQuote,
        sourceText: study406Abstract,
      });
      expect(check.quoteVerified).toBe(false);
      expect(check.matchType).toBe('UNVERIFIED');
    });

    it('rejects multi-segment quotes across distant pages in full texts (proximity guard)', () => {
      const multiPageText =
        '[Page 1] In this work we propose the concept of predictive simulation.\n' +
        '[Page 2] Section 2 continues with background details.\n' +
        '[Page 8] Based on this testbed, we introduce a novel strategy for digital twins.';

      const distantQuote =
        'In this work we propose the concept of predictive simulation... Based on this testbed, we introduce a novel strategy';
      const check = verifyQuoteAgainstSource({
        criterionCode: 'EC-3',
        status: 'VIOLATED',
        quote: distantQuote,
        sourceText: multiPageText,
      });
      expect(check.quoteVerified).toBe(false);
      expect(check.matchType).toBe('UNVERIFIED');
    });
  });
});
