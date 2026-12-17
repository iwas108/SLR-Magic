'use client';

import React, { useEffect, useState } from 'react';
import {
  computeBatchSubmissionViewModel,
  formatBytesCompact,
} from '@/domain/screening/batch-submission-progress';
import type { BatchJobRecord, JobRecord, RunRecord } from '@/domain/screening/types';
import { formatDurationCompact } from './RunTelemetryStrip';

export interface RunBatchJobStatusPanelProps {
  readonly selectedRun: RunRecord;
  readonly jobs: readonly JobRecord[];
  readonly batchJobs: readonly BatchJobRecord[];
}

function SubmittingBatchRow({
  bj,
  nowMs,
}: {
  readonly bj: BatchJobRecord;
  readonly nowMs: number;
}): React.ReactElement {
  const progress = bj.submissionProgress!;
  const vm = computeBatchSubmissionViewModel({ progress, nowMs });
  const concurrency = progress.concurrency ?? 1;

  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[var(--text-primary)]">{vm.phaseLabel}</span>
        <span className="font-mono text-[11px] text-[var(--text-primary)]">
          {vm.isFinalizingPhase
            ? `${vm.processedRecords.toLocaleString('en-US')} / ${vm.totalRecords.toLocaleString('en-US')} prepared · Finalizing…`
            : `${vm.processedRecords.toLocaleString('en-US')} / ${vm.totalRecords.toLocaleString('en-US')} records (${vm.percent.toFixed(1)}%)`}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Batch data upload progress"
        aria-valuenow={Math.round(vm.percent)}
        aria-valuemin={0}
        aria-valuemax={100}
        data-testid="batch-submission-progress-bar"
        className="w-full h-2 rounded overflow-hidden bg-[var(--bg-canvas)] border border-[var(--border-default)]"
      >
        <div
          style={{ width: `${vm.percent}%` }}
          className={`h-full bg-[var(--accent-primary)] transition-all duration-300${vm.isFinalizingPhase ? ' animate-pulse' : ''}`}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {bj.stage === 'STAGE_1' ? (
            <span>
              Prepared: {vm.processedRecords.toLocaleString('en-US')} / {vm.totalRecords.toLocaleString('en-US')}
            </span>
          ) : (
            <>
              <span>Uploaded: {progress.uploadedPdfCount.toLocaleString('en-US')}</span>
              {progress.reusedPdfCount > 0 && (
                <span>· Reused: {progress.reusedPdfCount.toLocaleString('en-US')}</span>
              )}
              {progress.skippedCount > 0 && (
                <span>· Skipped: {progress.skippedCount.toLocaleString('en-US')}</span>
              )}
              {progress.totalBytes > 0 && (
                <span>
                  · {formatBytesCompact(progress.uploadedBytes)} / {formatBytesCompact(progress.totalBytes)}
                </span>
              )}
              {concurrency > 1 && progress.phase === 'UPLOADING_PDFS' && (
                <span>· {concurrency} parallel</span>
              )}
            </>
          )}
        </div>
        {!vm.isFinalizingPhase && (vm.recordsPerMinute > 0 || vm.estimatedRemainingMs !== null) && (
          <div className="flex items-center gap-3">
            {vm.recordsPerMinute > 0 && <span>{vm.recordsPerMinute.toFixed(1)} rec/min</span>}
            {vm.estimatedRemainingMs !== null && (
              <span>Est. remaining: {formatDurationCompact(vm.estimatedRemainingMs)}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function RunBatchJobStatusPanel({
  selectedRun,
  jobs,
  batchJobs,
}: RunBatchJobStatusPanelProps): React.ReactElement {
  const hasActiveSubmitting = batchJobs.some(
    (bj) => bj.state === 'SUBMITTING' && Boolean(bj.submissionProgress)
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!hasActiveSubmitting) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasActiveSubmitting]);

  const fallbackCount = jobs.filter((j) => j.fallbackMode === 'LIVE_STREAMING').length;

  return (
    <div
      data-testid="batch-job-status-panel"
      className="mt-2 p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)] space-y-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-[var(--text-primary)]">
          Gemini Batch Job Status (24h async SLA)
        </span>
        <span>
          Re-queued for live streaming:{' '}
          <strong className="font-mono text-[var(--text-primary)]">{fallbackCount}</strong>
        </span>
      </div>
      {batchJobs.length === 0 ? (
        <div>
          {selectedRun.status === 'RUNNING'
            ? 'Awaiting batch submission by worker…'
            : 'No Gemini batch job submitted.'}
        </div>
      ) : (
        batchJobs.map((bj) => {
          if (bj.state === 'SUBMITTING' && bj.submissionProgress) {
            return <SubmittingBatchRow key={bj.id} bj={bj} nowMs={nowMs} />;
          }
          const completedRemote = bj.succeededCount + bj.failedCount;
          const remotePct =
            bj.requestCount > 0
              ? Math.min(100, Math.round((completedRemote / bj.requestCount) * 100))
              : 0;
          return (
            <div key={bj.id} className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
                <span>
                  ID: <strong className="text-[var(--text-primary)]">{bj.batchName ?? bj.id.slice(-8)}</strong>
                </span>
                <span>
                  State: <strong className="text-[var(--text-primary)]">{bj.state}</strong>
                </span>
                <span>
                  Requests: {bj.requestCount} (ok: {bj.succeededCount}, err: {bj.failedCount})
                </span>
                {bj.lastPolledAt && (
                  <span>Last polled: {new Date(bj.lastPolledAt).toLocaleTimeString()}</span>
                )}
                {bj.filesDeletedAt && <span>Files cleaned up</span>}
              </div>
              {bj.state === 'RUNNING' && bj.requestCount > 0 && completedRemote > 0 && (
                <div
                  role="progressbar"
                  aria-label="Remote batch processing progress"
                  aria-valuenow={remotePct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="w-full h-1.5 rounded overflow-hidden bg-[var(--bg-canvas)] border border-[var(--border-default)]"
                >
                  <div
                    style={{ width: `${remotePct}%` }}
                    className="h-full bg-[var(--accent-primary)] transition-all duration-300"
                  />
                </div>
              )}
              {(bj.state === 'FAILED' || bj.state === 'EXPIRED') && bj.errorMessage && (
                <div className="text-[11px] text-[var(--status-exclude-fg)]">{bj.errorMessage}</div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
