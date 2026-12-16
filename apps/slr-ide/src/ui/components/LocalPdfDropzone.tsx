'use client';

import React, { useRef, useState } from 'react';
import { FileUp, FolderOpen } from 'lucide-react';
import type { ExpectedRecordPdfEntry } from '@/domain/reporting/local-pdf-matcher';
import { Button } from '@/ui/components/Button';
import {
  ingestLocalPdfFiles,
  openLocalPdfLibraryDrawer,
  useLocalPdfLibrary,
} from '@/ui/lib/local-pdf-store';
import type { PdfHighlightSpan } from './pdf-viewer-types';

export interface LocalPdfDropzoneProps {
  readonly recordId: string;
  readonly expectedEntry: ExpectedRecordPdfEntry | null;
  readonly pendingHighlight?: PdfHighlightSpan | null;
}

export function LocalPdfDropzone({
  recordId,
  expectedEntry,
  pendingHighlight,
}: LocalPdfDropzoneProps): React.ReactElement {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const { lastError } = useLocalPdfLibrary();
  const expectedFile = expectedEntry?.expectedFiles[0] ?? null;

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      await ingestLocalPdfFiles(files, { explicitRecordId: recordId });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div
      data-testid="local-pdf-dropzone"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        void handleFiles(e.dataTransfer.files);
      }}
      className={`p-6 rounded border-2 border-dashed transition-colors flex flex-col items-center text-center gap-3 ${
        dragActive
          ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]'
          : 'border-[var(--border-default)] bg-[var(--bg-subtle)]'
      }`}
    >
      <FileUp className="h-7 w-7 text-[var(--text-secondary)]" />
      <div className="space-y-1 max-w-md">
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          Load a local PDF for this record
        </p>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          Files stay in browser memory on this device and are cleared when you close this tab.
        </p>
      </div>

      {expectedFile && (
        <div
          data-testid="local-pdf-expected-meta"
          className="px-3 py-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)] font-mono"
        >
          Expected: <span className="text-[var(--text-primary)] font-medium">{expectedFile.fileName}</span>
          {expectedFile.fileSha256 ? ` · sha256:${expectedFile.fileSha256.slice(0, 12)}` : ''}
        </div>
      )}

      {pendingHighlight?.quote && (
        <div
          data-testid="local-pdf-pending-quote"
          className="w-full max-w-lg text-left p-2.5 rounded border border-[var(--status-review-border)] bg-[var(--status-review-bg)] text-xs text-[var(--status-review-text)] space-y-1"
        >
          <div className="font-semibold">
            Target quote{pendingHighlight.pageNumber > 0 ? ` (p. ${pendingHighlight.pageNumber})` : ''}:
          </div>
          <p className="italic">&ldquo;{pendingHighlight.quote}&rdquo;</p>
        </div>
      )}

      {lastError && (
        <div
          role="alert"
          className="text-xs text-[var(--status-error-text)] bg-[var(--status-error-bg)] border border-[var(--status-error-border)] rounded px-2.5 py-1"
        >
          {lastError}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        data-testid="local-pdf-record-input"
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />

      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        <Button
          type="button"
          size="sm"
          variant="default"
          disabled={busy}
          data-testid="local-pdf-load-btn"
          onClick={() => inputRef.current?.click()}
          className="h-8 text-xs gap-1.5"
        >
          <FileUp className="h-3.5 w-3.5" />
          <span>{busy ? 'Loading PDF...' : 'Load PDF for this record'}</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="local-pdf-open-library-btn"
          onClick={openLocalPdfLibraryDrawer}
          className="h-8 text-xs gap-1.5"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>Open Local PDF Library</span>
        </Button>
      </div>
    </div>
  );
}
