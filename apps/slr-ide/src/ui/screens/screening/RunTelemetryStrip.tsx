'use client';

import React from 'react';
import type { RunTelemetrySummary } from '@/domain/screening/run-telemetry';
import type { ScreeningStage } from '@/domain/screening/types';

export function formatDurationCompact(ms: number | null): string {
  if (ms === null || ms < 0) return 'Calculating…';
  if (ms === 0) return '0s';
  if (ms < 1000) return `${ms.toLocaleString('en-US')} ms`;
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return `${mins}m ${secs}s`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hours}h ${remMins}m`;
}

export function formatSecondsDecimal(ms: number): string {
  if (ms <= 0) return '0.0 s';
  if (ms < 1000) return `${ms.toLocaleString('en-US')} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function MetricRow({
  label,
  value,
  tooltip,
  valueClassName = 'text-[var(--text-primary)]',
}: {
  readonly label: string;
  readonly value: string;
  readonly tooltip?: string;
  readonly valueClassName?: string;
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-2 py-0.5">
      {tooltip ? (
        <span
          title={tooltip}
          data-testid={`kpi-tooltip-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
          className="cursor-help border-b border-dotted border-[var(--text-muted)] text-[var(--text-secondary)]"
        >
          {label}
        </span>
      ) : (
        <span className="text-[var(--text-secondary)]">{label}</span>
      )}
      <strong className={`font-mono font-semibold ${valueClassName}`}>{value}</strong>
    </div>
  );
}

export function RunTelemetryStrip({
  telemetry,
  stage,
}: {
  readonly telemetry: RunTelemetrySummary;
  readonly isRunning?: boolean;
  readonly stage?: ScreeningStage;
}): React.ReactElement {
  const isStage4 = stage === 'STAGE_4';
  const outPlusThink = telemetry.totalOutputTokens + telemetry.totalThinkingTokens;
  const totalQuotes = telemetry.verifiedQuotesCount + telemetry.unverifiedQuotesCount;
  const capPct =
    telemetry.budgetCapUsd > 0
      ? ((telemetry.spentUsd / telemetry.budgetCapUsd) * 100).toFixed(1)
      : '0.0';

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs shrink-0" data-testid="run-kpi-strip">
      {/* 1. API Call Latency */}
      <div className="p-4.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col justify-between space-y-2">
        <div className="font-semibold uppercase tracking-wider text-[11px] text-[var(--text-secondary)]">
          API Call Latency
        </div>
        <div className="space-y-0.5">
          <MetricRow
            label="Median (p50)"
            value={formatSecondsDecimal(telemetry.medianDurationMs)}
            tooltip="p50: 50th percentile (median) API call latency across completed calls."
          />
          <MetricRow
            label="p90 Latency"
            value={formatSecondsDecimal(telemetry.p90DurationMs)}
            tooltip="p90: 90th percentile API call latency (90% of calls completed within this duration)."
          />
          <MetricRow label="Mean" value={formatSecondsDecimal(telemetry.meanDurationMs)} />
          <MetricRow
            label="Min / Max"
            value={`${formatSecondsDecimal(telemetry.minDurationMs)} / ${formatSecondsDecimal(telemetry.maxDurationMs)}`}
          />
        </div>
        <div className="pt-1.5 border-t border-[var(--border-default)] text-[11px] text-[var(--text-secondary)] flex items-center justify-between gap-2">
          <span>
            Calls: <strong className="font-mono text-[var(--text-primary)]">{telemetry.totalCalls.toLocaleString('en-US')}</strong> ({telemetry.completedCalls.toLocaleString('en-US')} ok)
          </span>
          <span className="flex items-center gap-2">
            <span data-testid="kpi-repair-calls">
              Repairs:{' '}
              <strong className={`font-mono ${telemetry.repairCallRate > 5 ? 'text-[var(--status-warning)]' : 'text-[var(--text-primary)]'}`}>
                {telemetry.repairCalls.toLocaleString('en-US')} ({telemetry.repairCallRate.toFixed(1)}%)
              </strong>
            </span>
            <span>
              Retries: <strong className="font-mono text-[var(--text-primary)]">{telemetry.retryCalls.toLocaleString('en-US')}</strong>
            </span>
          </span>
        </div>
      </div>

      {/* 2. Token Telemetry */}
      <div className="p-4.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col justify-between space-y-2">
        <div className="font-semibold uppercase tracking-wider text-[11px] text-[var(--text-secondary)]">
          Token Telemetry
        </div>
        <div className="space-y-0.5">
          <MetricRow label="Avg Input" value={`${telemetry.meanInputTokens.toLocaleString('en-US')} tok`} />
          <MetricRow label="Avg Output" value={`${telemetry.meanOutputTokens.toLocaleString('en-US')} tok`} />
          <MetricRow label="Avg Thinking" value={`${telemetry.meanThinkingTokens.toLocaleString('en-US')} tok`} />
          <MetricRow label="Cached Total" value={`${telemetry.totalCachedTokens.toLocaleString('en-US')} tok`} />
        </div>
        <div className="pt-1.5 border-t border-[var(--border-default)] text-[11px] text-[var(--text-secondary)] flex items-center justify-between gap-2">
          <span>
            In: <strong className="font-mono text-[var(--text-primary)]">{telemetry.totalInputTokens.toLocaleString('en-US')} tok</strong>
          </span>
          <span
            title="Out+Think: Combined output tokens and thinking tokens (both count toward the output token limit and output pricing)."
            data-testid="kpi-tooltip-out-think"
            className="cursor-help border-b border-dotted border-[var(--text-muted)]"
          >
            Out+Think: <strong className="font-mono text-[var(--text-primary)]">{outPlusThink.toLocaleString('en-US')} tok</strong>
          </span>
        </div>
      </div>

      {/* 3. Budget & Cost */}
      <div className="p-4.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col justify-between space-y-2">
        <div className="font-semibold uppercase tracking-wider text-[11px] text-[var(--text-secondary)]">
          Budget &amp; Spend
        </div>
        <div className="space-y-0.5">
          <MetricRow label="Spent" value={`$${telemetry.spentUsd.toFixed(4)} USD`} />
          <MetricRow label="Budget Cap" value={`$${telemetry.budgetCapUsd.toFixed(2)} USD`} />
          <MetricRow label="Avg / Record" value={`$${telemetry.meanCostPerRecordUsd.toFixed(4)} USD`} />
          <MetricRow label="Est. Total" value={`$${telemetry.projectedTotalCostUsd.toFixed(2)} USD`} />
        </div>
        <div className="pt-1.5 border-t border-[var(--border-default)] text-[11px] text-[var(--text-secondary)] flex items-center justify-between">
          <span>
            Cap used: <strong className="font-mono text-[var(--text-primary)]">{capPct}%</strong>
          </span>
          <span>
            Speed: <strong className="font-mono text-[var(--text-primary)]">{telemetry.recordsPerMinute.toFixed(2)} rec/min</strong>
          </span>
        </div>
      </div>

      {/* 4. Emerging Report */}
      <div className="p-4.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col justify-between space-y-2">
        <div className="font-semibold uppercase tracking-wider text-[11px] text-[var(--text-secondary)]">
          Emerging Report ({telemetry.totalResults.toLocaleString('en-US')})
        </div>
        <div className="space-y-0.5">
          {isStage4 ? (
            <>
              <MetricRow
                label="Valid"
                value={`${(telemetry.validCount ?? 0).toLocaleString('en-US')} rec`}
                valueClassName="text-[var(--status-success)]"
              />
              <MetricRow
                label="Invalid"
                value={`${(telemetry.invalidCount ?? 0).toLocaleString('en-US')} rec`}
                valueClassName="text-[var(--status-danger)]"
              />
              <MetricRow
                label="Cut-off"
                value={`${(telemetry.cutoffCount ?? 0).toLocaleString('en-US')} rec`}
                valueClassName="text-[var(--status-warning)]"
              />
            </>
          ) : (
            <>
              <MetricRow
                label="Include"
                value={`${telemetry.includeCount.toLocaleString('en-US')} (${telemetry.includeRate}%)`}
                valueClassName="text-[var(--status-success)]"
              />
              <MetricRow
                label="Exclude"
                value={`${telemetry.excludeCount.toLocaleString('en-US')} (${telemetry.excludeRate}%)`}
                valueClassName="text-[var(--status-danger)]"
              />
              <MetricRow
                label="Needs Review"
                value={`${telemetry.needsHumanCount.toLocaleString('en-US')} (${telemetry.needsHumanRate}%)`}
                valueClassName="text-[var(--status-warning)]"
              />
            </>
          )}
          <MetricRow
            label="Quotes Grounded"
            value={`${telemetry.verifiedQuotesCount.toLocaleString('en-US')} / ${totalQuotes.toLocaleString('en-US')} (${telemetry.quoteVerifiedRate}%)`}
          />
        </div>
        <div className="pt-1.5 border-t border-[var(--border-default)] text-[11px] text-[var(--text-secondary)] flex items-center justify-between">
          <span>
            Verified: <strong className="font-mono text-[var(--text-primary)]">{telemetry.verifiedQuotesCount.toLocaleString('en-US')}</strong>
          </span>
          <span>
            Unverified: <strong className="font-mono text-[var(--text-primary)]">{telemetry.unverifiedQuotesCount.toLocaleString('en-US')}</strong>
          </span>
        </div>
      </div>
    </div>
  );
}
