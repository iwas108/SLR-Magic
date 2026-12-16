'use client';

import React, { useRef } from 'react';
import { FileCheck2, RefreshCw, X } from 'lucide-react';
import type { LocalPdfMatchStatus } from '@/domain/reporting/local-pdf-matcher';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import {
  ingestLocalPdfFiles,
  unbindLocalPdfRecord,
  type LocalPdfEntry,
} from '@/ui/lib/local-pdf-store';

function getStatusBadge(status: LocalPdfMatchStatus): { label: string; className: string } {
  switch (status) {
    case 'SHA256_VERIFIED':
      return {
        label: 'SHA-256 verified',
        className: 'border-[var(--status-include-border)] bg-[var(--status-include-bg)] text-[var(--status-include-text)]',
      };
    case 'FILENAME_MATCH':
      return {
        label: 'Filename match',
        className: 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]',
      };
    case 'SHA256_MISMATCH':
      return {
        label: 'SHA-256 mismatch — page numbers may shift',
        className: 'border-[var(--status-review-border)] bg-[var(--status-review-bg)] text-[var(--status-review-text)]',
      };
    default:
      return {
        label: 'Manual link',
        className: 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
      };
  }
}

export interface LocalPdfStatusBarProps {
  readonly recordId: string;
  readonly entry: LocalPdfEntry;
}

export function LocalPdfStatusBar({ recordId, entry }: LocalPdfStatusBarProps): React.ReactElement {
  const replaceRef = useRef<HTMLInputElement | null>(null);
  const badge = getStatusBadge(entry.matchStatus);

  return (
    <div
      data-testid="local-pdf-status-bar"
      className="px-3 py-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <FileCheck2 className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
        <span className="font-mono font-medium text-[var(--text-primary)] truncate max-w-[260px]" title={entry.fileName}>
          {entry.fileName}
        </span>
        <Badge variant="outline" className={`text-xs ${badge.className}`}>
          {badge.label}
        </Badge>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <input
          ref={replaceRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void ingestLocalPdfFiles(e.target.files, { explicitRecordId: recordId });
              e.target.value = '';
            }
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => replaceRef.current?.click()}
          className="h-6 px-2 text-xs gap-1"
        >
          <RefreshCw className="h-3 w-3" />
          <span>Replace PDF</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => unbindLocalPdfRecord(recordId)}
          aria-label="Unload local PDF"
          className="h-6 px-2 text-xs gap-1 text-[var(--text-secondary)]"
        >
          <X className="h-3 w-3" />
          <span>Unload</span>
        </Button>
      </div>
    </div>
  );
}
