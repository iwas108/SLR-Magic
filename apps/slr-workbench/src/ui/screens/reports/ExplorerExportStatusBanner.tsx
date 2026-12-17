'use client';

import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { formatBundleBytes, formatBundleElapsed } from '@/domain/reporting/bundle-progress';
import { themeTokens } from '@/ui/theme/tokens';
import type {
  ExplorerExportActiveState,
  ExplorerExportCompletedSummary,
} from './useExplorerHtmlExport';

export interface ExplorerExportStatusBannerProps {
  readonly state?: ExplorerExportActiveState | null;
  readonly error?: string | null;
  readonly completed?: ExplorerExportCompletedSummary | null;
  readonly onCancel?: () => void;
  readonly onDismissError?: () => void;
}

export function ExplorerExportStatusBanner({
  state = null,
  error = null,
  completed = null,
  onCancel,
  onDismissError,
}: ExplorerExportStatusBannerProps): React.ReactElement | null {
  const [elapsedMs, setElapsedMs] = useState<number>(0);

  useEffect(() => {
    if (!state) {
      setElapsedMs(0);
      return;
    }
    const startedAt = state.startedAtMs;
    setElapsedMs(Math.max(0, Date.now() - startedAt));
    const timer = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - startedAt));
    }, 500);
    return () => window.clearInterval(timer);
  }, [state?.startedAtMs, Boolean(state)]);

  if (state) {
    const variantLabel = state.variant === 'full' ? 'Full' : 'Light';
    const title =
      state.phase === 'BUILDING'
        ? `Building Read-Only SLR Workbench HTML (${variantLabel})...`
        : `Downloading HTML archive (${variantLabel})...`;
    const hasPercent = state.phase === 'DOWNLOADING' && state.totalBytes !== null && state.totalBytes > 0;
    const percent = hasPercent ? Math.min(100, Math.round((state.bytesReceived / state.totalBytes!) * 100)) : null;

    return (
      <div
        data-testid="explorer-export-progress"
        role="status"
        aria-live="polite"
        className="mt-2 p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col gap-1.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)] shrink-0" />
            <span>{title}</span>
          </div>
          <div className="flex items-center gap-2">
            {percent !== null && (
              <span className="font-mono font-semibold text-[var(--text-primary)]">{percent}%</span>
            )}
            <span data-testid="explorer-export-elapsed" className="font-mono text-[var(--text-secondary)]">
              {formatBundleElapsed(elapsedMs)}
            </span>
            {onCancel && (
              <button
                type="button"
                data-testid="cancel-explorer-export-btn"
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
          aria-valuenow={percent ?? undefined}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 w-full rounded bg-[var(--border-default)] overflow-hidden"
        >
          <div
            className={`h-full bg-[var(--accent-primary)] transition-all duration-150 ${percent === null ? 'w-2/5 animate-pulse' : ''}`}
            style={percent !== null ? { width: `${Math.max(4, percent)}%` } : undefined}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
          <span>
            {state.includeHumanNotes ? 'Human notes included' : 'Human notes stripped'}
          </span>
          {state.phase === 'DOWNLOADING' && (
            <span className="font-mono">
              {state.totalBytes
                ? `${formatBundleBytes(state.bytesReceived)} / ${formatBundleBytes(state.totalBytes)}`
                : `${formatBundleBytes(state.bytesReceived)} downloaded`}
            </span>
          )}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        data-testid="explorer-export-error"
        role="alert"
        className="mt-2 p-2.5 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs flex items-center justify-between gap-2"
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

  if (completed) {
    return (
      <p data-testid="explorer-export-completed" className="mt-2 text-xs text-[var(--text-secondary)]">
        Last export:{' '}
        <code data-identifier="true" className="font-mono font-medium text-[var(--text-primary)]">
          {completed.fileName}
        </code>{' '}
        ({formatBundleBytes(completed.sizeBytes)}, {(completed.durationMs / 1000).toFixed(1)} s).
      </p>
    );
  }

  return null;
}
