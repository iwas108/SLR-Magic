'use client';

import React from 'react';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import type { BulkFolderMatchSummaryUiDto } from '@/ui/types';

export function BulkFolderFormSection({
  folderPath,
  lastBulkSummary,
  busy,
  onChangeFolderPath,
  onSubmitBulkFolder,
  onAcceptProposals,
  onAcceptSingleProposal,
}: {
  readonly folderPath: string;
  readonly lastBulkSummary: BulkFolderMatchSummaryUiDto | null;
  readonly busy: boolean;
  readonly onChangeFolderPath: (val: string) => void;
  readonly onSubmitBulkFolder: (e: React.FormEvent) => void;
  readonly onAcceptProposals: (methodFilter: 'ALL' | 'DOI' | 'TITLE_SIMILARITY') => void;
  readonly onAcceptSingleProposal?: (proposal: { fileName: string; recordId: string; matchedBy?: string }) => void;
}): React.ReactElement {
  const proposals = lastBulkSummary?.proposals ?? [];
  const validDoiCount = proposals.filter((p) => p.matchedBy !== 'TITLE_SIMILARITY' && !p.isDuplicate && !p.isAmbiguous && p.confidence !== 'LOW_CONFIDENCE').length;
  const validTitleCount = proposals.filter((p) => p.matchedBy === 'TITLE_SIMILARITY' && !p.isDuplicate && !p.isAmbiguous && p.confidence !== 'LOW_CONFIDENCE').length;
  const duplicateCount = lastBulkSummary?.duplicateCount ?? proposals.filter((p) => p.isDuplicate).length;
  const ambiguousCount = lastBulkSummary?.ambiguousCount ?? proposals.filter((p) => p.isAmbiguous).length;
  const lowConfCount = proposals.filter((p) => p.confidence === 'LOW_CONFIDENCE').length;

  return (
    <div className="p-4 bg-subtle border-b border-default flex flex-col gap-2 shrink-0">
      <form onSubmit={onSubmitBulkFolder} className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[280px]">
          <Input
            id="bulk-folder-input"
            aria-label="Bulk Local Folder Matching"
            type="text"
            value={folderPath}
            onChange={(e) => onChangeFolderPath(e.target.value)}
            placeholder="pdf_library (restricted to project folder)..."
            className="h-8 text-xs bg-surface flex-1"
          />
          <Button size="sm" type="submit" disabled={busy} className="text-xs h-8">
            Bulk Match Folder
          </Button>
        </div>
        {lastBulkSummary && (
          <span className="font-mono text-xs text-muted">
            Scanned {lastBulkSummary.totalScanned} file(s): {proposals.length} proposal(s).
          </span>
        )}
      </form>

      {proposals.length > 0 && (
        <div className="flex flex-col gap-2 pt-2 border-t border-default text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-secondary">
              Proposals: {validDoiCount} valid DOI, {validTitleCount} valid Title similarity, {duplicateCount} duplicate, {ambiguousCount} ambiguous, {lowConfCount} low confidence.
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" disabled={busy || validDoiCount === 0} onClick={() => onAcceptProposals('DOI')} className="h-7 text-xs">
                Accept All DOI Matches ({validDoiCount})
              </Button>
              <Button size="sm" disabled={busy || (validDoiCount + validTitleCount === 0)} onClick={() => onAcceptProposals('ALL')} className="h-7 text-xs">
                Accept All Valid Proposals ({validDoiCount + validTitleCount})
              </Button>
            </div>
          </div>

          <div className="max-h-40 overflow-y-auto border border-default rounded bg-surface p-1 flex flex-col gap-1">
            {proposals.map((p) => (
              <div key={p.proposalId} className="flex items-center justify-between gap-2 px-2 py-1 text-xs hover:bg-subtle rounded">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="font-mono text-muted truncate max-w-[180px]">{p.fileName}</span>
                  <span className="text-primary truncate flex-1">{p.recordTitle}</span>
                  <span className="font-mono text-muted shrink-0">({p.matchedBy})</span>
                  <span className={`px-1 py-0.5 rounded text-[10px] uppercase font-mono ${
                    p.isDuplicate ? 'bg-muted text-muted-fg' :
                    p.isAmbiguous ? 'bg-status-exclude-bg text-status-exclude-fg' :
                    p.confidence === 'LOW_CONFIDENCE' ? 'bg-status-review-bg text-status-review-fg' :
                    'bg-status-include-bg text-status-include-fg'
                  }`}>
                    {p.confidence}
                  </span>
                </div>
                {onAcceptSingleProposal && !p.isDuplicate && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => onAcceptSingleProposal({ fileName: p.fileName, recordId: p.recordId, matchedBy: p.matchedBy })}
                    className="h-6 text-[11px] px-2 shrink-0"
                  >
                    Accept
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
