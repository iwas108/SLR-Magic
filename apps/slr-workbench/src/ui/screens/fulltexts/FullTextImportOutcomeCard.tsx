'use client';

import React from 'react';
import { FolderCheck } from 'lucide-react';
import { Button } from '@/ui/components/Button';

export interface AcceptOutcome {
  readonly acceptedCount: number;
  readonly duplicateCount: number;
  readonly failedChecksCount?: number;
  readonly failedChecks?: ReadonlyArray<{
    readonly fileName: string;
    readonly recordId?: string;
    readonly reason: string;
  }>;
}

export interface FullTextImportOutcomeCardProps {
  readonly outcome: AcceptOutcome;
  readonly onClose: () => void;
  readonly onNavigateToProgress?: () => void;
  readonly onRescan: () => void;
}

export function FullTextImportOutcomeCard({
  outcome,
  onClose,
  onNavigateToProgress,
  onRescan,
}: FullTextImportOutcomeCardProps): React.ReactElement {
  return (
    <div
      data-testid="import-acceptance-summary"
      className="border border-[var(--status-include-border)] bg-[var(--status-include-bg)]/20 rounded p-3 text-xs flex flex-col gap-2"
    >
      <div className="flex items-center gap-2 font-semibold text-[var(--status-include-text)]">
        <FolderCheck className="h-4 w-4" />
        <span>Attached {outcome.acceptedCount} full-text report(s)</span>
        {Boolean(outcome.failedChecksCount && outcome.failedChecksCount > 0) && (
          <span className="text-[var(--status-error-text)] font-normal">
            ({outcome.failedChecksCount} failed checks)
          </span>
        )}
      </div>
      {outcome.failedChecks && outcome.failedChecks.length > 0 && (
        <ul className="text-[11px] text-[var(--status-error-text)] space-y-0.5">
          {outcome.failedChecks.map((f, i) => (
            <li key={i}>
              {f.fileName}: {f.reason}
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2 pt-1 border-t border-[var(--status-include-border)]/50">
        {onNavigateToProgress && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              onClose();
              onNavigateToProgress();
            }}
            className="h-7 text-xs"
          >
            View Retrieval Progress
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={onRescan}
          className="h-7 text-xs"
        >
          Rescan folder
        </Button>
      </div>
    </div>
  );
}
