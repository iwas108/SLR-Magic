'use client';

import React from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { formatPdfishRecordChip } from '@/domain/fulltext/pdfish-grouping';
import type { PdfishCandidateItemUiDto } from '@/ui/types';

export interface PdfishCandidateListProps {
  readonly readyItems: ReadonlyArray<PdfishCandidateItemUiDto>;
  readonly selectedIds: Set<string>;
  readonly importing: boolean;
  readonly onToggleSelectAll: () => void;
  readonly onToggleRecord: (id: string) => void;
  readonly onStartImport: () => void;
}

export function PdfishCandidateList({
  readyItems,
  selectedIds,
  importing,
  onToggleSelectAll,
  onToggleRecord,
  onStartImport,
}: PdfishCandidateListProps): React.ReactElement {
  if (readyItems.length === 0) return <></>;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between pb-1 border-b border-default text-xs">
        <label className="flex items-center gap-2 font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={selectedIds.size === readyItems.length && readyItems.length > 0}
            onChange={onToggleSelectAll}
            disabled={importing}
          />
          <span>Select All ({selectedIds.size} of {readyItems.length})</span>
        </label>
        <Button
          size="sm"
          variant="default"
          disabled={selectedIds.size === 0 || importing}
          onClick={onStartImport}
          className="text-xs h-7 gap-1.5"
          data-testid="start-pdfish-import-btn"
        >
          {importing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          <span>Import {selectedIds.size} {selectedIds.size === 1 ? 'Record' : 'Records'}</span>
        </Button>
      </div>

      <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
        {readyItems.map((item: PdfishCandidateItemUiDto) => {
          const chip = item.pdfish ? formatPdfishRecordChip(item.pdfish) : null;
          return (
            <label
              key={item.recordId}
              className="flex items-start gap-2 p-2 rounded border border-default bg-surface hover:bg-subtle/50 cursor-pointer text-xs"
            >
              <input
                type="checkbox"
                checked={selectedIds.has(item.recordId)}
                onChange={() => onToggleRecord(item.recordId)}
                disabled={importing}
                className="mt-0.5"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-primary truncate">
                    {item.recordTitle ?? item.recordId}
                  </span>
                  {chip && (
                    <span
                      className={`px-1.5 py-0.2 rounded text-xs font-semibold ${
                        chip.badgeClass === 'success'
                          ? 'bg-[var(--status-include-bg)] text-[var(--status-include-text)]'
                          : 'bg-[var(--status-exclude-bg)] text-[var(--status-exclude-text)]'
                      }`}
                    >
                      {chip.label}
                    </span>
                  )}
                </div>
                <div className="text-xs text-muted flex gap-2">
                  <span>ID: {item.recordId.slice(-8)}</span>
                  {item.recordDoi && <span>DOI: {item.recordDoi}</span>}
                  {item.pdfish?.validityReason && <span>({item.pdfish.validityReason})</span>}
                </div>
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );
}
