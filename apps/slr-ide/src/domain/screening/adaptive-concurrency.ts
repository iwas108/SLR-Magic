export interface AdaptiveConcurrencyState {
  readonly effectiveConcurrency: number;
  readonly penaltyUntilMs: number | null;
}

export const FLEX_PENALTY_DURATION_MS = 10 * 60 * 1000; // 10 minutes

export function applyCapacityPenalty(
  currentLimit: number,
  nowMs: number,
  penaltyDurationMs: number = FLEX_PENALTY_DURATION_MS
): AdaptiveConcurrencyState {
  const halved = Math.max(1, Math.floor(currentLimit / 2));
  return {
    effectiveConcurrency: halved,
    penaltyUntilMs: nowMs + penaltyDurationMs,
  };
}

export function applySuccessStepUp(
  state: AdaptiveConcurrencyState,
  baseConcurrency: number,
  nowMs: number
): AdaptiveConcurrencyState {
  if (state.penaltyUntilMs === null || nowMs >= state.penaltyUntilMs) {
    return {
      effectiveConcurrency: baseConcurrency,
      penaltyUntilMs: null,
    };
  }
  if (state.effectiveConcurrency >= baseConcurrency) {
    return state;
  }
  return {
    effectiveConcurrency: Math.min(baseConcurrency, state.effectiveConcurrency + 1),
    penaltyUntilMs: state.penaltyUntilMs,
  };
}

export function computeEffectiveConcurrency(
  state: AdaptiveConcurrencyState | null | undefined,
  baseConcurrency: number,
  nowMs: number
): number {
  if (!state) return baseConcurrency;
  if (state.penaltyUntilMs !== null && nowMs >= state.penaltyUntilMs) {
    return baseConcurrency;
  }
  return Math.max(1, Math.min(baseConcurrency, state.effectiveConcurrency));
}
