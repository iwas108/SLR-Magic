'use client';

import React, { useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { RunFeedItem, RunTelemetrySummary } from '@/domain/screening/run-telemetry';
import type { BatchJobRecord, JobRecord, RunRecord } from '@/domain/screening/types';
import type { ProtocolVersionUiDto, RetryRunPreviewDto, SystemStatusUiDto } from '@/ui/types';
import { Badge } from '@/ui/components/Badge';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { RunBatchJobStatusPanel } from './RunBatchJobStatusPanel';
import { RunCallDetailDrawer } from './RunCallDetailDrawer';
import { RunDetailActionToolbar } from './RunDetailActionToolbar';
import { RunExclusionBreakdownPanel } from './RunExclusionBreakdownPanel';
import { RunRecordsTable } from './RunRecordsTable';
import { RunStatusCallout } from './RunStatusCallout';
import { formatDurationCompact, RunTelemetryStrip } from './RunTelemetryStrip';
import {
  formatJobStatus, formatRunKindLabel, formatRunStatusLabel, formatStageLabel, getRunStatusBadgeKind,
} from './run-status-helpers';
import { useRunCallDetailDrawer } from './useRunCallDetailDrawer';

export interface RunBatchMonitorViewProps {
  readonly selectedRun: RunRecord;
  readonly protocol?: ProtocolVersionUiDto | null;
  readonly systemStatus?: SystemStatusUiDto | null;
  readonly telemetry: RunTelemetrySummary | null;
  readonly feed: readonly RunFeedItem[];
  readonly feedNextCursor?: string | null;
  readonly jobs: readonly JobRecord[];
  readonly failedJobs: readonly JobRecord[];
  readonly batchJobs?: readonly BatchJobRecord[];
  readonly busy: boolean;
  readonly hasActiveRun?: boolean;
  readonly stopReason?: string | null;
  readonly adaptiveConcurrency?: number | null;
  readonly onBackToList: () => void;
  readonly onRederive: (runId: string) => void;
  readonly onRecoverNotAssessed?: (runId: string) => void;
  readonly onReconcile: (runId: string) => void;
  readonly onRetryFailed: (runId: string, concurrency?: number, maxOutputTokens?: number) => Promise<RunRecord | null> | void;
  readonly onPreviewRetry?: (runId: string) => Promise<RetryRunPreviewDto | null>;
  readonly onControl: (runId: string, action: 'PAUSE' | 'CANCEL' | 'RESUME') => void;
  readonly onRaiseBudgetAndResume?: (runId: string, newBudgetCapUsd: number) => void;
  readonly onReverifyComplete?: () => void;
}

type JobFilter = 'ACTIVE_OR_FAILED' | 'ALL' | 'QUEUED' | 'SUCCEEDED';

export function RunBatchMonitorView(props: RunBatchMonitorViewProps): React.ReactElement {
  const {
    selectedRun, protocol, systemStatus, telemetry, feed, feedNextCursor = null,
    jobs, failedJobs, batchJobs = [], busy, hasActiveRun, stopReason, adaptiveConcurrency, onBackToList, onRederive, onRecoverNotAssessed, onReconcile, onRetryFailed, onPreviewRetry, onControl, onRaiseBudgetAndResume, onReverifyComplete,
  } = props;

  const [jobFilter, setJobFilter] = useState<JobFilter>('ACTIVE_OR_FAILED');
  const [visibleFeedItems, setVisibleFeedItems] = useState<readonly RunFeedItem[]>(feed);

  const drawer = useRunCallDetailDrawer({
    projectId: selectedRun.projectId,
    runId: selectedRun.id,
    feedItems: visibleFeedItems.length > 0 ? visibleFeedItems : feed,
  });

  const runningJobs = useMemo(() => jobs.filter((j) => j.status === 'RUNNING'), [jobs]);
  const filteredJobs = useMemo(() => {
    const rank = (s: string) => (s === 'RUNNING' ? 0 : s === 'FAILED' ? 1 : s === 'SUCCEEDED' || s === 'COMPLETED' ? 2 : 3);
    const list =
      jobFilter === 'ACTIVE_OR_FAILED' ? jobs.filter((j) => j.status === 'RUNNING' || j.status === 'FAILED')
      : jobFilter === 'QUEUED' ? jobs.filter((j) => j.status === 'QUEUED')
      : jobFilter === 'SUCCEEDED' ? jobs.filter((j) => j.status === 'SUCCEEDED')
      : [...jobs].sort((a, b) => rank(a.status) - rank(b.status));
    return list.slice(0, 50);
  }, [jobs, jobFilter]);

  const totalJobs = Math.max(1, telemetry?.totalJobs ?? selectedRun.totalJobs);
  const completedJobs = telemetry?.completedJobs ?? selectedRun.completedJobs;
  const inFlightCount = telemetry?.runningJobs ?? runningJobs.length;
  const queuedCount = telemetry?.queuedJobs ?? Math.max(0, totalJobs - completedJobs - inFlightCount - failedJobs.length);
  const failedCount = telemetry?.failedJobs ?? selectedRun.failedJobs;
  const completedPct = Math.min(100, (completedJobs / totalJobs) * 100);
  const runningPct = Math.min(100 - completedPct, (inFlightCount / totalJobs) * 100);
  const failedPct = Math.min(100 - completedPct - runningPct, (failedCount / totalJobs) * 100);
  const progressPct = telemetry?.progressPercent ?? Number(((completedJobs / totalJobs) * 100).toFixed(1));
  const protocolShortHash = protocol?.contentSha256 ? protocol.contentSha256.slice(0, 8) : null;
  const workerOnline = systemStatus?.worker.online ?? false;

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 gap-4 bg-[var(--bg-subtle)]" data-testid="run-batch-monitor-scroll-container">
      {/* 1. Header Strip */}
      <div className="p-4 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-3 shrink-0" data-testid="run-header-strip">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <button type="button" onClick={onBackToList} className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-1 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] cursor-pointer">
                <ArrowLeft className="h-3.5 w-3.5" /> All Runs
              </button>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]" title={selectedRun.id}>
                Run <span data-identifier="run-id" className="font-mono">{selectedRun.id.slice(-8)}</span> · {formatStageLabel(selectedRun.stage)} ({formatRunKindLabel(selectedRun.runKind)})
              </h2>
              <StatusBadge
                status={getRunStatusBadgeKind(selectedRun.status)}
                label={formatRunStatusLabel(selectedRun.status)}
              />
              <Badge variant={workerOnline ? 'include' : 'neutral'} className="text-xs">
                Worker: {workerOnline ? 'Online' : 'Idle / Offline'}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-[var(--text-secondary)]">
              <span>Protocol: <strong data-identifier="protocol-version" className="font-mono text-[var(--text-primary)]">v{protocol?.semver ?? '1.0.0'}{protocolShortHash ? ` (${protocolShortHash})` : ''}</strong></span>
              <span>Model: <strong data-identifier="model-id" className="font-mono text-[var(--text-primary)]">{selectedRun.modelId}</strong></span>
              <span>Tier: <strong data-identifier="service-tier" className="font-mono text-[var(--text-primary)]">{selectedRun.serviceTier ?? 'standard'}{selectedRun.serviceTier === 'batch' && selectedRun.batchFallbackTier ? ` (fallback: ${selectedRun.batchFallbackTier})` : ''}</strong></span>
              <span>Thinking: <strong data-identifier="thinking-level" className="font-mono text-[var(--text-primary)]">{selectedRun.thinkingLevel}</strong></span>
              <span>Max Tokens: <strong className="font-mono text-[var(--text-primary)]">{selectedRun.maxOutputTokens ? `${selectedRun.maxOutputTokens.toLocaleString('en-US')} tok` : '—'}</strong></span>
              <span>Streaming: <strong className="font-mono text-[var(--text-primary)]">{selectedRun.stream ? 'On (streamed)' : 'Off'}</strong></span>
            </div>

            {selectedRun.serviceTier === 'batch' && (
              <RunBatchJobStatusPanel selectedRun={selectedRun} jobs={jobs} batchJobs={batchJobs} />
            )}
          </div>

          <RunDetailActionToolbar
            projectId={selectedRun.projectId}
            selectedRun={selectedRun}
            failedJobsCount={failedJobs.length}
            notAssessedCount={telemetry?.notAssessedCount}
            hasActiveRun={hasActiveRun}
            busy={busy}
            onRederive={onRederive}
            onRecoverNotAssessed={onRecoverNotAssessed}
            onReconcile={onReconcile}
            onRetryFailed={onRetryFailed}
            onPreviewRetry={onPreviewRetry}
            onControl={onControl}
            onReverifyComplete={onReverifyComplete}
          />
        </div>

        <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                Done: {completedJobs.toLocaleString('en-US')} / {totalJobs.toLocaleString('en-US')} ({progressPct.toFixed(1)}%)
              </span>
              <span className="text-[var(--accent-primary)]">Running: {inFlightCount.toLocaleString('en-US')}</span>
              <span className="text-[var(--text-secondary)]">Queued: {queuedCount.toLocaleString('en-US')}</span>
              <span className={failedCount > 0 ? 'text-[var(--status-danger)] font-semibold' : 'text-[var(--text-secondary)]'}>
                Failed: {failedCount.toLocaleString('en-US')}
              </span>
            </div>
            {telemetry && (
              <div className="flex items-center gap-4 text-xs text-[var(--text-secondary)]">
                <span>Elapsed: <strong className="font-mono text-[var(--text-primary)]">{formatDurationCompact(telemetry.elapsedMs)}</strong></span>
                {selectedRun.status === 'RUNNING' && (
                  <span>ETA: <strong className="font-mono text-[var(--text-primary)]">{formatDurationCompact(telemetry.estimatedRemainingMs)}</strong></span>
                )}
              </div>
            )}
          </div>
          <div className="w-full h-2 rounded overflow-hidden bg-[var(--bg-elevated)] border border-[var(--border-default)] flex">
            {completedPct > 0 && <div style={{ width: `${completedPct}%` }} className="h-full bg-[var(--status-success)] transition-all" />}
            {runningPct > 0 && <div style={{ width: `${runningPct}%` }} className="h-full bg-[var(--accent-primary)] animate-pulse transition-all" />}
            {failedPct > 0 && <div style={{ width: `${failedPct}%` }} className="h-full bg-[var(--status-danger)] transition-all" />}
          </div>
        </div>
      </div>

      <RunStatusCallout
        run={selectedRun} stopReason={stopReason} queuedCount={queuedCount}
        runningCount={inFlightCount} busy={busy} onControl={onControl}
        onRaiseBudgetAndResume={onRaiseBudgetAndResume}
      />

      {/* 2. KPI Cards */}
      {telemetry && <RunTelemetryStrip telemetry={telemetry} isRunning={selectedRun.status === 'RUNNING'} stage={selectedRun.stage} />}

      {/* 3. Two-Column Main Area */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 min-w-0">
          {telemetry && (
            <RunRecordsTable
              projectId={selectedRun.projectId}
              runId={selectedRun.id}
              stage={selectedRun.stage}
              feed={feed}
              initialNextCursor={feedNextCursor}
              telemetry={telemetry}
              selectedCallId={drawer.selectedCallId}
              onSelectCall={(callId, recordId) => void drawer.openCallForRecord(callId, recordId)}
              onFeedItemsChange={setVisibleFeedItems}
            />
          )}
        </div>

        <div className="lg:col-span-4 flex flex-col gap-4 min-w-0">
          {telemetry && <RunExclusionBreakdownPanel telemetry={telemetry} />}

          <div className="p-4.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs space-y-2">
            <div className="flex items-center justify-between font-semibold">
              <span className="uppercase tracking-wider text-[var(--text-secondary)]">In-Flight Calls ({runningJobs.length.toLocaleString('en-US')})</span>
              <span className="text-[var(--text-secondary)] font-normal font-mono text-xs">
                Concurrency: {adaptiveConcurrency != null && selectedRun.serviceTier === 'flex' ? adaptiveConcurrency : selectedRun.concurrency}
              </span>
            </div>
            {runningJobs.length === 0 ? (
              <div className="text-[var(--text-secondary)] italic">No active in-flight calls.</div>
            ) : (
              <ul className="space-y-1">
                {runningJobs.map((job) => {
                  const isWaiting =
                    job.lastErrorCode === 'WAITING_FOR_CAPACITY' ||
                    /waiting for provider capacity/i.test(job.lastError ?? '');
                  return (
                    <li key={job.id} className="flex justify-between font-mono text-xs text-[var(--text-secondary)]">
                      <span>job {job.id.slice(-8)} (rec {job.recordId.slice(-8)})</span>
                      <span className={isWaiting ? 'text-[var(--status-review-fg)] font-semibold font-sans' : 'text-[var(--text-primary)] font-semibold'}>
                        {isWaiting ? 'waiting for provider capacity' : 'Running'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="p-3 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Execution Jobs ({(telemetry ? telemetry.totalJobs : jobs.length).toLocaleString('en-US')})
              </span>
              <div className="flex items-center gap-1 text-xs">
                {(['ACTIVE_OR_FAILED', 'ALL', 'QUEUED', 'SUCCEEDED'] as const).map((jf) => (
                  <button
                    key={jf} type="button" onClick={() => setJobFilter(jf)}
                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                      jobFilter === jf
                        ? 'bg-[var(--accent-primary)] text-[var(--text-inverse)] border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-default)]'
                    }`}
                  >
                    {jf === 'ACTIVE_OR_FAILED' ? 'Active/Failed' : jf === 'ALL' ? 'All' : jf === 'QUEUED' ? 'Queued' : 'Done'}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                    <th className="py-1.5 px-2.5">Record</th>
                    <th className="py-1.5 px-2.5">Status</th>
                    <th className="py-1.5 px-2.5">Tries</th>
                    <th className="py-1.5 px-2.5">Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredJobs.length === 0 ? (
                    <tr><td colSpan={4} className="py-4 px-2.5 text-center text-[var(--text-muted)]">No jobs in this filter.</td></tr>
                  ) : (
                    filteredJobs.map((job) => (
                      <tr key={job.id} onClick={() => void drawer.openCallForRecord(null, job.recordId)} data-testid={`run-job-row-${job.recordId}`} className="cursor-pointer hover:bg-[var(--bg-hover)]">
                        <td data-identifier="job-record-id" className="py-1.5 px-2.5 font-mono text-xs">{job.recordId.slice(-8)}</td>
                        <td className="py-1.5 px-2.5">{formatJobStatus(job.status)}</td>
                        <td className="py-1.5 px-2.5 font-mono">{job.attempts}</td>
                        <td data-identifier="job-error" className="py-1.5 px-2.5 text-[var(--status-danger)] max-w-[140px] truncate">{job.lastError ?? '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <RunCallDetailDrawer
        open={drawer.drawerOpen} loading={drawer.loading} error={drawer.error} detail={drawer.detail}
        activeTab={drawer.activeTab} onChangeTab={drawer.setActiveTab} onClose={drawer.closeDrawer}
        onPrev={drawer.onPrev} onNext={drawer.onNext}
      />
    </div>
  );
}
