'use client';

import React, { useMemo } from 'react';
import type { RunTelemetrySummary } from '@/domain/screening/run-telemetry';
import type { BatchJobRecord, JobRecord, LlmCallRecord, RunRecord } from '@/domain/screening/types';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { themeTokens } from '@/ui/theme/tokens';
import { formatDurationCompact, formatSecondsDecimal } from './RunTelemetryStrip';
import { RunBatchJobStatusPanel } from './RunBatchJobStatusPanel';
import { RunDetailActionToolbar } from './RunDetailActionToolbar';
import { RunStatusCallout } from './RunStatusCallout';
import {
  formatJobStatus,
  formatProviderLabel,
  formatRunStatusLabel,
  formatStageLabel,
  getRunStatusBadgeKind,
} from './run-status-helpers';
import type { RetryRunPreviewDto } from '@/ui/types';

export interface RunDetailPaneProps {
  readonly selectedRun: RunRecord | null;
  readonly jobs: readonly JobRecord[];
  readonly calls: readonly LlmCallRecord[];
  readonly failedJobs: readonly JobRecord[];
  readonly batchJobs?: readonly BatchJobRecord[];
  readonly busy: boolean;
  readonly hasActiveRun?: boolean;
  readonly stopReason?: string | null;
  readonly onRederive: (runId: string) => void;
  readonly onRecoverNotAssessed?: (runId: string) => void;
  readonly onReconcile?: (runId: string) => void;
  readonly onRetryFailed?: (runId: string, concurrency?: number, maxOutputTokens?: number) => Promise<RunRecord | null> | void;
  readonly onPreviewRetry?: (runId: string) => Promise<RetryRunPreviewDto | null>;
  readonly onControl: (runId: string, action: 'PAUSE' | 'CANCEL' | 'RESUME') => void;
  readonly onRaiseBudgetAndResume?: (runId: string, newBudgetCapUsd: number) => void;
  readonly onReverifyComplete?: () => void;
  readonly onOpenBatchMonitor?: (runId: string) => void;
  readonly adaptiveConcurrency?: number | null;
  readonly telemetry?: RunTelemetrySummary | null;
}

export function RunDetailPane({
  selectedRun,
  jobs,
  calls,
  failedJobs,
  batchJobs = [],
  busy,
  hasActiveRun,
  stopReason,
  onRederive,
  onRecoverNotAssessed,
  onReconcile,
  onRetryFailed,
  onPreviewRetry,
  onControl,
  onRaiseBudgetAndResume,
  onReverifyComplete,
  onOpenBatchMonitor,
  adaptiveConcurrency,
  telemetry,
}: RunDetailPaneProps): React.ReactElement {
  const prioritizedJobs = useMemo(() => {
    const rank = (s: string) => (s === 'RUNNING' ? 0 : s === 'FAILED' ? 1 : s === 'SUCCEEDED' || s === 'COMPLETED' ? 2 : 3);
    return [...jobs].sort((a, b) => rank(a.status) - rank(b.status)).slice(0, 150);
  }, [jobs]);

  if (!selectedRun) {
    return (
      <div className="flex items-center justify-center h-full p-6 text-sm text-[var(--text-secondary)]">
        Select a screening run to inspect jobs, failure reasons, and raw responses.
      </div>
    );
  }

  const totalActualInputTokens =
    telemetry?.totalInputTokens ?? calls.reduce((acc, c) => acc + c.inputTokens, 0);
  const missingUsageCount =
    selectedRun.missingUsageCount ??
    telemetry?.missingUsageCalls ??
    calls.filter((c) => c.warning === 'USAGE_MISSING').length;

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 gap-4">
      {/* Detail Header */}
      <div className="border-b border-[var(--border-default)] pb-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Run <span data-identifier="run-id" className="font-mono">{selectedRun.id.slice(-8)}</span> ({formatStageLabel(selectedRun.stage)})
          </h2>
          <div className="flex items-center gap-2">
            {onOpenBatchMonitor && (
              <button
                type="button"
                onClick={() => onOpenBatchMonitor(selectedRun.id)}
                className={themeTokens.classes.buttonSecondary}
              >
                Open Batch Monitor
              </button>
            )}
            <StatusBadge
              status={getRunStatusBadgeKind(selectedRun.status)}
              label={formatRunStatusLabel(selectedRun.status)}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)] mt-1.5">
          <span>Provider: <strong className="text-[var(--text-primary)]">{formatProviderLabel(selectedRun.provider, selectedRun.providerLabel)}</strong></span>
          <span>Model: <span data-identifier="model-id" className="font-mono">{selectedRun.modelId}</span></span>
          <span>Thinking: <strong data-identifier="thinking-level" className="font-mono text-[var(--text-primary)]">{selectedRun.thinkingLevel}</strong></span>
          {selectedRun.serviceTier ? <span>Tier: <span className="font-medium text-[var(--text-primary)]">{selectedRun.serviceTier}</span></span> : null}
          {selectedRun.temperature !== null && selectedRun.temperature !== undefined ? <span>Temp: {selectedRun.temperature}</span> : null}
          {selectedRun.maxOutputTokens ? <span>Max Tokens: {selectedRun.maxOutputTokens.toLocaleString('en-US')}</span> : null}
          {selectedRun.stream ? <span>Streaming: On (streamed)</span> : null}
          {totalActualInputTokens > 0 ? (
            <span>Input tokens: <strong className="text-[var(--text-primary)]">{totalActualInputTokens.toLocaleString()}</strong></span>
          ) : null}
          {missingUsageCount > 0 ? (
            <span className="text-[var(--status-review-fg)] font-semibold">
              Missing usage: {missingUsageCount} call{missingUsageCount === 1 ? '' : 's'} (costed at rough estimate)
            </span>
          ) : null}
          <span>Spent: ${selectedRun.spentUsd.toFixed(4)}</span>
          {selectedRun.sampleSeed && (
            <span>Seed: <span data-identifier="sample-seed" className="font-mono text-[var(--text-primary)]">{selectedRun.sampleSeed}</span></span>
          )}
          {selectedRun.primaryRunId && (
            <span>Primary run: <span data-identifier="primary-run-id" className="font-mono text-[var(--text-primary)]">{selectedRun.primaryRunId.slice(-8)}</span></span>
          )}
          {(selectedRun.extractorV1FilesCount != null || selectedRun.extractorV2FilesCount != null) ? (
            <span data-testid="run-extractor-counts">
              Extractor: <strong className="text-[var(--text-primary)]">v2 ({selectedRun.extractorV2FilesCount ?? 0} files), v1 ({selectedRun.extractorV1FilesCount ?? 0} files)</strong>
            </span>
          ) : selectedRun.extractorVersion ? (
            <span>Extractor: <strong className="text-[var(--text-primary)]">v{selectedRun.extractorVersion}</strong></span>
          ) : null}
        </div>
        {telemetry && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)] mt-1.5 pt-1.5 border-t border-[var(--border-default)]">
            <span>Speed: <strong className="font-mono text-[var(--text-primary)]">{telemetry.recordsPerMinute.toFixed(2)} rec/min</strong></span>
            {selectedRun.status === 'RUNNING' && (
              <span>ETA: <strong className="font-mono text-[var(--text-primary)]">{formatDurationCompact(telemetry.estimatedRemainingMs)}</strong></span>
            )}
            <span>Median latency: <strong className="font-mono text-[var(--text-primary)]">{formatSecondsDecimal(telemetry.medianDurationMs)}</strong></span>
            <span>Outcomes: <strong className="text-[var(--status-include-fg)]">{telemetry.includeCount} Inc</strong> · <strong className="text-[var(--status-exclude-fg)]">{telemetry.excludeCount} Exc</strong> · <strong className="text-[var(--status-review-fg)]">{telemetry.needsHumanCount} Flag</strong></span>
          </div>
        )}
      </div>

      <RunStatusCallout
        run={selectedRun} stopReason={stopReason}
        queuedCount={telemetry?.queuedJobs ?? jobs.filter((j) => j.status === 'QUEUED').length}
        runningCount={telemetry?.runningJobs ?? jobs.filter((j) => j.status === 'RUNNING').length}
        busy={busy} onControl={onControl} onRaiseBudgetAndResume={onRaiseBudgetAndResume}
      />

      {selectedRun.serviceTier === 'batch' && (
        <RunBatchJobStatusPanel selectedRun={selectedRun} jobs={jobs} batchJobs={batchJobs} />
      )}

      {/* Action Toolbar */}
      <RunDetailActionToolbar
        projectId={selectedRun.projectId} selectedRun={selectedRun}
        failedJobsCount={failedJobs.length} notAssessedCount={telemetry?.notAssessedCount}
        hasActiveRun={hasActiveRun} busy={busy} onRederive={onRederive}
        onRecoverNotAssessed={onRecoverNotAssessed} onReconcile={onReconcile}
        onRetryFailed={onRetryFailed} onPreviewRetry={onPreviewRetry}
        onControl={onControl} onReverifyComplete={onReverifyComplete}
      />

      {/* In-Flight Calls Display */}
      {(selectedRun.status === 'RUNNING' || selectedRun.status === 'PAUSING' || jobs.some((j) => j.status === 'RUNNING')) && (
        <div className="p-3 rounded border border-default bg-[var(--bg-subtle)] text-xs flex flex-col gap-1.5">
          <div className="flex items-center justify-between font-medium text-primary">
            <span>In-flight worker calls ({jobs.filter((j) => j.status === 'RUNNING').length}):</span>
            <span className="text-muted">
              concurrency: {adaptiveConcurrency != null && selectedRun.serviceTier === 'flex' ? adaptiveConcurrency : selectedRun.concurrency}
              {adaptiveConcurrency != null && selectedRun.serviceTier === 'flex' && adaptiveConcurrency < selectedRun.concurrency && (
                <span className="text-[var(--status-review-fg)] ml-1">(adaptive: throttled from {selectedRun.concurrency})</span>
              )}
            </span>
          </div>
          {jobs.filter((j) => j.status === 'RUNNING').length === 0 ? (
            <span className="text-muted italic">Waiting for next job dispatch...</span>
          ) : (
            <ul className="flex flex-col gap-1 mt-1">
              {jobs
                .filter((j) => j.status === 'RUNNING')
                .map((job) => {
                  const ageSec = Math.max(0, Math.round((Date.now() - Date.parse(job.claimedAt ?? job.updatedAt)) / 1000));
                  const isWaiting = job.lastErrorCode === 'WAITING_FOR_CAPACITY' || /waiting for provider capacity/i.test(job.lastError ?? '');
                  return (
                    <li key={job.id} className="flex justify-between font-mono text-xs text-muted">
                      <span>job {job.id.slice(-8)} (rec {job.recordId.slice(-8)})</span>
                      <span>
                        {isWaiting && (
                          <span className="text-[var(--status-review-fg)] font-sans font-semibold mr-1.5" data-testid="waiting-capacity">
                            waiting for provider capacity
                          </span>
                        )}
                        {ageSec}s elapsed
                      </span>
                    </li>
                  );
                })}
            </ul>
          )}
        </div>
      )}

      {/* Failure Reasons Callout */}
      {failedJobs.length > 0 && (
        <div role="alert" className="p-3 rounded border border-[var(--status-exclude-fg)] bg-[var(--status-exclude-bg)] text-xs flex flex-col gap-1.5">
          <span className="font-semibold text-[var(--status-exclude-fg)]">
            Failure reasons ({failedJobs.length} job{failedJobs.length > 1 ? 's' : ''}):
          </span>
          <ul className="list-disc pl-4 space-y-0.5">
            {failedJobs.map((j) => (
              <li key={j.id} className="text-[var(--text-primary)]">
                Record <span data-identifier="record-id" className="font-mono">{j.recordId.slice(-8)}</span>: {j.lastError ?? 'Unknown error'}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Jobs Table */}
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Execution Jobs ({jobs.length.toLocaleString()})
        </h3>
        <div className="overflow-x-auto max-h-56 rounded border border-[var(--border-default)]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-semibold">
                <th className="py-1.5 px-2">Record ID</th>
                <th className="py-1.5 px-2">Status</th>
                <th className="py-1.5 px-2">Attempts</th>
                <th className="py-1.5 px-2">Error / Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {prioritizedJobs.map((job) => (
                <tr key={job.id}>
                  <td className="py-1.5 px-2"><span data-identifier="record-id" className="font-mono font-medium">{job.recordId.slice(-8)}</span></td>
                  <td className="py-1.5 px-2">{formatJobStatus(job.status)}</td>
                  <td className="py-1.5 px-2 font-mono">{job.attempts}</td>
                  <td className="py-1.5 px-2 text-[var(--status-exclude-fg)] max-w-[200px] truncate">{job.lastError ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stored Raw LLM Calls */}
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Stored Raw LLM Calls ({telemetry ? telemetry.totalCalls : calls.length})
        </h3>
        <div className="overflow-x-auto max-h-56 rounded border border-[var(--border-default)]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-semibold">
                <th className="py-1.5 px-2">Record</th>
                <th className="py-1.5 px-2">Duration</th>
                <th className="py-1.5 px-2">Tokens (In / Out)</th>
                <th className="py-1.5 px-2">Cost (USD)</th>
                <th className="py-1.5 px-2">Raw JSON Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {calls.slice(-50).reverse().map((c) => (
                <tr key={c.id}>
                  <td className="py-1.5 px-2"><span data-identifier="record-id" className="font-mono">{c.recordId.slice(-8)}</span></td>
                  <td className="py-1.5 px-2 font-mono">{formatSecondsDecimal(c.durationMs)}</td>
                  <td className="py-1.5 px-2">
                    {c.inputTokens} / {c.outputTokens}
                    {c.warning ? <span className="ml-1 text-[var(--status-review-fg)] font-semibold" title={`Warning: ${c.warning}`}>({c.warning})</span> : null}
                  </td>
                  <td className="py-1.5 px-2">${c.costUsd.toFixed(5)}</td>
                  <td className="py-1.5 px-2 font-mono text-[var(--text-secondary)] max-w-[220px] truncate" data-identifier="raw-json">
                    {(c.rawResponseText ?? '').slice(0, 70)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
