'use client';

import React, { useMemo, useState } from 'react';
import {
  formatPdfishRecordChip,
  type PdfishClassificationItem,
  type PdfishClassificationResult,
} from '@/lib/pdfish/pdfish-grouping';

type BucketTab = 'ready' | 'local' | 'unavailable';

interface PdfishCandidateListProps {
  readonly summary: PdfishClassificationResult;
  readonly selectedIds: ReadonlySet<string>;
  readonly allowOverwrite: boolean;
  readonly formatBytes: (bytes: number) => string;
  readonly onToggleId: (recordId: string) => void;
  readonly onSelectAll: (ids: readonly string[]) => void;
  readonly onDeselectAll: (ids: readonly string[]) => void;
}

export function PdfishCandidateList({
  summary,
  selectedIds,
  allowOverwrite,
  formatBytes,
  onToggleId,
  onSelectAll,
  onDeselectAll,
}: PdfishCandidateListProps) {
  const [tab, setTab] = useState<BucketTab>('ready');

  const items: ReadonlyArray<PdfishClassificationItem> = useMemo(() => {
    if (tab === 'ready') return summary.readyToImport;
    if (tab === 'local') return summary.alreadyLocal;
    return summary.unavailableInPdfish;
  }, [tab, summary]);

  const selectableTabIds = useMemo(() => {
    if (tab === 'ready') return summary.readyToImport.map((i) => i.recordId);
    if (tab === 'local' && allowOverwrite) {
      return summary.alreadyLocal
        .filter((i) => i.pdfishIsValid === true)
        .map((i) => i.recordId);
    }
    return [];
  }, [tab, allowOverwrite, summary]);

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('ready')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'ready'
                ? 'bg-primary text-primary-foreground'
                : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            Ready to Import ({summary.readyToImport.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('local')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'local'
                ? 'bg-primary text-primary-foreground'
                : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            Already Local ({summary.alreadyLocal.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('unavailable')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'unavailable'
                ? 'bg-primary text-primary-foreground'
                : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            Unavailable / Missing ({summary.unavailableInPdfish.length})
          </button>
        </div>

        {selectableTabIds.length > 0 && (
          <div className="flex items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => onSelectAll(selectableTabIds)}
              className="px-2 py-1 rounded border border-border bg-background hover:bg-secondary font-semibold text-foreground"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={() => onDeselectAll(selectableTabIds)}
              className="px-2 py-1 rounded border border-border bg-background hover:bg-secondary font-semibold text-muted-foreground"
            >
              Deselect All
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-border/50 border border-border/60 rounded-xl bg-background/60">
        {items.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            No records in this category.
          </div>
        ) : (
          items.map((item) => {
            const isSelectable =
              tab === 'ready' || (tab === 'local' && allowOverwrite && item.pdfishIsValid === true);
            const checked = selectedIds.has(item.recordId);
            const chip = item.pdfishStatus
              ? formatPdfishRecordChip({
                  isValid: Boolean(item.pdfishIsValid),
                  retrievalStatus: item.pdfishStatus,
                })
              : null;

            return (
              <div
                key={item.recordId}
                className="p-3 flex items-start gap-3 hover:bg-secondary/20 transition-colors"
              >
                {isSelectable && (
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleId(item.recordId)}
                    className="mt-1 rounded border-border text-primary focus:ring-primary w-4 h-4 cursor-pointer shrink-0"
                  />
                )}

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">
                      {item.recordId}
                    </span>
                    {item.recordDoi && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                        {item.recordDoi}
                      </span>
                    )}
                    {chip && (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          chip.variant === 'success'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : chip.variant === 'warning'
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : 'bg-destructive/15 text-destructive'
                        }`}
                      >
                        {chip.label}
                      </span>
                    )}
                  </div>

                  <p className="text-xs font-semibold text-foreground leading-snug">
                    {item.recordTitle || '(Untitled Paper)'}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                    {typeof item.pageCount === 'number' && item.pageCount > 0 && (
                      <span>{item.pageCount} pages</span>
                    )}
                    {typeof item.fileSizeBytes === 'number' && item.fileSizeBytes > 0 && (
                      <span>{formatBytes(item.fileSizeBytes)}</span>
                    )}
                    {typeof item.titleMatchScore === 'number' && (
                      <span>Title match: {Math.round(item.titleMatchScore)}%</span>
                    )}
                    {item.reason && (
                      <span className={tab === 'unavailable' ? 'text-destructive/90' : ''}>
                        {item.reason}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
