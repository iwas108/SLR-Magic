'use client';

import React from 'react';
import { Loader2, XCircle } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import type { DedupeScanProgressUi } from './useDuplicatesAsyncOps';

export interface DuplicatesScanProgressProps {
  readonly progress: DedupeScanProgressUi;
  readonly onCancel: () => void;
}

export function DuplicatesScanProgress({
  progress,
  onCancel,
}: DuplicatesScanProgressProps): React.ReactElement {
  const total = Math.max(1, progress.total);
  const done = Math.min(progress.done, total);
  const pct = Math.min(100, Math.round((done / total) * 100));

  return (
    <div className="p-3 bg-subtle border-b border-default flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 font-medium text-primary">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
          <span>
            {progress.cancelling
              ? 'Cancelling duplicate scan...'
              : 'Scanning records for duplicates in background worker...'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-muted">
            {done} / {total} records ({pct}%)
          </span>
          <span className="text-muted">&middot;</span>
          <span className="font-semibold text-primary">
            {progress.candidatesFound} candidate pair{progress.candidatesFound === 1 ? '' : 's'} found
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={progress.cancelling}
            onClick={onCancel}
            className="h-6 px-2 text-xs text-muted hover:text-danger ml-2"
          >
            <XCircle className="h-3 w-3 mr-1" />
            {progress.cancelling ? 'Cancelling' : 'Cancel'}
          </Button>
        </div>
      </div>

      <div className="w-full bg-surface rounded-full h-1.5 overflow-hidden border border-default">
        <div
          className="bg-accent h-1.5 transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
