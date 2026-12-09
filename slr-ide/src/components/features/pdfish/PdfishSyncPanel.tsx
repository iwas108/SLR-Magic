'use client';

import React from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FileDown,
  SearchCheck,
  Send,
} from 'lucide-react';
import { usePdfish } from '@/hooks/usePdfish';
import type { PdfishQueueSyncMode, PdfishScope } from '@/lib/pdfish/pdfish-grouping';
import { PdfishConnectionBar } from './PdfishConnectionBar';
import { PdfishImportDrawer } from './PdfishImportDrawer';

interface PdfishSyncPanelProps {
  readonly projectId: string;
  readonly formatBytes: (bytes: number) => string;
  readonly showToast: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
  readonly onImported?: () => void;
}

export function PdfishSyncPanel({
  projectId,
  formatBytes,
  showToast,
  onImported,
}: PdfishSyncPanelProps) {
  const {
    config,
    scope,
    setScope,
    syncMode,
    setSyncMode,
    folderId,
    setFolderId,
    testing,
    testResult,
    testConnection,
    pushing,
    pushResult,
    pushQueue,
    downloadCsvUrl,
    querying,
    queryResult,
    isDrawerOpen,
    setIsDrawerOpen,
    queryCandidates,
    importing,
    importProgress,
    importFromPdfish,
    cancelImport,
  } = usePdfish({
    projectId,
    onToast: showToast,
    onImported,
  });

  const cleanBase = config.baseUrl.trim().replace(/\/+$/, '');
  const batchOpenUrl =
    cleanBase && pushResult?.batchId
      ? `${cleanBase}/?batch_id=${encodeURIComponent(pushResult.batchId)}`
      : cleanBase;

  return (
    <div className="p-4 border-b border-border/60 bg-secondary/15 space-y-3 shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-foreground">
            PDF Retrieval Assistant (PDFish)
          </h4>
          <p className="text-[11px] text-muted-foreground">
            Push missing-PDF DOIs to your standalone PDFish server, perform authorized retrieval there, and import verified PDFs back into SLR-IDE.
          </p>
        </div>
      </div>

      <PdfishConnectionBar
        enabled={config.enabled}
        baseUrl={config.baseUrl}
        batchId={config.batchId}
        folderId={folderId}
        onFolderIdChange={setFolderId}
        testing={testing}
        testResult={testResult}
        onTestConnection={testConnection}
      />

      {!config.enabled ? (
        <div className="p-3 rounded-lg border border-border bg-background/70 text-[11px] text-muted-foreground">
          PDFish integration is currently disabled. Enable it in{' '}
          <span className="font-semibold text-foreground">Settings → PDF Retrieval (PDFish)</span> to push queues or import PDFs.
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-semibold text-muted-foreground">Scope:</label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as PdfishScope)}
                className="bg-secondary border border-border rounded-md px-2 py-1 text-[11px] font-semibold text-foreground focus:outline-none focus:border-primary"
              >
                <option value="stage1_included">Stage 1+ Included (Missing PDF)</option>
                <option value="missing">All Non-Duplicate (Missing PDF)</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-semibold text-muted-foreground">Sync Mode:</label>
              <select
                value={syncMode}
                onChange={(e) => setSyncMode(e.target.value as PdfishQueueSyncMode)}
                className="bg-secondary border border-border rounded-md px-2 py-1 text-[11px] font-semibold text-foreground focus:outline-none focus:border-primary"
              >
                <option value="replace_sought">Replace pending queue (keep existing PDFs)</option>
                <option value="merge">Merge into existing batch</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={pushQueue}
              disabled={!projectId || pushing}
              className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/95 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
            >
              <Send className="w-3.5 h-3.5" />
              {pushing ? 'Pushing Queue...' : 'Push Queue to PDFish'}
            </button>

            <a
              href={downloadCsvUrl}
              download
              className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-secondary text-[11px] font-semibold text-foreground inline-flex items-center gap-1.5 transition-colors"
            >
              <FileDown className="w-3.5 h-3.5" />
              Download Queue CSV
            </a>

            <button
              type="button"
              onClick={queryCandidates}
              disabled={!projectId || querying}
              className="px-3 py-1.5 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/15 text-[11px] font-bold text-primary inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <SearchCheck className="w-3.5 h-3.5" />
              {querying ? 'Checking PDFish...' : 'Check & Import from PDFish'}
            </button>
          </div>
        </div>
      )}

      {pushResult && (
        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] flex flex-wrap items-center justify-between gap-2">
          <div className="text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-bold">Queue pushed ({pushResult.batchId})</span>
            <span>Exported: {pushResult.exportableCount}</span>
            {pushResult.summary && (
              <>
                <span>Inserted: {pushResult.summary.insertedCount}</span>
                <span>Updated: {pushResult.summary.updatedCount}</span>
                <span>Preserved PDFs: {pushResult.summary.preservedExistingPdfCount}</span>
              </>
            )}
            {pushResult.missingDoiPendingCount > 0 && (
              <span>Skipped (no valid DOI): {pushResult.missingDoiPendingCount}</span>
            )}
          </div>
          {batchOpenUrl && (
            <a
              href={batchOpenUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300 hover:underline"
            >
              <ExternalLink className="w-3 h-3" />
              Open Batch in PDFish
            </a>
          )}
        </div>
      )}

      <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-[11px] flex items-start gap-2">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <span>
          Use PDFish only for open-access works or content covered by your authorized institutional access. Prefer Match Cache, manual downloads, or publisher TDM APIs first, respect publisher Terms of Service and library license limits, cancel immediately if rate-limited or challenged, and review{' '}
          <code className="font-mono">RESPONSIBLE_USE.md</code>.
        </span>
      </div>

      <PdfishImportDrawer
        isOpen={isDrawerOpen}
        queryState={queryResult}
        importing={importing}
        importProgress={importProgress}
        formatBytes={formatBytes}
        onClose={() => setIsDrawerOpen(false)}
        onImport={importFromPdfish}
        onCancelImport={cancelImport}
      />
    </div>
  );
}
