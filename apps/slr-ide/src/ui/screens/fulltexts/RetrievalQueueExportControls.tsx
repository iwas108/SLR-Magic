'use client';

import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Loader2, Send } from 'lucide-react';
import type { RetrievalProgressReport } from '@/domain/fulltext/retrieval-progress';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import type { PdfishConfigUiDto, PdfishQueuePushResultUiDto } from '@/ui/types';

export interface RetrievalQueueExportControlsProps {
  readonly report: RetrievalProgressReport;
  readonly pdfishConfig: PdfishConfigUiDto;
  readonly defaultFolderId: string;
  readonly pushingToPdfish: boolean;
  readonly pushResult: PdfishQueuePushResultUiDto | null;
  readonly onExportCsv: () => void;
  readonly onPushToPdfish: (uniqueFolderId: string, syncMode: 'replace_sought' | 'merge') => Promise<void>;
}

export function RetrievalQueueExportControls({
  report,
  pdfishConfig,
  defaultFolderId,
  pushingToPdfish,
  pushResult,
  onExportCsv,
  onPushToPdfish,
}: RetrievalQueueExportControlsProps): React.ReactElement {
  const [folderId, setFolderId] = useState(defaultFolderId);
  const [syncMode, setSyncMode] = useState<'replace_sought' | 'merge'>('replace_sought');

  useEffect(() => {
    setFolderId((prev) => (prev.trim() ? prev : defaultFolderId));
  }, [defaultFolderId]);

  const canPush = Boolean(
    pdfishConfig.enabled &&
      pdfishConfig.baseUrl.trim() &&
      folderId.trim() &&
      report.pdfishExportableCount > 0 &&
      !pushingToPdfish
  );

  return (
    <div className="flex flex-col gap-2 w-full md:w-auto">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={onExportCsv}
          disabled={report.pdfishExportableCount === 0}
          data-testid="export-pdfish-queue-btn"
        >
          <Download className="w-3.5 h-3.5 mr-1" />
          Export PDFish queue (CSV) ({report.pdfishExportableCount})
        </Button>

        {report.stillToRetrieveMissingDoiCount > 0 && (
          <span className="text-xs text-muted" data-testid="missing-doi-excluded-note">
            {report.stillToRetrieveMissingDoiCount} pending without valid DOI excluded
          </span>
        )}

        {pdfishConfig.enabled && (
          <div className="flex flex-wrap items-center gap-2 pl-2 border-l border-default">
            <Input
              type="text"
              aria-label="PDFish folder ID"
              data-testid="pdfish-folder-id-input"
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              placeholder="Folder ID"
              className="h-8 text-xs bg-surface w-40"
            />
            <select
              aria-label="PDFish sync mode"
              data-testid="pdfish-sync-mode-select"
              value={syncMode}
              onChange={(e) => setSyncMode(e.target.value as 'replace_sought' | 'merge')}
              className="h-8 text-xs rounded border border-default bg-surface px-2 text-primary"
            >
              <option value="replace_sought">Replace pending</option>
              <option value="merge">Merge</option>
            </select>
            <Button
              size="sm"
              variant="outline"
              disabled={!canPush}
              onClick={() => void onPushToPdfish(folderId.trim(), syncMode)}
              data-testid="send-to-pdfish-btn"
            >
              {pushingToPdfish ? (
                <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5 mr-1" />
              )}
              {pushingToPdfish ? 'Sending...' : 'Send to PDFish'}
            </Button>
          </div>
        )}
      </div>

      {pushResult && (
        <div
          data-testid="pdfish-push-result"
          className="flex flex-wrap items-center gap-2 text-xs px-2.5 py-1.5 rounded border border-default bg-subtle text-secondary"
        >
          <span>
            Sent <strong>{pushResult.exportedCount}</strong> record(s) to PDFish ({pushResult.batchId} ·{' '}
            {pushResult.summary.soughtReadyCount} sought ready
            {pushResult.summary.prunedStaleSoughtCount > 0
              ? `, ${pushResult.summary.prunedStaleSoughtCount} stale pruned`
              : ''}
            )
          </span>
          <a
            href={`${pushResult.baseUrl}${pushResult.batchUrl}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[var(--accent-primary)] underline font-medium"
          >
            <span>Open in PDFish</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}
    </div>
  );
}
