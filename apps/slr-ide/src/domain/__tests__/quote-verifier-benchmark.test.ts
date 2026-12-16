import { describe, expect, it } from 'vitest';
import { verifyQuoteAgainstSource } from '../screening/quote-verifier';

describe('Quote verifier performance benchmark (M4.1.10 Item 7)', () => {
  it('measures timing for verifying 50 quotes against a 30-page paper', () => {
    // Generate a 30-page paper with ~500 words per page (~15,000 words total) from a realistic 3,000-word lexicon
    const vocabulary: string[] = [];
    for (let i = 0; i < 3000; i += 1) {
      vocabulary.push(`term${i}`);
    }

    const pages: string[] = [];
    const embeddedQuotes: string[] = [];

    for (let p = 1; p <= 30; p += 1) {
      const pageWords: string[] = [];
      for (let w = 0; w < 500; w += 1) {
        pageWords.push(vocabulary[(p * 500 + w) % vocabulary.length]!);
      }
      // Embed specific distinctive statements in selected pages
      if (p % 2 === 0) {
        const quote = `in experiment ${p} the observed round-trip response was ${p * 3} ms with high reliability`;
        pageWords.splice(200, 0, quote);
        embeddedQuotes.push(quote);
      }
      pages.push(`[Page ${p}] ${pageWords.join(' ')}`);
    }

    const fullText = pages.join('\n\n');

    // Prepare 50 test quotes:
    // 15 exact quotes embedded in pages
    // 15 fuzzy variations of embedded quotes (dropped word, no number change)
    // 10 quotes with changed numbers (should fail)
    // 10 completely fabricated quotes
    const quotesToTest: string[] = [];

    for (let i = 0; i < 15; i += 1) {
      quotesToTest.push(embeddedQuotes[i % embeddedQuotes.length]!);
    }
    for (let i = 0; i < 15; i += 1) {
      // drop "observed"
      const base = embeddedQuotes[i % embeddedQuotes.length]!;
      quotesToTest.push(base.replace('observed ', ''));
    }
    for (let i = 0; i < 10; i += 1) {
      // change number
      const base = embeddedQuotes[i % embeddedQuotes.length]!;
      quotesToTest.push(base.replace(/\d+ ms/, '9999 ms'));
    }
    for (let i = 0; i < 10; i += 1) {
      quotesToTest.push('completely non-existent phrase unrelated to any experiment in the paper text');
    }

    expect(quotesToTest.length).toBe(50);

    const start = performance.now();
    let verifiedCount = 0;

    for (const quote of quotesToTest) {
      const result = verifyQuoteAgainstSource({
        criterionCode: 'EC-1',
        status: 'VIOLATED',
        quote,
        sourceText: fullText,
      });
      if (result.quoteVerified) {
        verifiedCount += 1;
      }
    }

    const durationMs = performance.now() - start;
    console.log(`[BENCHMARK] Verified 50 quotes against 30-page paper (~15,500 words) in ${durationMs.toFixed(2)} ms.`);

    // 15 exact + 15 fuzzy = 30 verified
    expect(verifiedCount).toBe(30);
    // Must be fast (< 5000 ms even under full coverage instrumentation)
    expect(durationMs).toBeLessThan(5000);
  });
});
