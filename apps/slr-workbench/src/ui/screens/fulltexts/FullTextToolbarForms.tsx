'use client';

import React from 'react';
import { Button } from '@/ui/components/Button';
import type { BulkFolderMatchSummaryUiDto } from '@/ui/types';
import { BulkFolderFormSection } from './BulkFolderFormSection';
import { UnpaywallFormSection, type BatchUnpaywallProgress } from './UnpaywallFormSection';

export function FullTextToolbarForms({
  showBulkFolder,
  showUnpaywall,
  folderPath,
  unpaywallEnabled,
  unpaywallEmail,
  lastBulkSummary,
  busy,
  batchProgress,
  reextractProgress,
  onChangeFolderPath,
  onChangeUnpaywallEnabled,
  onChangeUnpaywallEmail,
  onSubmitBulkFolder,
  onAcceptProposals,
  onAcceptSingleProposal,
  onSubmitUnpaywall,
  onRunBatchUnpaywall,
  onCancelBatchUnpaywall,
  onSelectRecord,
}: {
  readonly showBulkFolder: boolean;
  readonly showUnpaywall: boolean;
  readonly folderPath: string;
  readonly unpaywallEnabled: boolean;
  readonly unpaywallEmail: string;
  readonly lastBulkSummary: BulkFolderMatchSummaryUiDto | null;
  readonly busy: boolean;
  readonly batchProgress?: BatchUnpaywallProgress | null;
  readonly reextractProgress?: {
    readonly running: boolean;
    readonly done: number;
    readonly total: number;
    readonly reextractedCount: number;
    readonly skippedCount: number;
    readonly failedCount: number;
    readonly failures: ReadonlyArray<{ readonly fileId: string; readonly recordId: string; readonly fileName: string; readonly reason: string }>;
  } | null;
  readonly onChangeFolderPath: (val: string) => void;
  readonly onChangeUnpaywallEnabled: (val: boolean) => void;
  readonly onChangeUnpaywallEmail: (val: string) => void;
  readonly onSubmitBulkFolder: (e: React.FormEvent) => void;
  readonly onAcceptProposals: (methodFilter: 'ALL' | 'DOI' | 'TITLE_SIMILARITY') => void;
  readonly onAcceptSingleProposal?: (proposal: { fileName: string; recordId: string; matchedBy?: string }) => void;
  readonly onSubmitUnpaywall: (e: React.FormEvent) => void;
  readonly onRunBatchUnpaywall: () => void;
  readonly onCancelBatchUnpaywall?: () => void;
  readonly onSelectRecord?: (recordId: string) => void;
}): React.ReactElement | null {
  const reextractBanner = reextractProgress ? (
    <div data-testid="reextract-v2-progress" className="px-3 py-2 bg-subtle border-b border-default text-xs flex flex-col gap-1 shrink-0">
      <div className="font-mono text-primary">
        {reextractProgress.running
          ? `Re-extracting: ${reextractProgress.done} / ${reextractProgress.total} PDFs…`
          : `Re-extracted ${reextractProgress.reextractedCount + reextractProgress.skippedCount} PDFs (${reextractProgress.reextractedCount} processed, ${reextractProgress.skippedCount} skipped); ${reextractProgress.failedCount} failed`}
      </div>
      {reextractProgress.failures.length > 0 && (
        <ul data-testid="reextract-v2-failures" className="text-xs font-mono text-status-exclude-fg space-y-0.5 max-h-24 overflow-y-auto">
          {reextractProgress.failures.map((f) => (
            <li key={f.fileId}>
              {onSelectRecord ? (
                <button type="button" onClick={() => onSelectRecord(f.recordId)} className="text-left font-mono underline hover:text-primary cursor-pointer">
                  Record #{f.recordId.slice(-8)} ({f.fileName}): {f.reason}
                </button>
              ) : (
                <>Record #{f.recordId.slice(-8)} ({f.fileName}): {f.reason}</>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  ) : null;

  if (showBulkFolder) {
    return (
      <>
        {reextractBanner}
        <BulkFolderFormSection
          folderPath={folderPath}
          lastBulkSummary={lastBulkSummary}
          busy={busy}
          onChangeFolderPath={onChangeFolderPath}
          onSubmitBulkFolder={onSubmitBulkFolder}
          onAcceptProposals={onAcceptProposals}
          onAcceptSingleProposal={onAcceptSingleProposal}
        />
      </>
    );
  }

  if (showUnpaywall) {
    return (
      <>
        {reextractBanner}
        <UnpaywallFormSection
          unpaywallEnabled={unpaywallEnabled}
          unpaywallEmail={unpaywallEmail}
          busy={busy}
          batchProgress={batchProgress}
          onChangeUnpaywallEnabled={onChangeUnpaywallEnabled}
          onChangeUnpaywallEmail={onChangeUnpaywallEmail}
          onSubmitUnpaywall={onSubmitUnpaywall}
          onRunBatchUnpaywall={onRunBatchUnpaywall}
          onCancelBatchUnpaywall={onCancelBatchUnpaywall}
        />
      </>
    );
  }

  return (
    <>
      {reextractBanner}
      {batchProgress?.running && (
        <div className="px-3 py-2 bg-subtle border-b border-default text-xs flex items-center justify-between gap-3 font-mono text-primary shrink-0">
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
    </>
  );
}
