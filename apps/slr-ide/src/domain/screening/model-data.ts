import { err, ok, type Result } from '../shared/result';
import { canonicalJsonStringify, sha256Hex } from '../shared/sha256';
import type { ModelPrice, ModelSpec, RunThinkingLevel, ServiceTier } from './types';

export function toApiThinkingLevel(
  level: RunThinkingLevel
): 'minimal' | 'low' | 'medium' | 'high' {
  switch (level) {
    case 'MINIMAL':
      return 'minimal';
    case 'LOW':
      return 'low';
    case 'MEDIUM':
      return 'medium';
    case 'HIGH':
      return 'high';
  }
}

export function fromApiThinkingLevel(raw: string): RunThinkingLevel {
  const norm = raw.trim().toLowerCase();
  switch (norm) {
    case 'minimal':
      return 'MINIMAL';
    case 'low':
      return 'LOW';
    case 'medium':
      return 'MEDIUM';
    case 'high':
      return 'HIGH';
    default:
      return 'LOW';
  }
}

export function findActivePrice(
  prices: readonly ModelPrice[],
  modelId: string,
  tier: ServiceTier,
  dateIso: string
): ModelPrice | null {
  const dateStr = dateIso.slice(0, 10);
  const matching = prices.filter(
    (p) => p.modelId === modelId && p.tier === tier && p.effectiveFrom <= dateStr
  );
  if (matching.length === 0) return null;
  matching.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  return matching[0]!;
}

export function validateModelAndTier(
  spec: ModelSpec | null,
  tier: ServiceTier,
  thinkingLevel: RunThinkingLevel
): Result<void> {
  if (!spec) {
    return err('NOT_FOUND', 'Model specification not found.');
  }

  if (tier === 'flex') {
    if (spec.flexSupported === 'unknown') {
      return err(
        'VALIDATION_ERROR',
        `Model ${spec.modelId} has unknown Flex support. Flex runs are blocked until the researcher verifies Flex support in Settings.`
      );
    }
    if (spec.flexSupported === 'no') {
      return err(
        'VALIDATION_ERROR',
        `Model ${spec.modelId} does not support Flex tier.`
      );
    }
  }

  if (spec.allowedThinkingLevels === null) {
    return err(
      'VALIDATION_ERROR',
      `Model ${spec.modelId} has unknown allowed thinking levels. Runs are blocked until thinking levels are configured in Settings.`
    );
  }

  const apiLevel = toApiThinkingLevel(thinkingLevel);
  if (!spec.allowedThinkingLevels.includes(apiLevel)) {
    return err(
      'VALIDATION_ERROR',
      `Thinking level ${thinkingLevel} (${apiLevel}) is not allowed for model ${spec.modelId}. Allowed levels: ${spec.allowedThinkingLevels.join(', ')}.`
    );
  }

  return ok(undefined);
}

export function computeModelDataSha256(
  spec: ModelSpec,
  activePrice: ModelPrice | null
): string {
  const payload = {
    modelId: spec.modelId,
    allowedThinkingLevels: spec.allowedThinkingLevels,
    defaultThinkingLevel: spec.defaultThinkingLevel,
    flexSupported: spec.flexSupported,
    outputAllowanceTokens: spec.outputAllowanceTokens,
    thinkingAllowanceByLevel: spec.thinkingAllowanceByLevel,
    activePrice: activePrice
      ? {
          tier: activePrice.tier,
          effectiveFrom: activePrice.effectiveFrom,
          inputUsdPerMtok: activePrice.inputUsdPerMtok,
          outputUsdPerMtok: activePrice.outputUsdPerMtok,
          cachedInputUsdPerMtok: activePrice.cachedInputUsdPerMtok,
          tier2ThresholdTokens: activePrice.tier2ThresholdTokens,
          tier2InputUsdPerMtok: activePrice.tier2InputUsdPerMtok,
          tier2OutputUsdPerMtok: activePrice.tier2OutputUsdPerMtok,
          tier2CachedInputUsdPerMtok: activePrice.tier2CachedInputUsdPerMtok,
        }
      : null,
  };
  return sha256Hex(canonicalJsonStringify(payload));
}
