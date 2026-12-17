import { toApiThinkingLevel } from './model-data';
import { resolveRepairOverheadMultiplier } from './repair-guard';
import {
  ASSUMED_PDF_TOKENS_PER_PAGE,
  MIN_PAST_CALLS_FOR_ESTIMATE,
  estimateStage4RunCost,
  resolveAssumedPdfTokensPerPage,
  type EstimateSource,
  type PastUsageSummary,
} from './stage4-cost-helper';
import type { ModelPrice, ModelSpec, PricingEntry, RunThinkingLevel, ScreeningStage, ServiceTier } from './types';

export { ASSUMED_PDF_TOKENS_PER_PAGE, MIN_PAST_CALLS_FOR_ESTIMATE, resolveAssumedPdfTokensPerPage, type EstimateSource, type PastUsageSummary };
export { renderStage1UserPrompt, renderStage2Or3UserPrompt, buildStageRepairPrompt, buildStage1RepairPrompt } from './prompt-renderer';
export { type ValidatedCreateRunParams, validateCreateRunInput } from './run-input-validator';

const DEFAULT_THINKING_ALLOWANCES: Readonly<Record<string, number>> = { minimal: 0, low: 500, medium: 1500, high: 3000 };

export function computeCallCostUsd(params: {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly thinkingTokens: number;
  readonly cachedTokens?: number;
  readonly price?: ModelPrice | PricingEntry | null;
  readonly pricing?: PricingEntry | null;
}): number {
  const activePrice = params.price ?? params.pricing;
  if (!activePrice) return 0;

  const cachedCount = Math.max(0, params.cachedTokens ?? 0); // invariant-ok: cached token count defaults to 0 when unprovided
  const uncachedInput = Math.max(0, params.inputTokens - cachedCount);
  const outputTotal = Math.max(0, params.outputTokens) + Math.max(0, params.thinkingTokens);
  let inputRate = activePrice.inputUsdPerMtok;
  let outputRate = activePrice.outputUsdPerMtok;
  let explicitCachedRate: number | null = activePrice.cachedInputUsdPerMtok ?? null; // invariant-ok: normalize optional cachedInputUsdPerMtok to null

  if ('tier2ThresholdTokens' in activePrice && activePrice.tier2ThresholdTokens && params.inputTokens > activePrice.tier2ThresholdTokens) {
    if (activePrice.tier2InputUsdPerMtok !== null) inputRate = activePrice.tier2InputUsdPerMtok;
    if (activePrice.tier2OutputUsdPerMtok !== null) outputRate = activePrice.tier2OutputUsdPerMtok;
    if (activePrice.tier2CachedInputUsdPerMtok !== null) explicitCachedRate = activePrice.tier2CachedInputUsdPerMtok;
  }
  const cachedRate = explicitCachedRate !== null ? explicitCachedRate : inputRate;
  const inputCost = (uncachedInput * inputRate) / 1_000_000;
  const cachedCost = (cachedCount * cachedRate) / 1_000_000;
  const outputCost = (outputTotal * outputRate) / 1_000_000;
  return Math.round((inputCost + cachedCost + outputCost) * 1_000_000) / 1_000_000;
}

function estimateFromPastUsage(params: {
  stage: ScreeningStage;
  count: number;
  pastCount: number;
  totalPdfPages?: number;
  pastUsage: PastUsageSummary;
  stage2PastUsage?: PastUsageSummary | null;
  serviceTier?: ServiceTier;
  price?: ModelPrice | PricingEntry | null;
}) {
  const { stage, count, pastCount, pastUsage } = params;
  const perRecordOutput = Math.round(pastUsage.meanOutputTokens);
  const perRecordThinking = Math.round(pastUsage.meanThinkingTokens);
  const { multiplier, effectiveRepairRate } = resolveRepairOverheadMultiplier({
    repairCallRate: pastUsage.repairCallRate, serviceTier: params.serviceTier,
  });
  const assumedPdfTokensPerPage = resolveAssumedPdfTokensPerPage({
    stage, pastUsage, stage2PastUsage: params.stage2PastUsage,
  });
  const baseInputTokens = stage === 'STAGE_2' || stage === 'STAGE_3'
    ? (params.totalPdfPages && params.totalPdfPages > 0 ? params.totalPdfPages : count * 12) * assumedPdfTokensPerPage
    : count * Math.round(pastUsage.meanInputTokens);

  const estimatedInputTokens = Math.round(baseInputTokens * multiplier);
  const scaledOutputTokens = Math.round(count * perRecordOutput * multiplier);
  const scaledThinkingTokens = Math.round(count * perRecordThinking * multiplier);
  const estimatedCostUsd = computeCallCostUsd({
    inputTokens: estimatedInputTokens, outputTokens: scaledOutputTokens, thinkingTokens: scaledThinkingTokens, price: params.price,
  });
  const estimateSourceLabel = stage === 'STAGE_1'
    ? `from ${pastCount} past calls`
    : stage === 'STAGE_3'
      ? `from Stage 3 usage (${pastCount} calls)`
      : `from pilot measured usage (${pastCount} calls)`;

  return {
    estimatedInputTokens, estimatedOutputTokens: scaledOutputTokens + scaledThinkingTokens,
    estimatedCostUsd, worstCaseCostUsd: estimatedCostUsd, assumedPdfTokensPerPage,
    outputAllowanceTokens: perRecordOutput, thinkingAllowanceTokens: perRecordThinking,
    estimateSource: 'PAST_USAGE' as const, estimateSourceLabel, pastCallCount: pastCount,
    repairCallRate: effectiveRepairRate, estimatedRepairCalls: Math.round(count * effectiveRepairRate),
  };
}

function estimateStage3FromStage2Usage(params: {
  count: number;
  totalPdfPages?: number;
  stage2PastUsage: PastUsageSummary;
  outputAllowance: number;
  thinkingAllowance: number;
  serviceTier?: ServiceTier;
  price?: ModelPrice | PricingEntry | null;
}) {
  const s2PerPage = params.stage2PastUsage.inputTokensPerPage!;
  const totalPages = params.totalPdfPages && params.totalPdfPages > 0 ? params.totalPdfPages : params.count * 12;
  const { multiplier, effectiveRepairRate } = resolveRepairOverheadMultiplier({
    repairCallRate: params.stage2PastUsage.repairCallRate, serviceTier: params.serviceTier,
  });
  const estimatedInputTokens = Math.round(totalPages * s2PerPage * multiplier);
  const perRecordOutput = params.stage2PastUsage.meanOutputTokens > 0 ? Math.round(params.stage2PastUsage.meanOutputTokens) : params.outputAllowance;
  const perRecordThinking = params.stage2PastUsage.meanThinkingTokens > 0 ? Math.round(params.stage2PastUsage.meanThinkingTokens) : params.thinkingAllowance;
  const scaledOutputTokens = Math.round(params.count * perRecordOutput * multiplier);
  const scaledThinkingTokens = Math.round(params.count * perRecordThinking * multiplier);
  const estimatedCostUsd = computeCallCostUsd({
    inputTokens: estimatedInputTokens, outputTokens: scaledOutputTokens, thinkingTokens: scaledThinkingTokens, price: params.price,
  });

  return {
    estimatedInputTokens, estimatedOutputTokens: scaledOutputTokens + scaledThinkingTokens,
    estimatedCostUsd, worstCaseCostUsd: estimatedCostUsd, assumedPdfTokensPerPage: s2PerPage,
    outputAllowanceTokens: perRecordOutput, thinkingAllowanceTokens: perRecordThinking,
    estimateSource: 'PAST_USAGE' as const, estimateSourceLabel: 'estimated from Stage 2 usage',
    pastCallCount: params.stage2PastUsage.callCount, repairCallRate: effectiveRepairRate,
    estimatedRepairCalls: Math.round(params.count * effectiveRepairRate),
  };
}

export function estimateStageRunCost(params: {
  readonly stage: ScreeningStage; readonly recordCount: number; readonly systemPrompt: string;
  readonly totalRenderedPromptChars?: number; readonly totalPdfPages?: number; readonly modelSpec?: ModelSpec | null;
  readonly activePrice?: ModelPrice | null; readonly thinkingLevel?: RunThinkingLevel; readonly pricing?: PricingEntry | null;
  readonly pastUsage?: PastUsageSummary | null; readonly stage2PastUsage?: PastUsageSummary | null;
  readonly maxOutputTokens?: number; readonly stream?: boolean; readonly serviceTier?: ServiceTier;
}): {
  readonly estimatedInputTokens: number; readonly estimatedOutputTokens: number; readonly estimatedCostUsd: number;
  readonly worstCaseCostUsd: number; readonly assumedPdfTokensPerPage: number; readonly outputAllowanceTokens: number;
  readonly thinkingAllowanceTokens: number; readonly estimateSource: EstimateSource; readonly estimateSourceLabel: string;
  readonly pastCallCount: number; readonly repairCallRate: number; readonly estimatedRepairCalls: number;
} {
  const count = Math.max(0, params.recordCount);
  const thinkingLevelKey = params.thinkingLevel ? toApiThinkingLevel(params.thinkingLevel) : 'medium';
  const defaultThinkAllowance = params.modelSpec ? DEFAULT_THINKING_ALLOWANCES[thinkingLevelKey]! : 120;
  const thinkingAllowance = params.modelSpec?.thinkingAllowanceByLevel?.[thinkingLevelKey] ?? defaultThinkAllowance;
  const baseOutputAllowance = params.modelSpec?.outputAllowanceTokens ?? 320;
  const isStage4Streaming = params.stage === 'STAGE_4' && (params.stream ?? true);
  const outputAllowance = isStage4Streaming ? (params.maxOutputTokens ? params.maxOutputTokens * 2 : 65536 * 2) : baseOutputAllowance;

  if (params.stage === 'STAGE_4') {
    return estimateStage4RunCost({
      recordCount: count, totalPdfPages: params.totalPdfPages, thinkingAllowance, maxOutputTokens: params.maxOutputTokens,
      activePrice: params.activePrice, pricing: params.pricing, pastUsage: params.pastUsage,
      stage2PastUsage: params.stage2PastUsage, serviceTier: params.serviceTier, computeCostFn: computeCallCostUsd,
    });
  }

  const price = params.activePrice ?? params.pricing;
  const pastCount = params.pastUsage?.callCount ?? 0; // invariant-ok: past call count defaults to 0 when no usage stats
  if (params.pastUsage && (pastCount >= MIN_PAST_CALLS_FOR_ESTIMATE || (params.stage === 'STAGE_3' && pastCount > 0))) {
    return estimateFromPastUsage({
      stage: params.stage, count, pastCount, totalPdfPages: params.totalPdfPages,
      pastUsage: params.pastUsage, stage2PastUsage: params.stage2PastUsage, serviceTier: params.serviceTier, price,
    });
  }

  if (params.stage === 'STAGE_3' && params.stage2PastUsage && Boolean(params.stage2PastUsage.inputTokensPerPage && params.stage2PastUsage.inputTokensPerPage > 0)) {
    return estimateStage3FromStage2Usage({
      count, totalPdfPages: params.totalPdfPages, stage2PastUsage: params.stage2PastUsage,
      outputAllowance, thinkingAllowance, serviceTier: params.serviceTier, price,
    });
  }

  const sysTokens = Math.ceil(params.systemPrompt.length / 4);
  let estimatedInputTokens: number;
  if (params.stage === 'STAGE_1') {
    estimatedInputTokens = params.totalRenderedPromptChars !== undefined ? Math.ceil(params.totalRenderedPromptChars / 4) : count * (sysTokens + 450);
  } else {
    const totalPages = params.totalPdfPages && params.totalPdfPages > 0 ? params.totalPdfPages : count * 12;
    const promptTokensTotal = params.totalRenderedPromptChars !== undefined ? Math.ceil(params.totalRenderedPromptChars / 4) : count * (sysTokens + 150);
    estimatedInputTokens = count > 0 ? promptTokensTotal + totalPages * ASSUMED_PDF_TOKENS_PER_PAGE : 0;
  }
  const estimatedCostUsd = computeCallCostUsd({
    inputTokens: estimatedInputTokens, outputTokens: count * outputAllowance, thinkingTokens: count * thinkingAllowance, price,
  });

  return {
    estimatedInputTokens, estimatedOutputTokens: count * (outputAllowance + thinkingAllowance),
    estimatedCostUsd, worstCaseCostUsd: estimatedCostUsd, assumedPdfTokensPerPage: ASSUMED_PDF_TOKENS_PER_PAGE,
    outputAllowanceTokens: outputAllowance, thinkingAllowanceTokens: thinkingAllowance, estimateSource: 'TEXT_LENGTH',
    estimateSourceLabel: params.stage === 'STAGE_2' || params.stage === 'STAGE_3' ? 'rough default (~560 tokens/page)' : 'from text length',
    pastCallCount: pastCount, repairCallRate: 0, estimatedRepairCalls: 0,
  };
}

export function estimateStage1RunCost(params: { readonly recordCount: number; readonly systemPrompt: string; readonly pricing: PricingEntry | null }) {
  return estimateStageRunCost({ stage: 'STAGE_1', ...params });
}
