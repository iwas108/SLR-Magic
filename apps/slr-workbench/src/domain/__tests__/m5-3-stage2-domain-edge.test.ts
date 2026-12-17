import { describe, expect, it } from 'vitest';
import { estimateStageRunCost } from '../screening/prompt-and-cost';
import { extractMaxQuoteWordsFromSchema } from '../screening/stage2-validator';
import { computeEffectiveScreeningStatus } from '../screening/effective-status';
import type { StageResult } from '../screening/types';

describe('M5.3.1 Domain edge coverage', () => {
  it('covers STAGE_2 cost estimation with measured and fallback pages/tokens', () => {
    const pricing = {
      modelId: 'mock-model',
      inputUsdPerMtok: 1.0,
      outputUsdPerMtok: 2.0,
      cachedInputUsdPerMtok: 0.1,
      updatedAt: '2026-10-28T00:00:00Z',
    };

    // Case 1: measuredTokensPerPage > 0 and totalPdfPages > 0
    const est1 = estimateStageRunCost({
      stage: 'STAGE_2',
      pricing,
      systemPrompt: 'System instructions',
      recordCount: 5,
      totalPdfPages: 25,
      pastUsage: {
        callCount: 20,
        meanInputTokens: 5000,
        meanOutputTokens: 200,
        meanThinkingTokens: 800,
        inputTokensPerPage: 450,
      },
    });
    expect(est1.estimatedInputTokens).toBe(25 * 450);

    // Case 2: inputTokensPerPage is undefined, totalPdfPages is 0 (fallback to count * 12 and 560)
    const est2 = estimateStageRunCost({
      stage: 'STAGE_2',
      pricing,
      systemPrompt: 'System instructions',
      recordCount: 5,
      totalPdfPages: 0,
      pastUsage: {
        callCount: 20,
        meanInputTokens: 5000,
        meanOutputTokens: 200,
        meanThinkingTokens: 800,
      },
    });
    expect(est2.estimatedInputTokens).toBe(5 * 12 * 560);

    // Case 2b: inputTokensPerPage is null
    const est2b = estimateStageRunCost({
      stage: 'STAGE_2',
      pricing,
      systemPrompt: 'System instructions',
      recordCount: 5,
      totalPdfPages: 10,
      pastUsage: {
        callCount: 20,
        meanInputTokens: 5000,
        meanOutputTokens: 200,
        meanThinkingTokens: 800,
        inputTokensPerPage: null,
      },
    });
    expect(est2b.estimatedInputTokens).toBe(10 * 560);

    // Case 3: STAGE_3 and STAGE_4
    const est3 = estimateStageRunCost({
      stage: 'STAGE_3',
      pricing,
      systemPrompt: 'System instructions',
      recordCount: 2,
      totalPdfPages: 20,
      pastUsage: {
        callCount: 20,
        meanInputTokens: 5000,
        meanOutputTokens: 200,
        meanThinkingTokens: 800,
        inputTokensPerPage: 500,
      },
    });
    expect(est3.estimatedInputTokens).toBe(20 * 500);
  });

  it('covers schema quote property nested in an array', () => {
    const schemaWithArray = {
      type: 'object',
      allOf: [
        {
          type: 'object',
          properties: {
            quote: {
              type: 'string',
              pattern: '^(\\S+\\s+){0,34}\\S+$',
            },
          },
        },
      ],
    };
    const limit = extractMaxQuoteWordsFromSchema(schemaWithArray);
    expect(limit).toBe(35);
  });

  it('covers effective status with null decision', () => {
    const dummyStageResult: StageResult = {
      id: 'sr-null',
      projectId: 'p1',
      runId: 'r1',
      llmCallId: 'c1',
      recordId: 'rec-1',
      stage: 'STAGE_2',
      decision: null,
      primaryCode: null,
      allCodes: [],
      derived: {
        decision: null,
        primaryCode: 'NONE',
        allCodes: [],
        needsHuman: true,
        needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'],
        quoteChecks: [],
      },
      qaTotal: null,
      qaBand: null,
      needsHuman: true,
      needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'],
      quoteChecks: [],
      payload: { absent: true, reason: 'OUTPUT_TOKEN_CUTOFF' },
      createdAt: '2026-10-28T00:00:00Z',
    };

    const status = computeEffectiveScreeningStatus({
      recordId: 'rec-1',
      stageResults: [dummyStageResult],
      humanDecisions: [],
    });
    expect(status.effectiveDecision).toBeNull();
    expect(status.effectivePrimaryCode).toBeNull();
    expect(status.effectiveAllCodes).toEqual([]);
  });
});
