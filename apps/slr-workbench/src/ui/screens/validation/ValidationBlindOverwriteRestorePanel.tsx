'use client';

import React, { useState } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import type { BlindOverwriteRestoreCandidate } from '@/domain/coding/restore-blind-overwrites';
import { Button } from '@/ui/components/Button';
import { formatEnumLabel } from '@/ui/lib/enum-labels';

interface DryRunPayload {
  readonly candidateCount: number;
  readonly candidates: readonly BlindOverwriteRestoreCandidate[];
}

interface ApplyPayload {
  readonly restoredCount: number;
}

export function ValidationBlindOverwriteRestorePanel({
  projectId,
  busy = false,
  onRestored,
}: {
  readonly projectId?: string;
  readonly busy?: boolean;
  readonly onRestored?: () => void;
}): React.ReactElement | null {
  const [localBusy, setLocalBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<DryRunPayload | null>(null);
  const [appliedCount, setAppliedCount] = useState<number | null>(null);

  if (!projectId) return null;

  const isWorking = busy || localBusy;

  const runAction = async (mode: 'dry_run' | 'apply') => {
    setLocalBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/validation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore_blind_overwritten_reviews', mode }),
      });
      const json = (await res.json().catch(() => ({}))) as DryRunPayload & ApplyPayload & { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to inspect or restore blind-overwritten reviews.');
        return;
      }
      if (mode === 'dry_run') {
        setAppliedCount(null);
        setPreview({ candidateCount: json.candidateCount, candidates: json.candidates ?? [] });
        return;
      }
      setAppliedCount(json.restoredCount ?? 0);
      setPreview(null);
      onRestored?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLocalBusy(false);
    }
  };

  return (
    <section
      aria-label="Restore full human reviews superseded by blind core checks"
      className="border border-default rounded p-4 bg-surface flex flex-col gap-3 shadow-xs text-xs"
      data-testid="restore-blind-overwrites-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-primary">
            Restore full human reviews superseded by blind core checks
          </h3>
          <p className="text-muted">
            Finds full human reviews superseded by a blind core-check row, inserts an append-only restored copy, and leaves the blind row and archived D38 snapshot intact.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isWorking}
          onClick={() => void runAction('dry_run')}
          className="gap-1.5 cursor-pointer text-xs shrink-0"
          data-testid="restore-blind-overwrites-preview-btn"
        >
          <Search className="h-3.5 w-3.5 text-muted" />
          Preview affected papers (dry run)
        </Button>
      </div>

      {error && (
        <div role="alert" className="p-2.5 rounded border border-status-error-border bg-status-error-bg text-status-error-text">
          <code data-identifier="true" className="font-sans">{error}</code>
        </div>
      )}

      {appliedCount !== null && (
        <div
          className="p-2.5 rounded border border-status-include-border bg-status-include-bg text-status-include-text"
          data-testid="restore-blind-overwrites-result"
        >
          Restored {appliedCount} full human review(s). Archived D38 snapshot and blind core rows remain intact.
        </div>
      )}

      {preview && preview.candidateCount === 0 && (
        <div className="p-2.5 rounded border border-default bg-subtle text-muted" data-testid="restore-blind-overwrites-empty">
          0 affected papers found. No full human review is currently superseded by a blind core check.
        </div>
      )}

      {preview && preview.candidateCount > 0 && (
        <div className="flex flex-col gap-2.5" data-testid="restore-blind-overwrites-preview">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse" data-testid="restore-blind-overwrites-preview-table">
              <thead>
                <tr className="border-b border-default text-muted">
                  <th className="py-1.5 px-2 font-semibold">Paper</th>
                  <th className="py-1.5 px-2 font-semibold">Full review to restore</th>
                  <th className="py-1.5 px-2 font-semibold">Superseding blind core row</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-default">
                {preview.candidates.map((c) => (
                  <tr key={c.recordId} data-testid={`restore-candidate-${c.recordId}`}>
                    <td className="py-1.5 px-2">
                      <code data-identifier="true" className="font-mono text-primary">{c.shortId}</code>{' '}
                      <span className="text-secondary">{c.title}</span>
                    </td>
                    <td className="py-1.5 px-2">
                      <code data-identifier="true" className="font-mono text-primary">{c.fullCodingId}</code>{' '}
                      <span className="text-muted">({c.fullCodingCreatedAt}, {formatEnumLabel(c.fullCodingStatus)})</span>
                    </td>
                    <td className="py-1.5 px-2">
                      <code data-identifier="true" className="font-mono text-primary">{c.blindCodingId}</code>{' '}
                      <span className="text-muted">({c.blindCodingCreatedAt})</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={isWorking}
              onClick={() => setPreview(null)}
              data-testid="restore-blind-overwrites-cancel-btn"
              className="text-xs cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={isWorking}
              onClick={() => void runAction('apply')}
              data-testid="restore-blind-overwrites-apply-btn"
              className="gap-1.5 text-xs cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Confirm restore ({preview.candidateCount})
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
