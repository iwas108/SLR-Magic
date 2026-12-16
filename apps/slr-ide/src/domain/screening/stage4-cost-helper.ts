import { resolveRepairOverheadMultiplier } from './repair-guard';
import type { ModelPrice, PricingEntry, ScreeningStage, ServiceTier } from './types';

export const ASSUMED_PDF_TOKENS_PER_PAGE = 560;
export const MIN_PAST_CALLS_FOR_ESTIMATE = 20;

export type EstimateSource = 'PAST_USAGE' | 'TEXT_LENGTH';

export interface PastUsageSummary {
  readonly callCount: number;
  readonly meanInputTokens: number;
  readonly meanOutputTokens: number;
  readonly meanThinkingTokens: number;
  readonly totalInputTokens?: number;
  readonly totalPages?: number;
  readonly inputTokensPerPage?: number | null;
  readonly repairCallCount?: number;
  readonly repairCallRate?: number;
}

export function resolveAssumedPdfTokensPerPage(params: {
  readonly stage: ScreeningStage;
  readonly pastUsage?: PastUsageSummary | null;
  readonly stage2PastUsage?: PastUsageSummary | null;
}): number {
  if (params.stage === 'STAGE_1') return ASSUMED_PDF_TOKENS_PER_PAGE;
  const pastCount = params.pastUsage?.callCount ?? 0; // invariant-ok: past call count defaults to 0
  const hasCalls = pastCount >= MIN_PAST_CALLS_FOR_ESTIMATE || ((params.stage === 'STAGE_3' || params.stage === 'STAGE_4') && pastCount > 0);
  const pastPerPage = params.pastUsage?.inputTokensPerPage;
  if (params.pastUsage && hasCalls && typeof pastPerPage === 'number' && pastPerPage > 0) {
    return pastPerPage;
  }
  const s2PerPage = params.stage2PastUsage?.inputTokensPerPage;
  if ((params.stage === 'STAGE_3' || params.stage === 'STAGE_4') && typeof s2PerPage === 'number' && s2PerPage > 0) {
    return s2PerPage;
  }
  return ASSUMED_PDF_TOKENS_PER_PAGE;
}

export interface ComputeStage4CostParams {
  readonly recordCount: number;
  readonly maxOutputTokens?: number;
  readonly thinkingAllowance: number;
  readonly pastUsage?: PastUsageSummary | null;
  readonly activePrice?: ModelPrice | PricingEntry | null;
  readonly estimatedInputTokens: number;
  readonly serviceTier?: ServiceTier;
  readonly computeCostFn: (params: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly thinkingTokens: number;
    readonly price?: ModelPrice | PricingEntry | null;
  }) => number;
}

export interface Stage4CostResult {
  readonly expectedOutputTokens: number;
  readonly worstCaseOutputTokens: number;
  readonly expectedCostUsd: number;
  readonly worstCaseCostUsd: number;
  readonly outputAllowanceTokens: number;
  readonly thinkingAllowanceTokens: number;
  readonly hasMeasuredUsage: boolean;
  readonly repairCallRate: number;
  readonly estimatedRepairCalls: number;
}

export function computeStage4CostOutput(params: ComputeStage4CostParams): Stage4CostResult {
  const count = Math.max(0, params.recordCount);
  const worstCasePerRecordOutput = 2 * (params.maxOutputTokens ?? 65536);
  const worstCaseOutputTokens = count * worstCasePerRecordOutput;
  const worstCaseThinkingTokens = count * params.thinkingAllowance;

  const worstCaseCostUsd = params.computeCostFn({
    inputTokens: params.estimatedInputTokens,
    outputTokens: worstCaseOutputTokens,
    thinkingTokens: worstCaseThinkingTokens,
    price: params.activePrice,
  });

  const pastCount = params.pastUsage?.callCount ?? 0; // invariant-ok: zero fallback when no past usage
  const hasMeasuredUsage = Boolean(params.pastUsage && pastCount > 0);

  if (hasMeasuredUsage && params.pastUsage) {
    const { multiplier, effectiveRepairRate } = resolveRepairOverheadMultiplier({
      repairCallRate: params.pastUsage.repairCallRate,
      serviceTier: params.serviceTier,
    });
    const perRecordOutput = Math.round(params.pastUsage.meanOutputTokens);
    const perRecordThinking = Math.round(params.pastUsage.meanThinkingTokens);
    const expectedOutputTokens = Math.round(count * perRecordOutput * multiplier);
    const expectedThinkingTokens = Math.round(count * perRecordThinking * multiplier);

    const expectedCostUsd = params.computeCostFn({
      inputTokens: Math.round(params.estimatedInputTokens * multiplier),
      outputTokens: expectedOutputTokens,
      thinkingTokens: expectedThinkingTokens,
      price: params.activePrice,
    });

    return {
      expectedOutputTokens: expectedOutputTokens + expectedThinkingTokens,
      worstCaseOutputTokens: worstCaseOutputTokens + worstCaseThinkingTokens,
      expectedCostUsd,
      worstCaseCostUsd,
      outputAllowanceTokens: perRecordOutput,
      thinkingAllowanceTokens: perRecordThinking,
      hasMeasuredUsage: true,
      repairCallRate: effectiveRepairRate,
      estimatedRepairCalls: Math.round(count * effectiveRepairRate),
    };
  }

  return {
    expectedOutputTokens: worstCaseOutputTokens + worstCaseThinkingTokens,
    worstCaseOutputTokens: worstCaseOutputTokens + worstCaseThinkingTokens,
    expectedCostUsd: worstCaseCostUsd,
    worstCaseCostUsd,
    outputAllowanceTokens: worstCasePerRecordOutput,
    thinkingAllowanceTokens: params.thinkingAllowance,
    hasMeasuredUsage: false,
    repairCallRate: 0,
    estimatedRepairCalls: 0,
  };
}

export function estimateStage4RunCost(params: {
  readonly recordCount: number;
  readonly totalPdfPages?: number;
  readonly thinkingAllowance: number;
  readonly maxOutputTokens?: number;
  readonly activePrice?: ModelPrice | null;
  readonly pricing?: PricingEntry | null;
  readonly pastUsage?: PastUsageSummary | null;
  readonly stage2PastUsage?: PastUsageSummary | null;
  readonly serviceTier?: ServiceTier;
  readonly computeCostFn: (params: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly thinkingTokens: number;
    readonly price?: ModelPrice | PricingEntry | null;
  }) => number;
}) {
  const count = Math.max(0, params.recordCount);
  const assumedPdfTokensPerPage = resolveAssumedPdfTokensPerPage({
    stage: 'STAGE_4',
    pastUsage: params.pastUsage,
    stage2PastUsage: params.stage2PastUsage,
  });
  const totalPages =
    params.totalPdfPages && params.totalPdfPages > 0 ? params.totalPdfPages : count * 12;
  const baseInputTokens = totalPages * assumedPdfTokensPerPage;

  const s4Result = computeStage4CostOutput({
    recordCount: count,
    maxOutputTokens: params.maxOutputTokens,
    thinkingAllowance: params.thinkingAllowance,
    pastUsage: params.pastUsage,
    activePrice: params.activePrice ?? params.pricing,
    estimatedInputTokens: baseInputTokens,
    serviceTier: params.serviceTier,
    computeCostFn: params.computeCostFn,
  });
  const estimatedInputTokens = s4Result.hasMeasuredUsage
    ? Math.round(baseInputTokens * (1 + s4Result.repairCallRate))
    : baseInputTokens;

  const pastCount = params.pastUsage?.callCount ?? 0; // invariant-ok: zero fallback when no past usage
  const s2Count = params.stage2PastUsage?.callCount ?? 0; // invariant-ok: zero fallback when no past usage
  const estimateSourceLabel = s4Result.hasMeasuredUsage
    ? `from Stage 4 usage (${pastCount} calls)`
    : params.stage2PastUsage
    ? 'from Stage 2 input density and Stage 4 streaming worst case'
    : 'rough default (~560 tokens/page)';

  return {
    estimatedInputTokens,
    estimatedOutputTokens: s4Result.expectedOutputTokens,
    estimatedCostUsd: s4Result.expectedCostUsd,
    worstCaseCostUsd: s4Result.worstCaseCostUsd,
    assumedPdfTokensPerPage,
    outputAllowanceTokens: s4Result.outputAllowanceTokens,
    thinkingAllowanceTokens: s4Result.thinkingAllowanceTokens,
    estimateSource: (s4Result.hasMeasuredUsage || params.stage2PastUsage ? 'PAST_USAGE' : 'TEXT_LENGTH') as EstimateSource,
    estimateSourceLabel,
    pastCallCount: s4Result.hasMeasuredUsage ? pastCount : s2Count,
    repairCallRate: s4Result.repairCallRate,
    estimatedRepairCalls: s4Result.estimatedRepairCalls,
  };
}
