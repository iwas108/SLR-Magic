'use client';

import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  formatBundleBytes,
  formatBundleElapsed,
  isBundleProgressActive,
} from '@/domain/reporting/bundle-progress';
import { themeTokens } from '@/ui/theme/tokens';
import type {
  ReplicationBundleCompletedSummary,
  ReplicationBundleUiProgress,
} from './useReplicationBundleDownload';

export interface ReplicationBundleProgressBannerProps {
  readonly progress?: ReplicationBundleUiProgress | null;
  readonly error?: string | null;
  readonly completedSummary?: ReplicationBundleCompletedSummary | null;
  readonly onCancel?: () => void;
  readonly onDismissError?: () => void;
}

export function ReplicationBundleProgressBanner({
  progress = null,
  error = null,
  completedSummary = null,
  onCancel,
  onDismissError,
}: ReplicationBundleProgressBannerProps): React.ReactElement | null {
  const isActive = Boolean(progress && isBundleProgressActive(progress.phase));
  const [liveElapsedMs, setLiveElapsedMs] = useState<number | null>(null);

  useEffect(() => {
    if (!isActive || !progress) {
      setLiveElapsedMs(null);
      return;
    }
    const startedAt = progress.startedAtMs;
    setLiveElapsedMs(Math.max(progress.elapsedMs, Date.now() - startedAt));
    const timer = window.setInterval(() => {
      setLiveElapsedMs(Math.max(0, Date.now() - startedAt));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isActive, progress?.startedAtMs]);

  if (isActive && progress) {
    const displayedElapsedMs = liveElapsedMs ?? progress.elapsedMs;
    const title =
      progress.kind === 'zip'
        ? 'Building replication bundle (ZIP)...'
        : 'Compiling replication manifest (JSON)...';
    const stepText =
      progress.stepIndex > 0
        ? `Step ${progress.stepIndex} of ${progress.totalSteps}: ${progress.stepLabel}`
        : progress.stepLabel;
    const streamedBytes = Math.max(progress.bytesReceived, progress.bytesCompressed);

    return (
      <div
        data-testid="replication-bundle-progress"
        role="status"
        aria-live="polite"
        className="mb-4 p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] flex flex-col gap-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)] shrink-0" />
            <span>{title}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="font-mono font-semibold text-[var(--text-primary)]">
              {progress.percent}%
            </span>
            <span className="font-mono text-[var(--text-secondary)]">
              {formatBundleElapsed(displayedElapsedMs)}
            </span>
            {onCancel && (
              <button
                type="button"
                data-testid="cancel-bundle-btn"
                onClick={onCancel}
                className={`${themeTokens.classes.buttonSecondary} text-xs py-0.5 px-2`}
              >
                Cancel
              </button>
            )}
          </div>
        </div>

        <div
          role="progressbar"
          aria-label={title}
          aria-valuenow={progress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 w-full rounded bg-[var(--border-default)] overflow-hidden"
        >
          <div
            className="h-full bg-[var(--accent-primary)] transition-all duration-150"
            style={{ width: `${Math.max(2, progress.percent)}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span>{stepText}</span>
            {progress.currentFile && (
              <code
                data-identifier="true"
                className="font-mono text-xs px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-default)] text-[var(--text-primary)]"
              >
                {progress.currentFile}
              </code>
            )}
            {progress.detail && <span className="font-mono">({progress.detail})</span>}
          </div>
          <div className="flex items-center gap-2 font-mono">
            {progress.filesCompleted > 0 && (
              <span>{progress.filesCompleted} files processed</span>
            )}
            {progress.kind === 'zip' && streamedBytes > 0 && (
              <span>{formatBundleBytes(streamedBytes)} streamed</span>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        data-testid="replication-bundle-error"
        role="alert"
        className="mb-4 p-3 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs flex items-center justify-between gap-3"
      >
        <span>{error}</span>
        {onDismissError && (
          <button
            type="button"
            onClick={onDismissError}
            className={`${themeTokens.classes.buttonSecondary} text-xs py-0.5 px-2 shrink-0`}
          >
            Dismiss
          </button>
        )}
      </div>
    );
  }

  if (completedSummary) {
    return (
      <p
        data-testid="replication-bundle-completed"
        className="mb-3 text-xs text-[var(--text-secondary)]"
      >
        Last download:{' '}
        <code data-identifier="true" className="font-mono font-medium text-[var(--text-primary)]">
          {completedSummary.fileName}
        </code>{' '}
        ({completedSummary.fileCount} files, {formatBundleBytes(completedSummary.sizeBytes)},{' '}
        {(completedSummary.durationMs / 1000).toFixed(1)} s).
      </p>
    );
  }

  return null;
}
