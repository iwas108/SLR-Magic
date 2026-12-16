import { describe, expect, it } from 'vitest';
import { computePercentile, computeRunTelemetry } from '../screening/run-telemetry';

describe('computeRunTelemetry', () => {
  it('computes percentiles on empty and populated arrays', () => {
    expect(computePercentile([], 50)).toBe(0);
    expect(computePercentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 50)).toBe(50);
    expect(computePercentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 90)).toBe(90);
  });

  it('computes active run progress, ETA, call latency, token averages, cost projection, and outcome breakdown', () => {
    const startMs = Date.parse('2026-10-25T12:00:00Z');
    const nowMs = startMs + 120_000; // 2 minutes elapsed

    const telemetry = computeRunTelemetry({
      run: {
        totalJobs: 100,
        completedJobs: 10,
        failedJobs: 1,
        spentUsd: 0.05,
        budgetCapUsd: 10.0,
        startedAt: '2026-10-25T12:00:00Z',
        finishedAt: null,
        createdAt: '2026-10-25T11:59:00Z',
      },
      calls: [
        { status: 'completed', durationMs: 30_000, inputTokens: 1000, outputTokens: 100, thinkingTokens: 500, cachedTokens: 200, costUsd: 0.005, warning: null, errorCode: null },
        { status: 'completed', durationMs: 50_000, inputTokens: 2000, outputTokens: 200, thinkingTokens: 700, cachedTokens: undefined, costUsd: 0.005, warning: 'USAGE_MISSING', errorCode: null, isRepairCall: true },
        { status: 'error', durationMs: 0, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, costUsd: 0, warning: null, errorCode: '503' },
        { status: 'completed', durationMs: 40_000, inputTokens: 1500, outputTokens: 150, thinkingTokens: 600, cachedTokens: 100, costUsd: 0.005, warning: null, errorCode: null },
      ],
      outcomes: {
        totalResults: 10,
        includeCount: 3,
        excludeCount: 7,
        needsHumanCount: 2,
        codeCounts: { 'EC-2': 4, 'EC-1': 2, 'EC-3': 2, 'EC-4': 0 },
        multiCriterionCount: 0,
        verifiedQuotesCount: 8,
        unverifiedQuotesCount: 2,
      },
      runningJobsCount: 5,
      queuedJobsCount: 84,
      nowMs,
    });

    expect(telemetry.progressPercent).toBe(10);
    expect(telemetry.elapsedMs).toBe(120_000);
    expect(telemetry.recordsPerMinute).toBe(5);
    // 89 remaining jobs at 5 rec/min = 17.8 min = 1,068,000 ms
    expect(telemetry.estimatedRemainingMs).toBe(1_068_000);

    expect(telemetry.totalCalls).toBe(4);
    expect(telemetry.completedCalls).toBe(3);
    expect(telemetry.failedCalls).toBe(1);
    expect(telemetry.retryCalls).toBe(0); // 4 calls - 11 finished jobs => clamped to 0
    expect(telemetry.repairCalls).toBe(1);
    expect(telemetry.repairCallRate).toBe(25);
    expect(telemetry.missingUsageCalls).toBe(1);

    expect(telemetry.meanDurationMs).toBe(40_000);
    expect(telemetry.medianDurationMs).toBe(40_000);
    expect(telemetry.p90DurationMs).toBe(50_000);
    expect(telemetry.minDurationMs).toBe(30_000);
    expect(telemetry.maxDurationMs).toBe(50_000);

    expect(telemetry.meanCostPerRecordUsd).toBeCloseTo(0.005, 5);
    expect(telemetry.projectedTotalCostUsd).toBeCloseTo(0.5, 5);
    expect(telemetry.totalInputTokens).toBe(4500);
    expect(telemetry.totalOutputTokens).toBe(450);
    expect(telemetry.totalThinkingTokens).toBe(1800);
    expect(telemetry.totalCachedTokens).toBe(300);
    expect(telemetry.meanInputTokens).toBe(1500);
    expect(telemetry.meanOutputTokens).toBe(150);
    expect(telemetry.meanThinkingTokens).toBe(600);

    expect(telemetry.includeRate).toBe(30);
    expect(telemetry.excludeRate).toBe(70);
    expect(telemetry.needsHumanRate).toBe(20);
    expect(telemetry.quoteVerifiedRate).toBe(80);
    expect(telemetry.codeBreakdown.map((c) => c.code)).toEqual(['EC-2', 'EC-1', 'EC-3']);
  });

  it('handles zero completed jobs, finishedAt timestamp, and zero excludeCount fallback', () => {
    const telemetry = computeRunTelemetry({
      run: {
        totalJobs: 0,
        completedJobs: 0,
        failedJobs: 0,
        spentUsd: 0,
        budgetCapUsd: 5.0,
        startedAt: null,
        finishedAt: '2026-10-25T12:05:00Z',
        createdAt: '2026-10-25T12:00:00Z',
      },
      calls: [
        { status: 'error', durationMs: 0, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, costUsd: 0, warning: null, errorCode: '429' },
      ],
      outcomes: {
        totalResults: 0,
        includeCount: 0,
        excludeCount: 0,
        needsHumanCount: 0,
        codeCounts: { 'EC-1': 1 },
        multiCriterionCount: 0,
        verifiedQuotesCount: 0,
        unverifiedQuotesCount: 0,
      },
      runningJobsCount: 0,
      queuedJobsCount: 0,
      nowMs: Date.parse('2026-10-25T12:10:00Z'),
    });

    expect(telemetry.progressPercent).toBe(0);
    expect(telemetry.elapsedMs).toBe(300_000);
    expect(telemetry.recordsPerMinute).toBe(0);
    expect(telemetry.estimatedRemainingMs).toBe(0);
    expect(telemetry.retryCalls).toBe(1);
    expect(telemetry.meanDurationMs).toBe(0);
    expect(telemetry.minDurationMs).toBe(0);
    expect(telemetry.maxDurationMs).toBe(0);
    expect(telemetry.meanInputTokens).toBe(0);
    expect(telemetry.meanOutputTokens).toBe(0);
    expect(telemetry.meanThinkingTokens).toBe(0);
    expect(telemetry.meanCostPerRecordUsd).toBe(0);
    expect(telemetry.projectedTotalCostUsd).toBe(0);
    expect(telemetry.includeRate).toBe(0);
    expect(telemetry.quoteVerifiedRate).toBe(0);
    expect(telemetry.codeBreakdown[0]?.percent).toBe(0);
  });

  it('returns null estimatedRemainingMs when jobs remain but throughput is 0', () => {
    const telemetry = computeRunTelemetry({
      run: {
        totalJobs: 10,
        completedJobs: 0,
        failedJobs: 0,
        spentUsd: 0,
        budgetCapUsd: 5.0,
        startedAt: '2026-10-25T12:00:00Z',
        finishedAt: null,
        createdAt: '2026-10-25T12:00:00Z',
      },
      calls: [],
      outcomes: {
        totalResults: 0,
        includeCount: 0,
        excludeCount: 0,
        needsHumanCount: 0,
        codeCounts: {},
        multiCriterionCount: 0,
        verifiedQuotesCount: 0,
        unverifiedQuotesCount: 0,
      },
      runningJobsCount: 2,
      queuedJobsCount: 8,
      nowMs: Date.parse('2026-10-25T12:01:00Z'),
    });

    expect(telemetry.estimatedRemainingMs).toBeNull();
  });

  it('computes primary and any breakdown for multi-code exclusions', () => {
    const telemetry = computeRunTelemetry({
      run: {
        totalJobs: 10,
        completedJobs: 10,
        failedJobs: 0,
        spentUsd: 0.05,
        budgetCapUsd: 5.0,
        startedAt: '2026-10-25T12:00:00Z',
        finishedAt: '2026-10-25T12:01:00Z',
        createdAt: '2026-10-25T12:00:00Z',
      },
      calls: [],
      outcomes: {
        totalResults: 10,
        includeCount: 2,
        excludeCount: 8,
        needsHumanCount: 1,
        codeCounts: { 'EC-2': 5, 'EC-1': 3, 'EC-4': 2, 'EC-5': 2, 'EC-7': 1, 'EC-6': 1 },
        anyCodeCounts: { 'EC-2': 6, 'EC-1': 3, 'EC-3': 4, 'EC-4': 5, 'EC-5': 3, 'EC-7': 2, 'EC-6': 2 },
        multiCriterionCount: 5,
        verifiedQuotesCount: 10,
        unverifiedQuotesCount: 0,
      },
      runningJobsCount: 0,
      queuedJobsCount: 0,
      nowMs: Date.parse('2026-10-25T12:02:00Z'),
    });

    expect(telemetry.multiCriterionCount).toBe(5);
    const codes = telemetry.codeBreakdown.map((c) => c.code);
    // EC-2 (pri 5), EC-1 (pri 3), EC-4 (pri 2, any 5), EC-5 (pri 2, any 3), EC-6 (pri 1, any 2), EC-7 (pri 1, any 2), EC-3 (pri 0, any 4)
    expect(codes).toEqual(['EC-2', 'EC-1', 'EC-4', 'EC-5', 'EC-6', 'EC-7', 'EC-3']);
    const ec2 = telemetry.codeBreakdown.find((c) => c.code === 'EC-2')!;
    expect(ec2.primaryCount).toBe(5);
    expect(ec2.primaryPercent).toBe(62.5);
    expect(ec2.anyCount).toBe(6);
    expect(ec2.anyPercent).toBe(75);

    const ec3 = telemetry.codeBreakdown.find((c) => c.code === 'EC-3')!;
    expect(ec3.primaryCount).toBe(0);
    expect(ec3.primaryPercent).toBe(0);
    expect(ec3.anyCount).toBe(4);
    expect(ec3.anyPercent).toBe(50);
  });

  it('ensures quote verified rate is never shown as 100% when there is an unverified quote', () => {
    const telemetry7838 = computeRunTelemetry({
      run: {
        totalJobs: 10,
        completedJobs: 10,
        failedJobs: 0,
        spentUsd: 0.1,
        budgetCapUsd: 5.0,
        startedAt: '2026-10-25T12:00:00Z',
        finishedAt: '2026-10-25T12:01:00Z',
        createdAt: '2026-10-25T12:00:00Z',
      },
      calls: [],
      outcomes: {
        totalResults: 7839,
        includeCount: 2000,
        excludeCount: 5839,
        needsHumanCount: 1,
        codeCounts: { 'EC-1': 5839 },
        multiCriterionCount: 0,
        verifiedQuotesCount: 7838,
        unverifiedQuotesCount: 1,
      },
      runningJobsCount: 0,
      queuedJobsCount: 0,
      nowMs: Date.parse('2026-10-25T12:02:00Z'),
    });

    expect(telemetry7838.quoteVerifiedRate).toBe(99.99);
    expect(telemetry7838.quoteVerifiedRate).not.toBe(100);

    const telemetryHuge = computeRunTelemetry({
      run: {
        totalJobs: 10,
        completedJobs: 10,
        failedJobs: 0,
        spentUsd: 0.1,
        budgetCapUsd: 5.0,
        startedAt: '2026-10-25T12:00:00Z',
        finishedAt: '2026-10-25T12:01:00Z',
        createdAt: '2026-10-25T12:00:00Z',
      },
      calls: [],
      outcomes: {
        totalResults: 100000,
        includeCount: 20000,
        excludeCount: 80000,
        needsHumanCount: 1,
        codeCounts: {},
        multiCriterionCount: 0,
        verifiedQuotesCount: 99999,
        unverifiedQuotesCount: 1,
      },
      runningJobsCount: 0,
      queuedJobsCount: 0,
      nowMs: Date.parse('2026-10-25T12:02:00Z'),
    });

    expect(telemetryHuge.quoteVerifiedRate).toBe(99.99);
    expect(telemetryHuge.quoteVerifiedRate).not.toBe(100);

    const telemetryPerfect = computeRunTelemetry({
      run: {
        totalJobs: 10,
        completedJobs: 10,
        failedJobs: 0,
        spentUsd: 0.1,
        budgetCapUsd: 5.0,
        startedAt: '2026-10-25T12:00:00Z',
        finishedAt: '2026-10-25T12:01:00Z',
        createdAt: '2026-10-25T12:00:00Z',
      },
      calls: [],
      outcomes: {
        totalResults: 10,
        includeCount: 5,
        excludeCount: 5,
        needsHumanCount: 0,
        codeCounts: {},
        multiCriterionCount: 0,
        verifiedQuotesCount: 100,
        unverifiedQuotesCount: 0,
      },
      runningJobsCount: 0,
      queuedJobsCount: 0,
      nowMs: Date.parse('2026-10-25T12:02:00Z'),
    });

    expect(telemetryPerfect.quoteVerifiedRate).toBe(100);
  });
});
