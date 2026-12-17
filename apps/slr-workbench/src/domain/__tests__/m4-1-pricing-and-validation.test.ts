import { describe, expect, it } from 'vitest';
import {
  computeModelDataSha256,
  findActivePrice,
  fromApiThinkingLevel,
  toApiThinkingLevel,
  validateModelAndTier,
} from '../screening/model-data';
import {
  isModelAvailabilityStatus,
  isThinkingMode,
} from '../screening/model-types';
import {
  computeCallCostUsd,
  estimateStageRunCost,
  renderStage2Or3UserPrompt,
  validateCreateRunInput,
} from '../screening/prompt-and-cost';
import type { ModelPrice, ModelSpec, ServiceTier } from '../screening/types';

describe('M4.1 Domain - Model Data & Pricing', () => {
  it('converts thinking levels to and from API strings', () => {
    expect(toApiThinkingLevel('MINIMAL')).toBe('minimal');
    expect(toApiThinkingLevel('LOW')).toBe('low');
    expect(toApiThinkingLevel('MEDIUM')).toBe('medium');
    expect(toApiThinkingLevel('HIGH')).toBe('high');
    expect(fromApiThinkingLevel('minimal')).toBe('MINIMAL');
    expect(fromApiThinkingLevel('low')).toBe('LOW');
    expect(fromApiThinkingLevel('medium')).toBe('MEDIUM');
    expect(fromApiThinkingLevel('high')).toBe('HIGH');
    expect(fromApiThinkingLevel('unknown')).toBe('LOW');
  });

  it('finds active prices by effective date and handles missing prices', () => {
    const prices: ModelPrice[] = [
      {
        modelId: 'gemini-3.8-flash', tier: 'standard', effectiveFrom: '2026-01-01',
        inputUsdPerMtok: 0.15, outputUsdPerMtok: 0.60, cachedInputUsdPerMtok: 0.0375,
        tier2ThresholdTokens: null, tier2InputUsdPerMtok: null, tier2OutputUsdPerMtok: null,
        tier2CachedInputUsdPerMtok: null, sourceUrl: 'https://ai.google.dev/pricing', retrievedAt: '2026-10-21',
      },
      {
        modelId: 'gemini-3.8-flash', tier: 'standard', effectiveFrom: '2026-06-01',
        inputUsdPerMtok: 0.10, outputUsdPerMtok: 0.40, cachedInputUsdPerMtok: 0.025,
        tier2ThresholdTokens: null, tier2InputUsdPerMtok: null, tier2OutputUsdPerMtok: null,
        tier2CachedInputUsdPerMtok: null, sourceUrl: 'https://ai.google.dev/pricing', retrievedAt: '2026-10-21',
      },
      {
        modelId: 'gemini-3.8-flash', tier: 'flex', effectiveFrom: '2026-06-01',
        inputUsdPerMtok: 0.05, outputUsdPerMtok: 0.20, cachedInputUsdPerMtok: null,
        tier2ThresholdTokens: null, tier2InputUsdPerMtok: null, tier2OutputUsdPerMtok: null,
        tier2CachedInputUsdPerMtok: null, sourceUrl: 'https://ai.google.dev/pricing', retrievedAt: '2026-10-21',
      },
    ];

    const activeBefore = findActivePrice(prices, 'gemini-3.8-flash', 'standard', '2026-03-15');
    expect(activeBefore?.inputUsdPerMtok).toBe(0.15);

    const activeAfter = findActivePrice(prices, 'gemini-3.8-flash', 'standard', '2026-08-01');
    expect(activeAfter?.inputUsdPerMtok).toBe(0.10);

    const activeFlex = findActivePrice(prices, 'gemini-3.8-flash', 'flex', '2026-08-01');
    expect(activeFlex?.inputUsdPerMtok).toBe(0.05);

    const notFoundDate = findActivePrice(prices, 'gemini-3.8-flash', 'standard', '2025-12-31');
    expect(notFoundDate).toBeNull();

    const notFoundModel = findActivePrice(prices, 'unknown-model', 'standard', '2026-08-01');
    expect(notFoundModel).toBeNull();
  });

  it('validates model specifications and flex/thinking compatibility', () => {
    const validSpec: ModelSpec = {
      modelId: 'gemini-3.8-flash',
      allowedThinkingLevels: ['low', 'medium', 'high'],
      defaultThinkingLevel: 'low',
      flexSupported: 'yes',
      outputAllowanceTokens: 1000,
      thinkingAllowanceByLevel: { low: 500, medium: 1500, high: 3000 },
      sourceUrl: 'https://ai.google.dev/pricing',
      retrievedAt: '2026-10-21',
    };

    expect(validateModelAndTier(validSpec, 'standard', 'LOW').ok).toBe(true);
    expect(validateModelAndTier(validSpec, 'flex', 'HIGH').ok).toBe(true);

    const notFoundRes = validateModelAndTier(null, 'standard', 'LOW');
    expect(notFoundRes.ok).toBe(false);

    const unknownFlexSpec: ModelSpec = { ...validSpec, flexSupported: 'unknown' };
    const unknownRes = validateModelAndTier(unknownFlexSpec, 'flex', 'LOW');
    expect(unknownRes.ok).toBe(false);
    if (!unknownRes.ok) {
      expect(unknownRes.error).toContain('unknown Flex support');
    }

    const noFlexSpec: ModelSpec = { ...validSpec, flexSupported: 'no' };
    const noRes = validateModelAndTier(noFlexSpec, 'flex', 'LOW');
    expect(noRes.ok).toBe(false);
    if (!noRes.ok) {
      expect(noRes.error).toContain('does not support Flex tier');
    }

    const nullThinkingSpec: ModelSpec = { ...validSpec, allowedThinkingLevels: null };
    const nullThinkingRes = validateModelAndTier(nullThinkingSpec, 'standard', 'LOW');
    expect(nullThinkingRes.ok).toBe(false);
    if (!nullThinkingRes.ok) {
      expect(nullThinkingRes.error).toContain('unknown allowed thinking levels');
    }

    const disallowedRes = validateModelAndTier(validSpec, 'standard', 'MINIMAL');
    expect(disallowedRes.ok).toBe(false);
    if (!disallowedRes.ok) {
      expect(disallowedRes.error).toContain('is not allowed for model');
    }
  });

  it('computes model data SHA-256 with and without active price', () => {
    const spec: ModelSpec = {
      modelId: 'gemini-3.8-flash',
      allowedThinkingLevels: ['low', 'medium', 'high'],
      defaultThinkingLevel: 'low',
      flexSupported: 'yes',
      outputAllowanceTokens: 1000,
      thinkingAllowanceByLevel: { low: 500, medium: 1500, high: 3000 },
      sourceUrl: 'https://ai.google.dev/pricing',
      retrievedAt: '2026-10-21',
    };
    const price: ModelPrice = {
      modelId: 'gemini-3.8-flash',
      tier: 'standard',
      effectiveFrom: '2026-06-01',
      inputUsdPerMtok: 0.10,
      outputUsdPerMtok: 0.40,
      cachedInputUsdPerMtok: 0.025,
      tier2ThresholdTokens: null,
      tier2InputUsdPerMtok: null,
      tier2OutputUsdPerMtok: null,
      tier2CachedInputUsdPerMtok: null,
      sourceUrl: 'https://ai.google.dev/pricing',
      retrievedAt: '2026-10-21',
    };

    const hash1 = computeModelDataSha256(spec, price);
    expect(hash1).toHaveLength(64);

    const hashNoPrice = computeModelDataSha256(spec, null);
    expect(hashNoPrice).toHaveLength(64);
    expect(hashNoPrice).not.toBe(hash1);
  });

  it('computes call costs with standard and tier 2 (>200k tokens) pricing', () => {
    const tieredPrice: ModelPrice = {
      modelId: 'gemini-3.8-pro',
      tier: 'standard',
      effectiveFrom: '2026-01-01',
      inputUsdPerMtok: 1.25,
      outputUsdPerMtok: 5.00,
      cachedInputUsdPerMtok: 0.3125,
      tier2ThresholdTokens: 200_000,
      tier2InputUsdPerMtok: 2.50,
      tier2OutputUsdPerMtok: 10.00,
      tier2CachedInputUsdPerMtok: 0.625,
      sourceUrl: 'https://ai.google.dev/pricing',
      retrievedAt: '2026-10-21',
    };

    const costBelow = computeCallCostUsd({
      inputTokens: 100_000,
      outputTokens: 1_000,
      thinkingTokens: 500,
      cachedTokens: 10_000,
      price: tieredPrice,
    });
    expect(costBelow).toBeCloseTo(0.123125, 4);

    const costAbove = computeCallCostUsd({
      inputTokens: 250_000,
      outputTokens: 1_000,
      thinkingTokens: 500,
      cachedTokens: 50_000,
      price: tieredPrice,
    });
    expect(costAbove).toBeCloseTo(0.54625, 4);

    const costNoPrice = computeCallCostUsd({
      inputTokens: 100, outputTokens: 50, thinkingTokens: 0, cachedTokens: 0, price: null,
    });
    expect(costNoPrice).toBe(0);

    const costNullCached = computeCallCostUsd({
      inputTokens: 100, outputTokens: 50, thinkingTokens: 0, cachedTokens: 10,
      price: {
        modelId: 'gemini-3.8-flash', tier: 'standard', effectiveFrom: '2026-01-01',
        inputUsdPerMtok: 0.15, outputUsdPerMtok: 0.60, cachedInputUsdPerMtok: null,
        tier2ThresholdTokens: null, tier2InputUsdPerMtok: null, tier2OutputUsdPerMtok: null,
        tier2CachedInputUsdPerMtok: null, sourceUrl: '', retrievedAt: '',
      },
    });
    expect(costNullCached).toBeGreaterThan(0);
  });

  it('estimates Stage 2 cost with zero records cleanly', () => {
    const res = estimateStageRunCost({
      stage: 'STAGE_2',
      recordCount: 0,
      systemPrompt: 'System',
    });
    expect(res.estimatedInputTokens).toBe(0);
    expect(res.estimatedCostUsd).toBe(0);
  });
});

describe('M4.1 Domain - Run Settings Validation & Cost Guard', () => {
  it('validates service tier and max output tokens constraints', () => {
    const base = {
      projectId: 'proj1',
      protocolStatus: 'FROZEN' as const,
      stage: 'STAGE_1' as const,
      runKind: 'PRODUCTION' as const,
      provider: 'GEMINI' as const,
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW' as const,
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 10,
      targetRecordCount: 1,
    };

    const badTier = validateCreateRunInput({
      ...base,
      serviceTier: 'invalid_tier' as unknown as ServiceTier,
    });
    expect(badTier.ok).toBe(false);
    if (!badTier.ok) {
      expect(badTier.error).toContain("Service tier must be 'standard' or 'flex'");
    }

    const badMaxOutputLow = validateCreateRunInput({
      ...base,
      maxOutputTokens: 100,
    });
    expect(badMaxOutputLow.ok).toBe(false);
    if (!badMaxOutputLow.ok) {
      expect(badMaxOutputLow.error).toContain('Max output tokens must be an integer between 512 and 65,536');
    }

    const badMaxOutputHigh = validateCreateRunInput({
      ...base,
      maxOutputTokens: 100_000,
    });
    expect(badMaxOutputHigh.ok).toBe(false);

    const badTemperature = validateCreateRunInput({
      ...base,
      temperature: 3.5,
    });
    expect(badTemperature.ok).toBe(false);
    if (!badTemperature.ok) {
      expect(badTemperature.error).toContain('Temperature must be a number between 0.0 and 2.0');
    }

    const validWithRunKind = validateCreateRunInput({
      ...base,
      runKind: 'PRODUCTION',
    });
    expect(validWithRunKind.ok).toBe(true);
  });

  it('rejects prompt templates that still contain paper_full_text', () => {
    const invalidTemplate = 'Screen this:\n{{paper_full_text}}';
    expect(() => {
      renderStage2Or3UserPrompt(invalidTemplate, {
        id: '1',
        title: 'Title',
      });
    }).toThrow('{{paper_full_text}}');

    const validTemplate = 'Screen this: Title: {{paper_title}}';
    const rendered = renderStage2Or3UserPrompt(validTemplate, {
      id: '1',
      title: 'Title',
    });
    expect(rendered).toBe('Screen this: Title: Title');
    expect(renderStage2Or3UserPrompt('{{title}}|{{full_text}}', { id: '1', title: 'T' }, 'Body')).toBe('T|Body');
  });

  it('validates thinking mode and model availability status type guards', () => {
    expect(isThinkingMode('levels')).toBe(true);
    expect(isThinkingMode('none')).toBe(true);
    expect(isThinkingMode('invalid')).toBe(false);
    expect(isThinkingMode(null)).toBe(false);

    expect(isModelAvailabilityStatus('READY')).toBe(true);
    expect(isModelAvailabilityStatus('NEEDS_DATA')).toBe(true);
    expect(isModelAvailabilityStatus('UNLISTED')).toBe(true);
    expect(isModelAvailabilityStatus('UNKNOWN')).toBe(false);
    expect(isModelAvailabilityStatus(undefined)).toBe(false);
  });
});
