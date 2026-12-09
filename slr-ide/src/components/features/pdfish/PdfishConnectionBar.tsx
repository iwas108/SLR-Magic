'use client';

import React from 'react';
import { ExternalLink, RefreshCw, CheckCircle2, XCircle } from 'lucide-react';
import {
  formatPdfishStatusChip,
  validatePdfishBaseUrl,
  type PdfishConnectionTestOutcome,
} from '@/lib/pdfish/pdfish-grouping';
import { validatePdfishFolderId } from '@/lib/pdfish/pdfish-csv';

interface PdfishConnectionBarProps {
  readonly enabled: boolean;
  readonly baseUrl: string;
  readonly batchId: string;
  readonly folderId: string;
  readonly onFolderIdChange: (value: string) => void;
  readonly testing: boolean;
  readonly testResult: PdfishConnectionTestOutcome | null;
  readonly onTestConnection: () => void;
}

export function PdfishConnectionBar({
  enabled,
  baseUrl,
  batchId,
  folderId,
  onFolderIdChange,
  testing,
  testResult,
  onTestConnection,
}: PdfishConnectionBarProps) {
  const chipLabel = formatPdfishStatusChip(enabled, baseUrl);
  const urlCheck = validatePdfishBaseUrl(baseUrl);
  const folderCheck = validatePdfishFolderId(folderId);

  const cleanBase = urlCheck.ok ? urlCheck.url : '';
  const openHref = cleanBase
    ? batchId
      ? `${cleanBase}/?batch_id=${encodeURIComponent(batchId)}`
      : cleanBase
    : '';

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
            !enabled
              ? 'bg-muted/60 text-muted-foreground border-border'
              : urlCheck.ok
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
          }`}
        >
          {chipLabel}
        </span>

        <div className="flex items-center gap-1.5">
          <label className="text-[11px] font-semibold text-muted-foreground">Folder ID:</label>
          <input
            type="text"
            value={folderId}
            onChange={(e) => onFolderIdChange(e.target.value)}
            placeholder="project_folder_id"
            className={`w-44 bg-secondary border rounded-md px-2 py-1 text-[11px] font-mono text-foreground focus:outline-none ${
              folderCheck.ok ? 'border-border focus:border-primary' : 'border-destructive focus:border-destructive'
            }`}
            title={folderCheck.ok ? 'PDFish unique folder identifier' : folderCheck.error}
          />
        </div>

        {testResult && (
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-medium ${
              testResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'
            }`}
          >
            {testResult.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
            {testResult.message}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onTestConnection}
          disabled={!enabled || testing}
          className="px-2.5 py-1 rounded-md border border-border bg-background hover:bg-secondary text-[11px] font-semibold text-foreground inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          <RefreshCw className={`w-3 h-3 ${testing ? 'animate-spin' : ''}`} />
          Test Connection
        </button>

        {openHref && (
          <a
            href={openHref}
            target="_blank"
            rel="noopener noreferrer"
            className="px-2.5 py-1 rounded-md border border-border bg-background hover:bg-secondary text-[11px] font-semibold text-primary inline-flex items-center gap-1.5 transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
            Open PDFish
          </a>
        )}
      </div>
    </div>
  );
}
