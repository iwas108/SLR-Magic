'use client';

import React, { useRef } from 'react';
import { FileUp, FolderOpen, Trash2, X } from 'lucide-react';
import { formatBundleBytes } from '@/domain/reporting/bundle-progress';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import {
  bindLocalPdfToRecord,
  clearAllLocalPdfs,
  ingestLocalPdfFiles,
  removeLocalPdf,
  useLocalPdfLibrary,
} from '@/ui/lib/local-pdf-store';

export interface LocalPdfLibraryDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function LocalPdfLibraryDrawer({
  open,
  onClose,
}: LocalPdfLibraryDrawerProps): React.ReactElement | null {
  const multiInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const lib = useLocalPdfLibrary();

  if (!open) return null;

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await ingestLocalPdfFiles(files);
    if (multiInputRef.current) multiInputRef.current.value = '';
    if (folderInputRef.current) folderInputRef.current.value = '';
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Local PDF Library"
      data-testid="local-pdf-library-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[var(--bg-surface)] border-l border-[var(--border-default)] h-full overflow-y-auto p-5 flex flex-col gap-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Local PDF Library (Session Only)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Loaded in browser memory only ({formatBundleBytes(lib.totalBytes)}). Cleared on tab close.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close local PDF library">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <input
          ref={multiInputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          data-testid="local-pdf-library-multi-input"
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <input
          ref={folderInputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          {...({ webkitdirectory: '' } as Record<string, string>)}
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={() => multiInputRef.current?.click()}
            className="h-8 text-xs gap-1.5"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Select PDF files</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => folderInputRef.current?.click()}
            className="h-8 text-xs gap-1.5"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Select PDF folder</span>
          </Button>
          {lib.files.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="local-pdf-clear-all-btn"
              onClick={clearAllLocalPdfs}
              className="h-8 text-xs gap-1.5 ml-auto"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear all local PDFs</span>
            </Button>
          )}
        </div>

        {lib.ingesting && (
          <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs text-[var(--text-primary)] font-mono">
            Hashing {lib.ingesting.done + 1} / {lib.ingesting.total}: {lib.ingesting.currentFileName}
          </div>
        )}

        {lib.lastError && (
          <div role="alert" className="p-2.5 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-xs text-[var(--status-error-text)]">
            {lib.lastError}
          </div>
        )}

        {lib.warnings.map((w, i) => (
          <div key={i} className="p-2.5 rounded border border-[var(--status-review-border)] bg-[var(--status-review-bg)] text-xs text-[var(--status-review-text)]">
            {w}
          </div>
        ))}

        {lib.files.length === 0 ? (
          <div className="p-6 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-center text-xs text-[var(--text-secondary)]">
            No local PDFs loaded yet. Files are auto-matched to records by SHA-256 or filename, or can be assigned manually below.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {lib.files.map((f) => (
              <div
                key={f.id}
                data-testid={`local-pdf-item-${f.id}`}
                className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-medium text-[var(--text-primary)] truncate" title={f.fileName}>
                    {f.fileName}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge variant="outline" className="text-xs font-mono">
                      {f.matchStatus}
                    </Badge>
                    <button
                      type="button"
                      onClick={() => removeLocalPdf(f.id)}
                      aria-label={`Remove ${f.fileName}`}
                      className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="text-[var(--text-secondary)] font-mono">
                  {formatBundleBytes(f.sizeBytes)} · sha256:{f.sha256.slice(0, 12)}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[var(--text-secondary)] shrink-0">Record:</span>
                  <select
                    aria-label={`Assign record for ${f.fileName}`}
                    value={f.matchedRecordId ?? ''}
                    onChange={(e) => bindLocalPdfToRecord(f.id, e.target.value || null)}
                    className="h-7 flex-1 min-w-0 px-2 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)]"
                  >
                    <option value="">Unmatched (select record...)</option>
                    {lib.catalog.map((rec) => (
                      <option key={rec.recordId} value={rec.recordId}>
                        {rec.shortId} — {rec.title.slice(0, 60)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
