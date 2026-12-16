export interface RunTelemetryCallInput {
  readonly status?: string;
  readonly durationMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly thinkingTokens: number;
  readonly cachedTokens?: number;
  readonly costUsd: number;
  readonly warning?: string | null;
  readonly errorCode?: string | null;
  readonly isRepairCall?: boolean;
}

export function computePercentile(sortedAsc: readonly number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1)
  );
  return sortedAsc[idx]!;
}

export function computeCallStats(calls: readonly RunTelemetryCallInput[], finishedJobCount: number) {
  let completedCalls = 0;
  let failedCalls = 0;
  let missingUsageCalls = 0;
  let repairCalls = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalThinkingTokens = 0;
  let totalCachedTokens = 0;
  const durations: number[] = [];

  for (const c of calls) {
    if (c.status === 'completed') completedCalls += 1;
    else failedCalls += 1;
    if (c.warning === 'USAGE_MISSING') missingUsageCalls += 1;
    if (c.isRepairCall) repairCalls += 1;
    totalInputTokens += c.inputTokens;
    totalOutputTokens += c.outputTokens;
    totalThinkingTokens += c.thinkingTokens;
    totalCachedTokens += typeof c.cachedTokens === 'number' ? c.cachedTokens : 0;
    if (c.durationMs > 0) durations.push(c.durationMs);
  }

  durations.sort((a, b) => a - b);
  const sumDuration = durations.reduce((acc, d) => acc + d, 0);
  const meanDurationMs = durations.length > 0 ? Math.round(sumDuration / durations.length) : 0;
  const denom = completedCalls > 0 ? completedCalls : 0;
  const repairCallRate = calls.length > 0 ? Number(((repairCalls / calls.length) * 100).toFixed(1)) : 0;

  return {
    totalCalls: calls.length,
    completedCalls,
    failedCalls,
    retryCalls: Math.max(0, calls.length - finishedJobCount),
    repairCalls,
    repairCallRate,
    missingUsageCalls,
    meanDurationMs,
    medianDurationMs: computePercentile(durations, 50),
    p90DurationMs: computePercentile(durations, 90),
    minDurationMs: durations.length > 0 ? durations[0]! : 0,
    maxDurationMs: durations.length > 0 ? durations[durations.length - 1]! : 0,
    totalInputTokens,
    totalOutputTokens,
    totalThinkingTokens,
    totalCachedTokens,
    meanInputTokens: denom > 0 ? Math.round(totalInputTokens / denom) : 0,
    meanOutputTokens: denom > 0 ? Math.round(totalOutputTokens / denom) : 0,
    meanThinkingTokens: denom > 0 ? Math.round(totalThinkingTokens / denom) : 0,
  };
}
