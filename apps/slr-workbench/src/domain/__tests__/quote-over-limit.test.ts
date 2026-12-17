import { describe, expect, it } from 'vitest';
import { DEFAULT_QA_THRESHOLDS } from '../protocol/protocol-version';
import { deriveStage2ScreeningResult } from '../screening/stage2-deriver';
import { parseAndValidateStage2Response } from '../screening/stage2-validator';
import { deriveStage3QualityResult } from '../screening/stage3-deriver';
import { extractMaxQuoteWordsFromStage3Schema, parseAndValidateStage3Response } from '../screening/stage3-validator';

describe('Stage 2 & Stage 3 Option B QUOTE_OVER_LIMIT tolerance', () => {
  it('Stage 2 accepts quotes > maxQuoteWords verbatim, records QUOTE_OVER_LIMIT, and leaves needsHuman false', () => {
    const baseValid = {
      criteria: {
        EC1: { reasoning: 'ok', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC4: { reasoning: 'ok', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC5: { reasoning: 'ok', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC6: { reasoning: 'ok', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC7: { reasoning: 'ok', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC8: { reasoning: 'ok', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC9: { reasoning: 'ok', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
      },
      twin_label: 'NO_TWIN',
      hil: false,
    };

    const words40 = Array(40).fill('word').join(' ');
    const words41 = Array(41).fill('word').join(' ');

    const payload40 = {
      ...baseValid,
      criteria: { ...baseValid.criteria, EC4: { reasoning: 'violated', status: 'VIOLATED', quotes: [{ quote: words40, location: 'Page 2' }], needs_human: false } },
    };
    const payload41 = {
      ...baseValid,
      criteria: { ...baseValid.criteria, EC4: { reasoning: 'violated', status: 'VIOLATED', quotes: [{ quote: words41, location: 'Page 2' }], needs_human: false } },
    };

    const res40 = parseAndValidateStage2Response(JSON.stringify(payload40), { maxQuoteWords: 40 });
    expect(res40.ok).toBe(true);
    if (res40.ok) {
      expect(deriveStage2ScreeningResult({ payload: res40.value, fullText: words40, maxQuoteWords: 40 }).quoteLengthWarnings).toBeUndefined();
    }

    const res41 = parseAndValidateStage2Response(JSON.stringify(payload41), {
      schema: { properties: { quote: { description: 'max 40 words' } } },
    });
    expect(res41.ok).toBe(true);
    if (res41.ok) {
      const ec4 = res41.value.criteria.EC4!;
      expect(ec4.quotes[0]?.quote).toBe(words41);
      const derived41 = deriveStage2ScreeningResult({ payload: res41.value, fullText: words41, maxQuoteWords: 40 });
      expect(derived41.decision).toBe('EXCLUDE');
      expect(derived41.needsHuman).toBe(false);
      expect(derived41.needsHumanReasons).toEqual([]);
      expect(derived41.quoteLengthWarnings).toEqual([
        { code: 'QUOTE_OVER_LIMIT', itemKey: 'EC4', quoteIndex: 0, wordCount: 41, maxQuoteWords: 40 },
      ]);
      expect(deriveStage2ScreeningResult({ payload: res41.value, fullText: words41, maxQuoteWords: 0 }).quoteLengthWarnings).toBeUndefined();
      expect(deriveStage2ScreeningResult({
        payload: {
          ...res41.value,
          criteria: { ...res41.value.criteria, EC4: { ...ec4, quotes: [{ quote: '   ', location: 'Page 2' }] } },
        },
        fullText: words41,
        maxQuoteWords: 40,
      }).quoteLengthWarnings).toBeUndefined();
    }
  });

  it('Stage 3 accepts quotes > maxQuoteWords verbatim and records QUOTE_OVER_LIMIT in derived output', () => {
    const schemaWith3Words = { properties: { quote: { pattern: '^\\s*(?:\\S+\\s+){0,2}\\S*$' } } };
    const longQuote = 'one two three four five';
    const longQuotePayload = {
      items: {
        QA1: { score: '1.0', quotes: [{ quote: longQuote, location: 'Page 1' }], reasoning: 'Good' },
        QA2: { score: '0.0', quotes: [], reasoning: 'None' },
        QA3: { score: '0.0', quotes: [], reasoning: 'None' },
        QA4: { score: '0.0', quotes: [], reasoning: 'None' },
        QA5: { score: '0.0', quotes: [], reasoning: 'None' },
        QA6: { score: '0.0', quotes: [], reasoning: 'None' },
        QA7: { score: '0.0', quotes: [], reasoning: 'None' },
        QA8: { score: '0.0', quotes: [], reasoning: 'None' },
      },
    };

    const res = parseAndValidateStage3Response(JSON.stringify(longQuotePayload), { schema: schemaWith3Words });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const qa1 = res.value.items.QA1!;
      expect(qa1.quotes[0]?.quote).toBe(longQuote);
      const derived = deriveStage3QualityResult({
        payload: res.value,
        fullText: longQuote,
        qaThresholds: DEFAULT_QA_THRESHOLDS,
        maxQuoteWords: extractMaxQuoteWordsFromStage3Schema(schemaWith3Words),
      });
      expect(derived.needsHumanReasons).toEqual([]);
      expect(derived.quoteLengthWarnings).toEqual([
        { code: 'QUOTE_OVER_LIMIT', itemKey: 'QA1', quoteIndex: 0, wordCount: 5, maxQuoteWords: 3 },
      ]);
      expect(deriveStage3QualityResult({
        payload: { ...res.value, items: { ...res.value.items, QA1: { ...qa1, quotes: [{ quote: '   ', location: 'Page 1' }] } } },
        fullText: longQuote, qaThresholds: DEFAULT_QA_THRESHOLDS, maxQuoteWords: 0,
      }).quoteLengthWarnings).toBeUndefined();
      expect(deriveStage3QualityResult({
        payload: { ...res.value, items: { ...res.value.items, QA1: { ...qa1, quotes: [{ quote: '   ', location: 'Page 1' }] } } },
        fullText: longQuote, qaThresholds: DEFAULT_QA_THRESHOLDS, maxQuoteWords: 3,
      }).quoteLengthWarnings).toBeUndefined();
    }
  });
});
