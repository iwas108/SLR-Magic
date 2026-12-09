'use client';

import React, { useEffect, useState } from 'react';
import { X, Download, StopCircle, AlertCircle } from 'lucide-react';
import type { PdfishImportProgress, PdfishQueryState } from '@/hooks/usePdfish';
import { PdfishCandidateList } from './PdfishCandidateList';

interface PdfishImportDrawerProps {
  readonly isOpen: boolean;
  readonly queryState: PdfishQueryState | null;
  readonly importing: boolean;
  readonly importProgress: PdfishImportProgress | null;
  readonly formatBytes: (bytes: number) => string;
  readonly onClose: () => void;
  readonly onImport: (paperIds: string[], overwrite: boolean) => void;
  readonly onCancelImport: () => void;
}

export function PdfishImportDrawer({
  isOpen,
  queryState,
  importing,
  importProgress,
  formatBytes,
  onClose,
  onImport,
  onCancelImport,
}: PdfishImportDrawerProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [allowOverwrite, setAllowOverwrite] = useState(false);

  useEffect(() => {
    if (queryState) {
      setSelectedIds(new Set(queryState.summary.readyToImport.map((item) => item.recordId)));
    } else {
      setSelectedIds(new Set());
    }
  }, [queryState]);

  if (!isOpen || !queryState) return null;

  const toggleId = (recordId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(recordId)) next.delete(recordId);
      else next.add(recordId);
      return next;
    });
  };

  const selectAll = (ids: readonly string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return next;
    });
  };

  const deselectAll = (ids: readonly string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
  };

  const pct =
    importProgress && importProgress.total > 0
      ? Math.round((importProgress.current / importProgress.total) * 100)
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-4xl h-[85vh] bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-secondary/30 shrink-0">
          <div>
            <h3 className="text-sm font-bold text-foreground">
              Import Verified PDFs from PDFish
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Scoped {queryState.totalScoped} paper(s) · Server: <span className="font-mono">{queryState.baseUrl}</span>
              {queryState.batchId ? ` · Batch: ${queryState.batchId}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-50"
            title="Close drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 p-5 flex flex-col gap-4">
          {importProgress && (
            <div className="p-3 rounded-xl bg-secondary/40 border border-border space-y-2 shrink-0">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>
                  {importing
                    ? `Importing ${importProgress.current} of ${importProgress.total} (${importProgress.lastPaperId || ''})...`
                    : `Import finished (${importProgress.current}/${importProgress.total})`}
                </span>
                <span className="font-mono text-[11px]">
                  Imported: {importProgress.importedCount} · Skipped: {importProgress.skippedCount} · Failed:{' '}
                  {importProgress.errorCount}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
              {importProgress.errors.length > 0 && (
                <div className="max-h-24 overflow-y-auto text-[11px] text-destructive space-y-0.5 pt-1">
                  {importProgress.errors.map((err, idx) => (
                    <div key={`${err.paperId}-${idx}`} className="flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        <span className="font-mono">{err.paperId}</span>: {err.reason}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <PdfishCandidateList
            summary={queryState.summary}
            selectedIds={selectedIds}
            allowOverwrite={allowOverwrite}
            formatBytes={formatBytes}
            onToggleId={toggleId}
            onSelectAll={selectAll}
            onDeselectAll={deselectAll}
          />
        </div>

        <div className="px-5 py-3.5 border-t border-border bg-secondary/20 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allowOverwrite}
              disabled={importing}
              onChange={(e) => setAllowOverwrite(e.target.checked)}
              className="rounded border-border text-primary focus:ring-primary w-3.5 h-3.5"
            />
            Overwrite existing local PDFs
          </label>

          <div className="flex items-center gap-2.5">
            {importing ? (
              <button
                type="button"
                onClick={onCancelImport}
                className="px-3.5 py-2 rounded-lg bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <StopCircle className="w-3.5 h-3.5" />
                Cancel Import
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg border border-border bg-background hover:bg-secondary text-xs font-semibold text-foreground"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => onImport(Array.from(selectedIds), allowOverwrite)}
                  disabled={selectedIds.size === 0}
                  className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/95 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                >
                  <Download className="w-3.5 h-3.5" />
                  Import Selected ({selectedIds.size})
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
