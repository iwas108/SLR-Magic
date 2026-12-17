'use client';

import React, { useEffect, useState } from 'react';
import type { RunRecord } from '@/domain/screening/types';
import type { RetryRunPreviewDto } from '@/ui/types';
import { themeTokens } from '@/ui/theme/tokens';

export interface RetryRunConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly projectId: string;
  readonly selectedRun: RunRecord;
  readonly hasActiveRun: boolean;
  readonly onPreviewRetry: (runId: string) => Promise<RetryRunPreviewDto | null>;
  readonly onConfirmRetry: (runId: string, concurrency?: number, maxOutputTokens?: number) => Promise<RunRecord | null>;
}

export function RetryRunConfirmDialog({
  open,
  onOpenChange,
  projectId: _projectId,
  selectedRun,
  hasActiveRun,
  onPreviewRetry,
  onConfirmRetry,
}: RetryRunConfirmDialogProps): React.ReactElement | null {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<RetryRunPreviewDto | null>(null);
  const [concurrency, setConcurrency] = useState<number>(selectedRun.concurrency);
  const [maxTokensInput, setMaxTokensInput] = useState<string>(
    selectedRun.maxOutputTokens !== null && selectedRun.maxOutputTokens !== undefined
      ? String(selectedRun.maxOutputTokens)
      : ''
  );

  useEffect(() => {
    if (!open) {
      setPreview(null);
      setError(null);
      return;
    }
    setConcurrency(selectedRun.concurrency);
    setMaxTokensInput(
      selectedRun.maxOutputTokens !== null && selectedRun.maxOutputTokens !== undefined
        ? String(selectedRun.maxOutputTokens)
        : ''
    );
    setLoading(true);
    setError(null);
    onPreviewRetry(selectedRun.id)
      .then((res) => {
        if (res) {
          setPreview(res);
          setConcurrency(res.concurrency ?? selectedRun.concurrency);
          if (res.maxOutputTokens !== null && res.maxOutputTokens !== undefined) {
            setMaxTokensInput(String(res.maxOutputTokens));
          }
        } else {
          setError('Failed to load retry preview.');
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load retry preview.');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [open, selectedRun.id, selectedRun.concurrency]);

  if (!open) return null;

  const parsedMaxTokens = maxTokensInput.trim() === '' ? undefined : parseInt(maxTokensInput, 10);
  const maxTokensValid =
    parsedMaxTokens === undefined || (Number.isInteger(parsedMaxTokens) && parsedMaxTokens > 0);

  const handleConfirm = async () => {
    if (!preview || preview.retryableCount === 0 || hasActiveRun || submitting || !maxTokensValid) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await onConfirmRetry(selectedRun.id, concurrency, parsedMaxTokens);
      if (res) {
        onOpenChange(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to queue retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const isStage4 = selectedRun.stage === 'STAGE_4';
  const showWorstCase = preview && (isStage4 || (preview.worstCaseCostUsd !== preview.estimatedCostUsd));
  const canConfirm = Boolean(
    preview &&
    preview.retryableCount > 0 &&
    !hasActiveRun &&
    !loading &&
    !submitting &&
    concurrency >= 1 &&
    concurrency <= selectedRun.concurrency &&
    maxTokensValid
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="retry-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="w-full max-w-lg rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-xl flex flex-col gap-4 text-xs">
        <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-2.5">
          <h2 id="retry-dialog-title" className="text-sm font-semibold text-[var(--text-primary)]">
            Retry Failed / Not-Assessed Jobs
          </h2>
          <span className="font-mono text-xs text-[var(--text-secondary)]">
            Run {selectedRun.id.slice(-8)} ({selectedRun.stage})
          </span>
        </div>

        {error && (
          <div role="alert" className="p-2.5 rounded border border-[var(--status-exclude-fg)] bg-[var(--status-exclude-bg)] text-[var(--status-exclude-fg)]">
            {error}
          </div>
        )}

        {hasActiveRun && (
          <div role="alert" className="p-2.5 rounded border border-[var(--status-review-fg)] bg-[var(--status-review-bg)] text-[var(--status-review-fg)]">
            Cannot retry jobs while another run is active in this project.
          </div>
        )}

        {loading ? (
          <div className="p-6 text-center text-[var(--text-secondary)] italic">
            Evaluating candidate jobs and calculating cost preview…
          </div>
        ) : preview ? (
          <div className="flex flex-col gap-3">
            {/* Frozen Settings */}
            <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] space-y-1.5">
              <span className="font-semibold text-[var(--text-primary)]">Frozen Run Settings:</span>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                <div>Model: <strong className="font-mono text-[var(--text-primary)]">{preview.modelId}</strong></div>
                <div>Tier: <strong className="text-[var(--text-primary)]">{preview.serviceTier}</strong></div>
                <div>Thinking: <strong className="text-[var(--text-primary)]">{preview.thinkingLevel}</strong></div>
                <div>Max tokens: <strong className="font-mono text-[var(--text-primary)]">{preview.maxOutputTokens != null ? preview.maxOutputTokens.toLocaleString('en-US') : '—'}</strong></div>
                <div>Stream: <strong className="text-[var(--text-primary)]">{preview.stream ? 'Enabled' : 'Disabled'}</strong></div>
                <div>Temp: <strong className="font-mono text-[var(--text-primary)]">{preview.temperature != null ? preview.temperature : '—'}</strong></div>
              </div>
            </div>

            {/* Candidates & Skips Breakdown */}
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between items-center text-xs">
                <span>Jobs eligible for retry:</span>
                <strong className="font-mono text-sm text-[var(--text-primary)]" data-testid="retryable-count">
                  {preview.retryableCount.toLocaleString('en-US')}
                </strong>
              </div>

              {preview.skippedCount > 0 && (
                <div className="p-2 rounded bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)] space-y-0.5">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {preview.skippedCount} record{preview.skippedCount > 1 ? 's' : ''} skipped:
                  </span>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {preview.skippedReasons.humanDecision > 0 && (
                      <li>{preview.skippedReasons.humanDecision} already has a human decision</li>
                    )}
                    {preview.skippedReasons.validResult > 0 && (
                      <li>{preview.skippedReasons.validResult} already has a valid result</li>
                    )}
                    {preview.skippedReasons.missingDerivative > 0 && (
                      <li>{preview.skippedReasons.missingDerivative} oversized PDF without confirmed derivative</li>
                    )}
                  </ul>
                </div>
              )}
            </div>

            {/* Concurrency Adjustment */}
            {preview.retryableCount > 0 && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="retry-concurrency" className="font-medium text-[var(--text-primary)]">
                    Worker Concurrency (≤ {selectedRun.concurrency}):
                  </label>
                  <input
                    id="retry-concurrency"
                    type="number"
                    min={1}
                    max={selectedRun.concurrency}
                    value={concurrency}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (!Number.isNaN(val)) setConcurrency(val);
                    }}
                    className="w-20 px-2 py-1 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] font-mono text-right"
                  />
                </div>
                <span className="text-xs text-[var(--text-secondary)]">
                  You can lower concurrency to reduce provider pressure and capacity overload (e.g. 503 / 429).
                </span>
                <div className="flex items-center justify-between pt-1">
                  <label htmlFor="retry-max-output-tokens" className="font-medium text-[var(--text-primary)]">
                    Max Output Tokens override:
                  </label>
                  <input
                    id="retry-max-output-tokens"
                    type="number"
                    min={128}
                    step={128}
                    placeholder="Keep run setting"
                    value={maxTokensInput}
                    onChange={(e) => setMaxTokensInput(e.target.value)}
                    className="w-28 px-2 py-1 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] font-mono text-right"
                  />
                </div>
              </div>
            )}

            {/* Cost Preview */}
            {preview.retryableCount > 0 && (
              <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Expected cost:</span>
                  <strong className="font-mono text-[var(--text-primary)]">
                    ${preview.estimatedCostUsd.toFixed(4)} USD
                  </strong>
                </div>
                {showWorstCase && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Worst-case cost (2-segment):</span>
                    <strong className="font-mono text-[var(--text-primary)]">
                      ${preview.worstCaseCostUsd.toFixed(4)} USD
                    </strong>
                  </div>
                )}
                <div className="flex justify-between text-xs text-[var(--text-secondary)] pt-1 border-t border-[var(--border-default)]">
                  <span>Est. tokens (in / out):</span>
                  <span className="font-mono">
                    {preview.estimatedInputTokens.toLocaleString('en-US')} / {preview.estimatedOutputTokens.toLocaleString('en-US')}
                  </span>
                </div>
                <div className="text-xs text-[var(--text-secondary)] italic">
                  Cost source: {preview.estimateSourceLabel}
                </div>
              </div>
            )}
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
          <button
            type="button"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
            className={themeTokens.classes.buttonSecondary}
          >
            Cancel
          </button>
          <button
            type="button"
            id="btn-confirm-retry"
            disabled={!canConfirm}
            onClick={() => void handleConfirm()}
            className={themeTokens.classes.buttonPrimary}
          >
            {submitting
              ? 'Queueing retry…'
              : preview && preview.retryableCount > 0
              ? `Confirm retry (${preview.retryableCount} jobs)`
              : 'No retryable jobs'}
          </button>
        </div>
      </div>
    </div>
  );
}
