import { describe, expect, it } from 'vitest';
import { estimateStageRunCost } from '../screening/prompt-and-cost';
import type { ModelPrice, ModelSpec } from '../screening/types';

describe('m5-35 Stage 4 cost estimate', () => {
  const mockPrice: ModelPrice = {
    modelId: 'gemini-2.5-flash',
    tier: 'standard',
    effectiveFrom: '2026-01-01T00:00:00Z',
    inputUsdPerMtok: 0.15,
    outputUsdPerMtok: 0.6,
    cachedInputUsdPerMtok: null,
    tier2ThresholdTokens: null,
    tier2InputUsdPerMtok: null,
    tier2OutputUsdPerMtok: null,
    tier2CachedInputUsdPerMtok: null,
    sourceUrl: 'https://ai.google.dev/pricing',
    retrievedAt: '2026-01-01',
  };

  const mockSpec: ModelSpec = {
    modelId: 'gemini-2.5-flash',
    version: 1,
    flexSupported: 'yes',
    defaultThinkingLevel: 'high',
    allowedThinkingLevels: ['minimal', 'low', 'medium', 'high'],
    outputAllowanceTokens: 320,
    streamingOutputTokenLimit: 65536,
    thinkingAllowanceByLevel: {
      minimal: 0,
      low: 500,
      medium: 1500,
      high: 3000,
    },
    sourceUrl: 'https://ai.google.dev/pricing',
    retrievedAt: '2026-01-01',
  };

  it('bases Stage 4 cost on measured Stage 4 usage when available, showing expected and worst-case cost', () => {
    const est = estimateStageRunCost({
      stage: 'STAGE_4',
      recordCount: 10,
      systemPrompt: 'Stage 4 system prompt',
      totalPdfPages: 100,
      modelSpec: mockSpec,
      activePrice: mockPrice,
      thinkingLevel: 'HIGH',
      maxOutputTokens: 16384,
      stream: true,
      pastUsage: {
        callCount: 10,
        meanInputTokens: 5000,
        meanOutputTokens: 8000,
        meanThinkingTokens: 2000,
        inputTokensPerPage: 500,
      },
    });

    // Expected output: 10 * (8000 + 2000) = 100,000 tokens
    expect(est.outputAllowanceTokens).toBe(8000);
    expect(est.thinkingAllowanceTokens).toBe(2000);
    expect(est.estimatedOutputTokens).toBe(100_000);

    // Expected cost vs worst-case cost
    // Worst case output per record is 2 * 16384 = 32768, plus 3000 thinking = 35768 tokens/call
    expect(est.worstCaseCostUsd).toBeGreaterThan(est.estimatedCostUsd);
    expect(est.estimateSourceLabel).toContain('from Stage 4 usage (10 calls)');
  });

  it('bases Stage 4 cost on D33 two-segment worst case when no Stage 4 usage is available (ignoring Stage 2 ~1200 tokens output)', () => {
    const est = estimateStageRunCost({
      stage: 'STAGE_4',
      recordCount: 5,
      systemPrompt: 'Stage 4 prompt',
      totalPdfPages: 50,
      modelSpec: mockSpec,
      activePrice: mockPrice,
      thinkingLevel: 'HIGH',
      maxOutputTokens: 65536,
      stream: true,
      pastUsage: null,
      stage2PastUsage: {
        callCount: 50,
        meanInputTokens: 8000,
        meanOutputTokens: 1200, // Stage 2 small output!
        meanThinkingTokens: 500,
        inputTokensPerPage: 600,
      },
    });

    // D33 worst case is 2 * 65536 = 131,072 output tokens per record, NOT 1200!
    expect(est.outputAllowanceTokens).toBe(131072);
    // Expected output tokens: 5 * (131072 + 3000) = 670,360 tokens
    expect(est.estimatedOutputTokens).toBe(5 * (131072 + 3000));
    // Since no Stage 4 measured usage, expected cost equals worst-case cost
    expect(est.estimatedCostUsd).toBe(est.worstCaseCostUsd);
    expect(est.estimateSourceLabel).toContain('from Stage 2 input density and Stage 4 streaming worst case');
  });
});
