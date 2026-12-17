'use client';

import React from 'react';
import { MoreHorizontal, OctagonX } from 'lucide-react';
import type { RunRecord } from '@/domain/screening/types';
import { Button } from '@/ui/components/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/components/DropdownMenu';
import { isCancellableRunStatus, isResumableRunStatus } from './run-status-helpers';

export interface RunRowActionsProps {
  readonly run: RunRecord;
  readonly busy: boolean;
  readonly onOpenBatchMonitor: (runId: string) => void;
  readonly onRederive: (runId: string) => void;
  readonly onPause: (runId: string) => void;
  readonly onResume: (runId: string) => void;
  readonly onRequestCancel: (run: RunRecord) => void;
}

export function RunRowActions({
  run,
  busy,
  onOpenBatchMonitor,
  onRederive,
  onPause,
  onResume,
  onRequestCancel,
}: RunRowActionsProps): React.ReactElement {
  const canCancel = isCancellableRunStatus(run.status);
  const canPause = run.status === 'RUNNING';
  const canResume = isResumableRunStatus(run.status);

  return (
    <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
      {canCancel && (
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={busy}
          data-testid={`btn-row-cancel-${run.id}`}
          title={
            run.status === 'STOPPED_BUDGET'
              ? 'Cancel remaining queued jobs and close this budget-stopped run'
              : 'Stop and cancel remaining jobs in this run'
          }
          onClick={() => onRequestCancel(run)}
          className="h-7 px-2 text-xs gap-1"
          aria-label="Cancel run"
        >
          <OctagonX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Cancel</span>
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="h-7 w-7 p-0" aria-label="Run actions">
            <MoreHorizontal className="h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => onOpenBatchMonitor(run.id)}>
            Open Batch Monitor
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onRederive(run.id)}>
            Re-derive from stored responses
          </DropdownMenuItem>
          {canPause && (
            <DropdownMenuItem onClick={() => onPause(run.id)}>
              Pause run
            </DropdownMenuItem>
          )}
          {canResume && (
            <DropdownMenuItem onClick={() => onResume(run.id)}>
              Resume run
            </DropdownMenuItem>
          )}
          {canCancel && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-[var(--status-error-text)] focus:text-[var(--status-error-text)]"
                onClick={() => onRequestCancel(run)}
              >
                Cancel run
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
