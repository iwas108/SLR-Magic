'use client';

import React from 'react';
import { AlertCircle, Info } from 'lucide-react';
import { Drawer } from '@/ui/primitives/Drawer';
import { PdfishConnectionBar } from './PdfishConnectionBar';
import { PdfishCandidateList } from './PdfishCandidateList';
import { PdfishImportProgressCard } from './PdfishImportProgressCard';
import { usePdfishImport } from './usePdfishImport';

export interface PdfishImportDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly projectId: string | null;
  readonly onAttached?: () => void;
}

export function PdfishImportDrawer({
  open,
  onClose,
  projectId,
  onAttached,
}: PdfishImportDrawerProps): React.ReactElement {
  const {
    config,
    summary,
    loading,
    testing,
    testResult,
    error,
    selectedIds,
    importing,
    importProgress,
    fetchPreview,
    handleTestConnection,
    handleToggleSelectAll,
    handleToggleRecord,
    handleStartImport,
    handleCancelImport,
  } = usePdfishImport(open, projectId, onAttached);

  const readyItems = summary?.readyToAttach ?? [];
  const skippedItems = summary?.alreadyVerifiedOnDisk ?? [];
  const unavailableItems = summary?.unavailableInPdfish ?? [];

  return (
    <Drawer open={open} title="Import PDFs from PDFish Service (LAN)" onClose={onClose}>
      <div className="flex flex-col gap-5 p-1">
        <PdfishConnectionBar
          config={config}
          testing={testing}
          loading={loading}
          importing={importing}
          testResult={testResult}
          onTestConnection={handleTestConnection}
          onRefresh={fetchPreview}
        />

        <div className="flex items-start gap-2 p-3.5 rounded bg-[var(--surface-subtle)] border border-[var(--border-default)] text-xs text-secondary">
          <Info className="h-4 w-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
          <p>
            <strong>Double-check verification guarantee:</strong> All PDFs retrieved from PDFish are
            automatically evaluated through SLR Magic’s verification checks. Records with already-verified files on disk are skipped to maintain single 100% verified files.
          </p>
        </div>

        {error && (
          <div className="p-3.5 rounded bg-[var(--status-exclude-bg)] text-[var(--status-exclude-text)] border border-[var(--status-exclude-border)] text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {importProgress && (
          <PdfishImportProgressCard
            importProgress={importProgress}
            importing={importing}
            onCancel={handleCancelImport}
          />
        )}

        {summary && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-4 rounded border border-default bg-surface">
              <div className="text-lg font-bold text-[var(--status-include-text)]">{readyItems.length}</div>
              <div className="text-xs text-secondary">Ready to Retrieve</div>
            </div>
            <div className="p-4 rounded border border-default bg-surface">
              <div className="text-lg font-bold text-muted">{skippedItems.length}</div>
              <div className="text-xs text-secondary">Already Verified (Skipped)</div>
            </div>
            <div className="p-4 rounded border border-default bg-surface">
              <div className="text-lg font-bold text-[var(--status-exclude-text)]">{unavailableItems.length}</div>
              <div className="text-xs text-secondary">Unavailable in PDFish</div>
            </div>
          </div>
        )}

        <PdfishCandidateList
          readyItems={readyItems}
          selectedIds={selectedIds}
          importing={importing}
          onToggleSelectAll={handleToggleSelectAll}
          onToggleRecord={handleToggleRecord}
          onStartImport={() => void handleStartImport()}
        />

        {readyItems.length === 0 && !loading && summary && (
          <div className="p-6 text-center text-xs text-muted">
            No candidates ready to retrieve from PDFish. All sought records either already have verified files or are not found in PDFish.
          </div>
        )}
      </div>
    </Drawer>
  );
}
