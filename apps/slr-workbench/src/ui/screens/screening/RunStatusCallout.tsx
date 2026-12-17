'use client';

import React, { useEffect, useState } from 'react';
import type { RunRecord } from '@/domain/screening/types';
import { themeTokens } from '@/ui/theme/tokens';

export interface RunStatusCalloutProps {
  readonly run: RunRecord;
  readonly stopReason?: string | null;
  readonly queuedCount: number;
  readonly runningCount: number;
  readonly busy: boolean;
  readonly onControl: (runId: string, action: 'PAUSE' | 'CANCEL' | 'RESUME') => void;
  readonly onRaiseBudgetAndResume?: (runId: string, newBudgetCapUsd: number) => void;
}

export function RunStatusCallout({
  run,
  stopReason,
  queuedCount,
  runningCount,
  busy,
  onControl,
  onRaiseBudgetAndResume,
}: RunStatusCalloutProps): React.ReactElement | null {
  const defaultNewCap = Number(Math.max(run.budgetCapUsd * 2, run.spentUsd + 1).toFixed(2));
  const [newCapInput, setNewCapInput] = useState<string>(String(defaultNewCap));
  useEffect(() => {
    setNewCapInput(String(Number(Math.max(run.budgetCapUsd * 2, run.spentUsd + 1).toFixed(2))));
  }, [run.id, run.budgetCapUsd, run.spentUsd]);

  if (run.status === 'STOPPED_BUDGET') {
    const parsedCap = Number(newCapInput);
    const minCap = Math.max(run.spentUsd, run.budgetCapUsd);
    const capValid = Number.isFinite(parsedCap) && parsedCap > minCap;
    return (
      <div
        data-testid="run-stopped-budget-callout"
        className="p-3 rounded border border-[var(--status-review-border)] bg-[var(--status-review-bg)]/20 text-xs text-[var(--text-primary)] space-y-2 shrink-0"
      >
        <div className="font-semibold text-[var(--status-review-fg)]">
          Stopped by budget cap — not running
        </div>
        <p className="text-[var(--text-secondary)] leading-relaxed">
          The worker is not executing this run and no further API calls will be sent.
        </p>
        {stopReason ? (
          <p className="text-[var(--text-secondary)] leading-relaxed">{stopReason}</p>
        ) : null}
        {queuedCount > 0 ? (
          <p className="text-[var(--text-secondary)] leading-relaxed">
            {queuedCount.toLocaleString('en-US')} job{queuedCount === 1 ? '' : 's'} remain queued and will not run. Raise the budget cap to resume, or cancel to close this run.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {onRaiseBudgetAndResume && (
            <>
              <label htmlFor="raise-budget-cap-input" className="text-xs text-[var(--text-secondary)]">
                New cap ($):
              </label>
              <input
                id="raise-budget-cap-input"
                type="number"
                step="0.25"
                min={minCap + 0.01}
                value={newCapInput}
                onChange={(e) => setNewCapInput(e.target.value)}
                className="w-24 px-2 py-1 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] font-mono text-xs"
              />
              <button
                type="button"
                disabled={busy || !capValid}
                onClick={() => capValid && onRaiseBudgetAndResume(run.id, parsedCap)}
                className={themeTokens.classes.buttonPrimary}
              >
                Raise Budget Cap &amp; Resume
              </button>
            </>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => onControl(run.id, 'CANCEL')}
            className={themeTokens.classes.buttonDanger}
          >
            Cancel run
          </button>
        </div>
      </div>
    );
  }

  if (run.status === 'PAUSED_CALIBRATION') {
    return (
      <div className="p-3 rounded border border-[var(--status-review-border)] bg-[var(--status-review-bg)]/20 text-xs text-[var(--text-primary)] space-y-2 shrink-0">
        <div className="font-semibold text-[var(--status-review-fg)]">
          Run paused for token calibration
        </div>
        <p className="text-[var(--text-secondary)] leading-relaxed">
          Actual token consumption exceeded initial estimates by &gt; 1.5× after 10 completed jobs. Review token usage and budget before continuing.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onControl(run.id, 'RESUME')}
            className={themeTokens.classes.buttonPrimary}
          >
            Resume run
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onControl(run.id, 'CANCEL')}
            className={themeTokens.classes.buttonDanger}
          >
            Cancel run
          </button>
        </div>
      </div>
    );
  }

  if (run.status === 'PAUSED' && stopReason) {
    return (
      <div
        data-testid="run-paused-warning-callout"
        className="p-3 rounded border border-[var(--status-review-border)] bg-[var(--status-review-bg)]/20 text-xs text-[var(--text-primary)] space-y-2 shrink-0"
      >
        <div className="font-semibold text-[var(--status-review-fg)]">
          Run paused — review warning before resuming
        </div>
        <p className="text-[var(--text-secondary)] leading-relaxed">{stopReason}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onControl(run.id, 'RESUME')}
            className={themeTokens.classes.buttonPrimary}
          >
            Resume run
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onControl(run.id, 'CANCEL')}
            className={themeTokens.classes.buttonDanger}
          >
            Cancel run
          </button>
        </div>
      </div>
    );
  }

  if (run.status === 'PAUSING') {
    return (
      <div className="p-3 rounded border border-[var(--status-review-border)] bg-[var(--status-review-bg)]/20 text-xs text-[var(--text-primary)] space-y-1 shrink-0">
        <div className="font-semibold text-[var(--status-review-fg)]">
          Pausing batch run… draining {runningCount} in-flight call(s)
        </div>
        <p className="text-[var(--text-secondary)] leading-relaxed">
          Waiting for active calls to complete so all tokens, costs, and screening decisions are safely saved. Please keep the worker running.
        </p>
      </div>
    );
  }

  return null;
}
