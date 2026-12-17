import type { ServiceTier } from './types';

export const REPAIR_RATE_PAUSE_THRESHOLD = 0.05;
export const MIN_CALLS_FOR_REPAIR_GUARD = 10;

export interface RepairRateGuardEvaluation {
  readonly shouldPause: boolean;
  readonly totalCalls: number;
  readonly repairCalls: number;
  readonly repairRate: number;
  readonly repairPercent: number;
  readonly reason: string | null;
}

/** Pause live runs when schema-repair retries exceed 5% after at least 10 calls. */
export function evaluateRepairRateGuard(params: {
  readonly totalCalls: number;
  readonly repairCalls: number;
  readonly minCalls?: number;
  readonly threshold?: number;
}): RepairRateGuardEvaluation {
  const totalCalls = Math.max(0, params.totalCalls);
  const repairCalls = Math.max(0, Math.min(totalCalls, params.repairCalls));
  const repairRate = totalCalls > 0 ? repairCalls / totalCalls : 0;
  const repairPercent = Number((repairRate * 100).toFixed(1));
  const minCalls = params.minCalls ?? MIN_CALLS_FOR_REPAIR_GUARD;
  const threshold = params.threshold ?? REPAIR_RATE_PAUSE_THRESHOLD;
  const shouldPause = totalCalls >= minCalls && repairRate > threshold;

  const reason = shouldPause
    ? `Paused: ${repairCalls} of ${totalCalls} calls (${repairPercent.toFixed(1)}%) required a schema repair retry (> 5% threshold). Inspect failing responses before resuming to avoid extra API spend.`
    : null;

  return {
    shouldPause,
    totalCalls,
    repairCalls,
    repairRate,
    repairPercent,
    reason,
  };
}

/** Scale cost and token estimates by historical schema-repair overhead on live tiers. */
export function resolveRepairOverheadMultiplier(params: {
  readonly repairCallRate?: number | null;
  readonly serviceTier?: ServiceTier | null;
}): {
  readonly multiplier: number;
  readonly effectiveRepairRate: number;
} {
  if (
    params.serviceTier === 'batch' ||
    !params.repairCallRate ||
    params.repairCallRate <= 0
  ) {
    return { multiplier: 1, effectiveRepairRate: 0 };
  }
  const effectiveRepairRate = Math.min(1, Math.max(0, params.repairCallRate));
  return {
    multiplier: 1 + effectiveRepairRate,
    effectiveRepairRate,
  };
}
