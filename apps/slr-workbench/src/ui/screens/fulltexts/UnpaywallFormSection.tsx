'use client';

import React from 'react';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';

export interface BatchUnpaywallProgress {
  readonly running: boolean;
  readonly cancelling?: boolean;
  readonly done: number;
  readonly total: number;
  readonly summary?: { readonly success: number; readonly paywalled: number; readonly notFound: number; readonly error: number } | null;
}

export function UnpaywallFormSection({
  unpaywallEnabled,
  unpaywallEmail,
  busy,
  batchProgress,
  onChangeUnpaywallEnabled,
  onChangeUnpaywallEmail,
  onSubmitUnpaywall,
  onRunBatchUnpaywall,
  onCancelBatchUnpaywall,
}: {
  readonly unpaywallEnabled: boolean;
  readonly unpaywallEmail: string;
  readonly busy: boolean;
  readonly batchProgress?: BatchUnpaywallProgress | null;
  readonly onChangeUnpaywallEnabled: (val: boolean) => void;
  readonly onChangeUnpaywallEmail: (val: string) => void;
  readonly onSubmitUnpaywall: (e: React.FormEvent) => void;
  readonly onRunBatchUnpaywall: () => void;
  readonly onCancelBatchUnpaywall?: () => void;
}): React.ReactElement {
  return (
    <div className="p-4 bg-subtle border-b border-default flex flex-col gap-2 shrink-0">
      <form onSubmit={onSubmitUnpaywall} className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-[280px]">
          <label className="inline-flex items-center gap-1.5 text-xs text-primary cursor-pointer select-none">
            <input
              type="checkbox"
              checked={unpaywallEnabled}
              onChange={(e) => onChangeUnpaywallEnabled(e.target.checked)}
              className="rounded"
            />
            <span>Enable OA</span>
          </label>
          <Input
            type="email"
            aria-label="Unpaywall Contact Email"
            value={unpaywallEmail}
            onChange={(e) => onChangeUnpaywallEmail(e.target.value)}
            placeholder="Researcher email for Unpaywall API..."
            className="h-8 text-xs bg-surface flex-1"
          />
          <Button size="sm" type="submit" disabled={busy} className="text-xs h-8">
            Save Config
          </Button>
          <Button
            size="sm"
            variant="outline"
            type="button"
            disabled={busy || !unpaywallEnabled || Boolean(batchProgress?.running)}
            onClick={onRunBatchUnpaywall}
            className="text-xs h-8"
          >
            Run Batch Unpaywall Lookup
          </Button>
        </div>
      </form>

      {batchProgress?.running && (
        <div className="flex items-center justify-between gap-3 text-xs font-mono text-primary pt-1">
          <span>
            Running batch Unpaywall: {batchProgress.done} / {batchProgress.total}
            {batchProgress.summary && ` (${batchProgress.summary.success} ok, ${batchProgress.summary.paywalled} paywalled, ${batchProgress.summary.notFound} 404, ${batchProgress.summary.error} err)`}
          </span>
          {onCancelBatchUnpaywall && (
            <Button size="sm" variant="outline" type="button" onClick={onCancelBatchUnpaywall} disabled={Boolean(batchProgress?.cancelling)} className="h-6 text-xs">
              {batchProgress?.cancelling ? 'Cancelling...' : 'Cancel'}
            </Button>
          )}
        </div>
      )}

      {!batchProgress?.running && batchProgress?.summary && (
        <div className="text-xs font-mono text-muted pt-1">
          Batch result: {batchProgress.summary.success} success, {batchProgress.summary.paywalled} paywalled, {batchProgress.summary.notFound} not found, {batchProgress.summary.error} error.
        </div>
      )}
    </div>
  );
}
