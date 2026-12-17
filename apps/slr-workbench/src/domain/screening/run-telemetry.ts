import {
  computeCallStats,
  computePercentile,
  type RunTelemetryCallInput,
} from './run-telemetry-stats';

export { computePercentile, type RunTelemetryCallInput };

export interface RunOutcomeCountsInput {
  readonly totalResults: number;
  readonly includeCount: number;
  readonly excludeCount: number;
  readonly needsHumanCount: number;
  readonly codeCounts: Readonly<Record<string, number>>;
  readonly anyCodeCounts?: Readonly<Record<string, number>>;
  readonly multiCriterionCount: number;
  readonly verifiedQuotesCount: number;
  readonly unverifiedQuotesCount: number;
  readonly unverifiedQuoteRecordsCount?: number;
  readonly validCount?: number;
  readonly invalidCount?: number;
  readonly cutoffCount?: number;
  readonly notAssessedCount?: number;
}

export interface RunTelemetryRunInput {
  readonly totalJobs: number;
  readonly completedJobs: number;
  readonly failedJobs: number;
  readonly spentUsd: number;
  readonly budgetCapUsd: number;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly createdAt: string;
}

export interface RunExclusionCodeBreakdownItem {
  readonly code: string;
  readonly count: number;
  readonly percent: number;
  readonly primaryCount: number;
  readonly primaryPercent: number;
  readonly anyCount: number;
  readonly anyPercent: number;
}

export interface RunFeedItem {
  readonly recordId: string;
  readonly llmCallId?: string | null;
  readonly title: string;
  readonly year: number | null;
  readonly abstract?: string | null;
  readonly decision: 'INCLUDE' | 'EXCLUDE' | null;
  readonly outcomeStatus?: 'ASSESSED' | 'NOT_ASSESSED';
  readonly errorCode?: string | null;
  readonly codingStatus?: 'VALID' | 'INVALID' | 'CUTOFF' | 'NOT_ASSESSED' | null;
  readonly segments?: number;
  readonly primaryCode: string | null;
  readonly allCodes: readonly string[];
  readonly needsHuman: boolean;
  readonly needsHumanReasons: readonly string[];
  readonly verifiedQuotesCount: number;
  readonly totalQuotesCount: number;
  readonly firstQuote: string | null;
  readonly unverifiedQuote?: string | null;
  readonly durationMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly thinkingTokens: number;
  readonly costUsd: number;
  readonly createdAt: string;
  readonly blindLocked?: boolean;
}

export interface RunTelemetrySummary {
  readonly totalJobs: number;
  readonly completedJobs: number;
  readonly runningJobs: number;
  readonly queuedJobs: number;
  readonly failedJobs: number;
  readonly progressPercent: number;
  readonly elapsedMs: number;
  readonly recordsPerMinute: number;
  readonly estimatedRemainingMs: number | null;
  readonly totalCalls: number;
  readonly completedCalls: number;
  readonly failedCalls: number;
  readonly retryCalls: number;
  readonly repairCalls: number;
  readonly repairCallRate: number;
  readonly missingUsageCalls: number;
  readonly meanDurationMs: number;
  readonly medianDurationMs: number;
  readonly p90DurationMs: number;
  readonly minDurationMs: number;
  readonly maxDurationMs: number;
  readonly spentUsd: number;
  readonly budgetCapUsd: number;
  readonly meanCostPerRecordUsd: number;
  readonly projectedTotalCostUsd: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly totalThinkingTokens: number;
  readonly totalCachedTokens: number;
  readonly meanInputTokens: number;
  readonly meanOutputTokens: number;
  readonly meanThinkingTokens: number;
  readonly totalResults: number;
  readonly includeCount: number;
  readonly excludeCount: number;
  readonly needsHumanCount: number;
  readonly includeRate: number;
  readonly excludeRate: number;
  readonly needsHumanRate: number;
  readonly codeBreakdown: readonly RunExclusionCodeBreakdownItem[];
  readonly multiCriterionCount: number;
  readonly verifiedQuotesCount: number;
  readonly unverifiedQuotesCount: number;
  readonly unverifiedQuoteRecordsCount: number;
  readonly quoteVerifiedRate: number;
  readonly validCount?: number;
  readonly invalidCount?: number;
  readonly cutoffCount?: number;
  readonly notAssessedCount?: number;
}

export function computeRunTelemetry(params: {
  readonly run: RunTelemetryRunInput;
  readonly calls: readonly RunTelemetryCallInput[];
  readonly outcomes: RunOutcomeCountsInput;
  readonly runningJobsCount: number;
  readonly queuedJobsCount: number;
  readonly nowMs: number;
}): RunTelemetrySummary {
  const { run, calls, outcomes, runningJobsCount, queuedJobsCount, nowMs } = params;
  const startIso = run.startedAt ?? run.createdAt;
  const startMs = Date.parse(startIso);
  const endMs = run.finishedAt ? Date.parse(run.finishedAt) : nowMs;
  const elapsedMs = Math.max(0, endMs - startMs);

  const progressPercent =
    run.totalJobs > 0 ? Number(((run.completedJobs / run.totalJobs) * 100).toFixed(2)) : 0;
  const recordsPerMinute =
    run.completedJobs > 0 && elapsedMs > 0
      ? Number(((run.completedJobs / elapsedMs) * 60_000).toFixed(2))
      : 0;

  const remainingJobs = queuedJobsCount + runningJobsCount;
  const estimatedRemainingMs =
    remainingJobs === 0
      ? 0
      : recordsPerMinute > 0
        ? Math.round((remainingJobs / recordsPerMinute) * 60_000)
        : null;

  const callStats = computeCallStats(calls, run.completedJobs + run.failedJobs);
  const meanCostPerRecordUsd =
    run.completedJobs > 0 ? run.spentUsd / run.completedJobs : 0;
  const projectedTotalCostUsd =
    run.completedJobs > 0 ? meanCostPerRecordUsd * run.totalJobs : 0;

  const totalResults = outcomes.totalResults;
  const rate = (n: number, d: number) => (d > 0 ? Number(((n / d) * 100).toFixed(1)) : 0);
  const totalQuotes = outcomes.verifiedQuotesCount + outcomes.unverifiedQuotesCount;
  const denom = outcomes.excludeCount > 0 ? outcomes.excludeCount : totalResults;

  const allCodesSet = new Set<string>([
    ...Object.keys(outcomes.codeCounts),
    ...(outcomes.anyCodeCounts ? Object.keys(outcomes.anyCodeCounts) : []),
  ]);

  const codeBreakdown: RunExclusionCodeBreakdownItem[] = Array.from(allCodesSet)
    .map((code) => {
      const primaryCount = typeof outcomes.codeCounts[code] === 'number' ? outcomes.codeCounts[code]! : 0; // invariant-ok: unreferenced code in union has zero primary count
      const anyCount = typeof outcomes.anyCodeCounts?.[code] === 'number' ? outcomes.anyCodeCounts[code]! : primaryCount; // invariant-ok: unreferenced code defaults to primary count
      return {
        code,
        count: primaryCount,
        percent: rate(primaryCount, denom),
        primaryCount,
        primaryPercent: rate(primaryCount, denom),
        anyCount,
        anyPercent: rate(anyCount, denom),
      };
    })
    .filter((item) => item.primaryCount > 0 || item.anyCount > 0)
    .sort((a, b) => {
      if (b.primaryCount !== a.primaryCount) return b.primaryCount - a.primaryCount;
      if (b.anyCount !== a.anyCount) return b.anyCount - a.anyCount;
      return a.code.localeCompare(b.code);
    });

  const rawQuoteRate = totalQuotes > 0 ? Number(((outcomes.verifiedQuotesCount / totalQuotes) * 100).toFixed(2)) : 0;
  const quoteVerifiedRate =
    totalQuotes === 0
      ? 0
      : outcomes.unverifiedQuotesCount === 0
        ? 100
        : Math.min(99.99, rawQuoteRate >= 100 ? 99.99 : rawQuoteRate);

  return {
    totalJobs: run.totalJobs,
    completedJobs: run.completedJobs,
    runningJobs: runningJobsCount,
    queuedJobs: queuedJobsCount,
    failedJobs: run.failedJobs,
    progressPercent,
    elapsedMs,
    recordsPerMinute,
    estimatedRemainingMs,
    ...callStats,
    spentUsd: run.spentUsd,
    budgetCapUsd: run.budgetCapUsd,
    meanCostPerRecordUsd,
    projectedTotalCostUsd,
    totalResults, includeCount: outcomes.includeCount, excludeCount: outcomes.excludeCount,
    needsHumanCount: outcomes.needsHumanCount,
    includeRate: rate(outcomes.includeCount, totalResults),
    excludeRate: rate(outcomes.excludeCount, totalResults),
    needsHumanRate: rate(outcomes.needsHumanCount, totalResults),
    codeBreakdown, multiCriterionCount: outcomes.multiCriterionCount,
    verifiedQuotesCount: outcomes.verifiedQuotesCount, unverifiedQuotesCount: outcomes.unverifiedQuotesCount,
    unverifiedQuoteRecordsCount: outcomes.unverifiedQuoteRecordsCount ?? outcomes.unverifiedQuotesCount,
    quoteVerifiedRate, validCount: outcomes.validCount, invalidCount: outcomes.invalidCount,
    cutoffCount: outcomes.cutoffCount, notAssessedCount: outcomes.notAssessedCount,
  };
}
