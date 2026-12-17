import { describe, expect, it } from 'vitest';
import { DEFAULT_QA_THRESHOLDS } from '../protocol/protocol-version';
import { computeQaBand, deriveStage3QualityResult } from '../screening/stage3-deriver';
import { extractMaxQuoteWordsFromStage3Schema } from '../screening/stage3-validator';
import { estimateStageRunCost } from '../screening/prompt-and-cost';
import type { Stage3Payload } from '../screening/types';

describe('M5.4 Stage 3 Quality Appraisal Domain Rules', () => {
  describe('QA threshold bands', () => {
    it('computes bands correctly around frozen protocol thresholds (6.0, 5.5, 4.0, 3.5)', () => {
      // High: >= 6.0
      expect(computeQaBand(8.0, DEFAULT_QA_THRESHOLDS)).toBe('HIGH');
      expect(computeQaBand(6.5, DEFAULT_QA_THRESHOLDS)).toBe('HIGH');
      expect(computeQaBand(6.0, DEFAULT_QA_THRESHOLDS)).toBe('HIGH');

      // Moderate: 4.0 to 5.5
      expect(computeQaBand(5.5, DEFAULT_QA_THRESHOLDS)).toBe('MODERATE');
      expect(computeQaBand(5.0, DEFAULT_QA_THRESHOLDS)).toBe('MODERATE');
      expect(computeQaBand(4.0, DEFAULT_QA_THRESHOLDS)).toBe('MODERATE');

      // Low: < 4.0
      expect(computeQaBand(3.5, DEFAULT_QA_THRESHOLDS)).toBe('LOW');
      expect(computeQaBand(2.0, DEFAULT_QA_THRESHOLDS)).toBe('LOW');
      expect(computeQaBand(0.0, DEFAULT_QA_THRESHOLDS)).toBe('LOW');
    });
  });

  describe('Quote length limits and schema extraction', () => {
    it('extracts word limit dynamically from schema pattern or description', () => {
      const validSchema = {
        properties: {
          items: {
            properties: {
              QA1: {
                properties: {
                  quotes: {
                    items: {
                      properties: {
                        quote: {
                          type: 'string',
                          pattern: '^\\s*(?:\\S+\\s+){0,29}\\S*$',
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      };

      const limit = extractMaxQuoteWordsFromStage3Schema(validSchema);
      expect(limit).toBe(30);
    });

    it('extracts word limit from array structure in schema', () => {
      const arraySchema = {
        definitions: [
          null,
          {
            properties: {
              quote: {
                pattern: '^\\s*(?:\\S+\\s+){0,19}\\S*$',
              },
            },
          },
        ],
      };
      expect(extractMaxQuoteWordsFromStage3Schema(arraySchema as unknown as Record<string, unknown>)).toBe(20);
    });

    it('extracts word limit from description fallback if pattern is absent', () => {
      const descSchema = {
        properties: {
          items: {
            properties: {
              quotes: {
                items: {
                  properties: {
                    quote: {
                      type: 'string',
                      description: 'Exact quote under 25 words',
                    },
                  },
                },
              },
            },
          },
        },
      };

      const limit = extractMaxQuoteWordsFromStage3Schema(descSchema);
      expect(limit).toBe(25);
    });

    it('throws when schema is missing or invalid', () => {
      expect(() => extractMaxQuoteWordsFromStage3Schema(undefined)).toThrow(
        /Stage 3 schema is missing or invalid/
      );
      expect(() => extractMaxQuoteWordsFromStage3Schema(null as unknown as Record<string, unknown>)).toThrow(
        /Stage 3 schema is missing or invalid/
      );
    });

    it('throws when schema is missing quote property definition', () => {
      expect(() => extractMaxQuoteWordsFromStage3Schema({})).toThrow(
        /Stage 3 schema is missing "quote" property definition/
      );
      expect(() =>
        extractMaxQuoteWordsFromStage3Schema({
          other: [{ nested: 'value' }],
        })
      ).toThrow(/Stage 3 schema is missing "quote" property definition/);
    });

    it('throws when schema quote property has no valid limit rule', () => {
      const badPattern = {
        properties: {
          quote: {
            pattern: 'invalid-pattern-without-range',
          },
        },
      };
      expect(() => extractMaxQuoteWordsFromStage3Schema(badPattern)).toThrow(
        /missing word limit rule/
      );

      const badDesc = {
        properties: {
          quote: {
            description: 'max -5 words',
          },
        },
      };
      expect(() => extractMaxQuoteWordsFromStage3Schema(badDesc)).toThrow(
        /missing word limit rule/
      );
    });
  });

  describe('Mandatory human verification', () => {
    it('sets needsHuman to true unconditionally on derived Stage 3 results', () => {
      const payload: Stage3Payload = {
        items: {
          QA1: { score: '1.0', quotes: [{ quote: 'Energy model verified', location: 'Page 1' }], reasoning: 'R1' },
          QA2: { score: '1.0', quotes: [{ quote: 'Tool calibrated', location: 'Page 1' }], reasoning: 'R2' },
          QA3: { score: '1.0', quotes: [{ quote: 'Weather data sourced', location: 'Page 1' }], reasoning: 'R3' },
          QA4: { score: '1.0', quotes: [{ quote: 'Empirical data matched', location: 'Page 1' }], reasoning: 'R4' },
          QA5: { score: '1.0', quotes: [{ quote: 'Sensors detailed', location: 'Page 1' }], reasoning: 'R5' },
          QA6: { score: '1.0', quotes: [{ quote: 'Uncertainty bounded', location: 'Page 1' }], reasoning: 'R6' },
          QA7: { score: '1.0', quotes: [{ quote: 'Baseline compared', location: 'Page 1' }], reasoning: 'R7' },
          QA8: { score: '1.0', quotes: [{ quote: 'Open code', location: 'Page 1' }], reasoning: 'R8' },
        },
      };

      const fullText =
        'Energy model verified. Tool calibrated. Weather data sourced. Empirical data matched. Sensors detailed. Uncertainty bounded. Baseline compared. Open code.';

      const derived = deriveStage3QualityResult({
        payload,
        fullText,
        qaThresholds: DEFAULT_QA_THRESHOLDS,
      });

      expect(derived.qaTotal).toBe(8.0);
      expect(derived.qaBand).toBe('HIGH');
      expect(derived.needsHuman).toBe(true);
    });
  });

  describe('Cost preview estimation labels', () => {
    const pricing = {
      modelId: 'test-model',
      inputUsdPerMtok: 0.15,
      outputUsdPerMtok: 0.6,
      cachedInputUsdPerMtok: 0.05,
      updatedAt: new Date().toISOString(),
    };

    it('uses Stage 2 usage labelled "estimated from Stage 2 usage" when Stage 3 has 0 past calls', () => {
      const est = estimateStageRunCost({
        stage: 'STAGE_3',
        recordCount: 10,
        systemPrompt: 'Stage 3 system prompt',
        pricing,
        pastUsage: {
          callCount: 0,
          meanInputTokens: 0,
          meanOutputTokens: 0,
          meanThinkingTokens: 0,
          inputTokensPerPage: 0,
        },
        stage2PastUsage: {
          callCount: 42,
          meanInputTokens: 12000,
          meanOutputTokens: 800,
          meanThinkingTokens: 150,
          inputTokensPerPage: 850,
        },
      });

      expect(est.estimateSource).toBe('PAST_USAGE');
      expect(est.estimateSourceLabel).toBe('estimated from Stage 2 usage');
      expect(est.assumedPdfTokensPerPage).toBe(850);
      expect(est.pastCallCount).toBe(42);
    });

    it('uses fallback allowances when Stage 2 past usage has zero mean output and thinking tokens', () => {
      const est = estimateStageRunCost({
        stage: 'STAGE_3',
        recordCount: 5,
        totalPdfPages: 25,
        systemPrompt: 'Stage 3 system prompt',
        pricing,
        stage2PastUsage: {
          callCount: 10,
          meanInputTokens: 5000,
          meanOutputTokens: 0,
          meanThinkingTokens: 0,
          inputTokensPerPage: 200,
        },
      });

      expect(est.estimateSourceLabel).toBe('estimated from Stage 2 usage');
      expect(est.assumedPdfTokensPerPage).toBe(200);
      expect(est.outputAllowanceTokens).toBe(320);
      expect(est.thinkingAllowanceTokens).toBe(120);
    });

    it('uses Stage 3 measured usage after first Stage 3 calls', () => {
      const est = estimateStageRunCost({
        stage: 'STAGE_3',
        recordCount: 10,
        systemPrompt: 'Stage 3 system prompt',
        pricing,
        pastUsage: {
          callCount: 5,
          meanInputTokens: 15000,
          meanOutputTokens: 1200,
          meanThinkingTokens: 0,
          inputTokensPerPage: 920,
        },
        stage2PastUsage: {
          callCount: 42,
          meanInputTokens: 12000,
          meanOutputTokens: 800,
          meanThinkingTokens: 0,
          inputTokensPerPage: 850,
        },
      });

      expect(est.estimateSource).toBe('PAST_USAGE');
      expect(est.estimateSourceLabel).toBe('from Stage 3 usage (5 calls)');
      expect(est.assumedPdfTokensPerPage).toBe(920);
      expect(est.pastCallCount).toBe(5);
    });
  });
});
