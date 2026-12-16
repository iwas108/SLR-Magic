import { describe, expect, it } from 'vitest';
import {
  MIN_CALLS_FOR_REPAIR_GUARD,
  REPAIR_RATE_PAUSE_THRESHOLD,
  evaluateRepairRateGuard,
  resolveRepairOverheadMultiplier,
} from '../screening/repair-guard';
import {
  VALIDATOR_REPAIR_MARKER,
  buildStageRepairPrompt,
  isSchemaRepairRequestJson,
} from '../screening/prompt-renderer';
import { estimateStageRunCost } from '../screening/prompt-and-cost';

describe('Repair guard and repair-overhead cost estimation', () => {
  it('evaluates repair-rate pause guard across boundary conditions', () => {
    expect(REPAIR_RATE_PAUSE_THRESHOLD).toBe(0.05);
    expect(MIN_CALLS_FOR_REPAIR_GUARD).toBe(10);

    const zero = evaluateRepairRateGuard({ totalCalls: 0, repairCalls: 0 });
    expect(zero.shouldPause).toBe(false);
    expect(zero.repairRate).toBe(0);
    expect(zero.reason).toBeNull();

    const underMin = evaluateRepairRateGuard({ totalCalls: 9, repairCalls: 3 });
    expect(underMin.shouldPause).toBe(false);
    expect(underMin.repairPercent).toBe(33.3);
    expect(underMin.reason).toBeNull();

    const exactFivePercent = evaluateRepairRateGuard({ totalCalls: 20, repairCalls: 1 });
    expect(exactFivePercent.shouldPause).toBe(false);
    expect(exactFivePercent.repairPercent).toBe(5);
    expect(exactFivePercent.reason).toBeNull();

    const overFivePercent = evaluateRepairRateGuard({ totalCalls: 10, repairCalls: 1 });
    expect(overFivePercent.shouldPause).toBe(true);
    expect(overFivePercent.repairPercent).toBe(10);
    expect(overFivePercent.reason).toContain('1 of 10 calls (10.0%)');
    expect(overFivePercent.reason).toContain('> 5% threshold');

    const clamped = evaluateRepairRateGuard({
      totalCalls: 10,
      repairCalls: 25,
      minCalls: 5,
      threshold: 0.2,
    });
    expect(clamped.repairCalls).toBe(10);
    expect(clamped.shouldPause).toBe(true);
  });

  it('resolves repair overhead multiplier for live vs batch tiers', () => {
    expect(resolveRepairOverheadMultiplier({ repairCallRate: undefined, serviceTier: 'flex' })).toEqual({
      multiplier: 1,
      effectiveRepairRate: 0,
    });
    expect(resolveRepairOverheadMultiplier({ repairCallRate: 0, serviceTier: 'standard' })).toEqual({
      multiplier: 1,
      effectiveRepairRate: 0,
    });
    expect(resolveRepairOverheadMultiplier({ repairCallRate: 0.15, serviceTier: 'batch' })).toEqual({
      multiplier: 1,
      effectiveRepairRate: 0,
    });
    expect(resolveRepairOverheadMultiplier({ repairCallRate: 0.25, serviceTier: 'flex' })).toEqual({
      multiplier: 1.25,
      effectiveRepairRate: 0.25,
    });
    expect(resolveRepairOverheadMultiplier({ repairCallRate: 1.5, serviceTier: null })).toEqual({
      multiplier: 2,
      effectiveRepairRate: 1,
    });
  });

  it('detects schema repair request JSON via VALIDATOR_REPAIR_MARKER', () => {
    expect(isSchemaRepairRequestJson(null)).toBe(false);
    expect(isSchemaRepairRequestJson(undefined)).toBe(false);
    expect(isSchemaRepairRequestJson('{}')).toBe(false);
    const prompt = buildStageRepairPrompt('STAGE_2', 'Base', 'Invalid JSON');
    expect(prompt).toContain(VALIDATOR_REPAIR_MARKER);
    expect(isSchemaRepairRequestJson(JSON.stringify({ text: prompt }))).toBe(true);
  });

  it('scales Stage 1-4 cost estimates by repairCallRate on live tiers and omits on batch', () => {
    const pricing = {
      modelId: 'test-model',
      inputUsdPerMtok: 1.0,
      outputUsdPerMtok: 5.0,
      cachedInputUsdPerMtok: 0.1,
      updatedAt: '2026-11-28T00:00:00Z',
    };

    const s2Base = estimateStageRunCost({
      stage: 'STAGE_2',
      recordCount: 100,
      totalPdfPages: 1000,
      systemPrompt: 'Stage 2 prompt',
      pricing,
      serviceTier: 'flex',
      pastUsage: {
        callCount: 25,
        meanInputTokens: 10_000,
        meanOutputTokens: 1_000,
        meanThinkingTokens: 1_000,
        inputTokensPerPage: 500,
        repairCallRate: 0,
      },
    });
    const s2WithRepair = estimateStageRunCost({
      stage: 'STAGE_2',
      recordCount: 100,
      totalPdfPages: 1000,
      systemPrompt: 'Stage 2 prompt',
      pricing,
      serviceTier: 'flex',
      pastUsage: {
        callCount: 25,
        meanInputTokens: 10_000,
        meanOutputTokens: 1_000,
        meanThinkingTokens: 1_000,
        inputTokensPerPage: 500,
        repairCallRate: 0.1,
      },
    });
    const s2Batch = estimateStageRunCost({
      stage: 'STAGE_2',
      recordCount: 100,
      totalPdfPages: 1000,
      systemPrompt: 'Stage 2 prompt',
      pricing,
      serviceTier: 'batch',
      pastUsage: {
        callCount: 25,
        meanInputTokens: 10_000,
        meanOutputTokens: 1_000,
        meanThinkingTokens: 1_000,
        inputTokensPerPage: 500,
        repairCallRate: 0.1,
      },
    });

    expect(s2Base.repairCallRate).toBe(0);
    expect(s2Base.estimatedRepairCalls).toBe(0);
    expect(s2WithRepair.repairCallRate).toBe(0.1);
    expect(s2WithRepair.estimatedRepairCalls).toBe(10);
    expect(s2WithRepair.estimatedInputTokens).toBe(Math.round(s2Base.estimatedInputTokens * 1.1));
    expect(s2WithRepair.estimatedOutputTokens).toBe(Math.round(s2Base.estimatedOutputTokens * 1.1));
    expect(s2WithRepair.estimatedCostUsd).toBeCloseTo(s2Base.estimatedCostUsd * 1.1, 4);
    expect(s2Batch.repairCallRate).toBe(0);
    expect(s2Batch.estimatedCostUsd).toBe(s2Base.estimatedCostUsd);

    const s3FromS2 = estimateStageRunCost({
      stage: 'STAGE_3',
      recordCount: 20,
      totalPdfPages: 200,
      systemPrompt: 'Stage 3 prompt',
      pricing,
      serviceTier: 'standard',
      stage2PastUsage: {
        callCount: 30,
        meanInputTokens: 10_000,
        meanOutputTokens: 1_000,
        meanThinkingTokens: 500,
        inputTokensPerPage: 500,
        repairCallRate: 0.05,
      },
    });
    expect(s3FromS2.repairCallRate).toBe(0.05);
    expect(s3FromS2.estimatedRepairCalls).toBe(1);

    const s4WithRepair = estimateStageRunCost({
      stage: 'STAGE_4',
      recordCount: 10,
      totalPdfPages: 100,
      systemPrompt: 'Stage 4 prompt',
      pricing,
      serviceTier: 'flex',
      pastUsage: {
        callCount: 5,
        meanInputTokens: 10_000,
        meanOutputTokens: 2_000,
        meanThinkingTokens: 1_000,
        inputTokensPerPage: 500,
        repairCallRate: 0.2,
      },
    });
    expect(s4WithRepair.repairCallRate).toBe(0.2);
    expect(s4WithRepair.estimatedRepairCalls).toBe(2);
  });
});
