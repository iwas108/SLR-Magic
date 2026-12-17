'use client';

import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, RefreshCw } from 'lucide-react';
import { deriveDefaultPdfishFolderId } from '@/domain/fulltext/pdfish-csv';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/Card';
import { toast } from '@/ui/components/Sonner';
import { useRetrievalProgress } from './useRetrievalProgress';
import { MissingOnDiskTable } from './MissingOnDiskTable';
import { UnpaywallStatusChip } from './UnpaywallStatusChip';
import { AddPdfsDropdown } from './AddPdfsDropdown';
import { FullTextImportDrawer } from './FullTextImportDrawer';
import { RetrievalErrorsSection } from './RetrievalErrorsSection';
import { RetrievalQueueExportControls } from './RetrievalQueueExportControls';
import { RetrievalProgressBreakdowns } from './RetrievalProgressBreakdowns';

interface RetrievalProgressViewProps {
  readonly projectId: string | null;
  readonly projectName?: string | null;
  readonly configuredBatchId?: string | null;
  readonly onBackToWorkbench: (recordIdToSelect?: string) => void;
}

export function RetrievalProgressView({
  projectId,
  projectName,
  configuredBatchId,
  onBackToWorkbench,
}: RetrievalProgressViewProps): React.ReactElement {
  const {
    report, loading, error, unpaywallRunning, unpaywallSummary, unpaywallConfig,
    pdfishConfig, pushingToPdfish, pushResult, rescanRunningId, refresh,
    handleExportPdfishQueue, handlePushToPdfish, handleRescanRecord, handleBulkUnpaywall,
  } = useRetrievalProgress(projectId);

  const [importDrawerOpen, setImportDrawerOpen] = useState(false);
  const defaultFolderId = projectId
    ? deriveDefaultPdfishFolderId({ configuredBatchId, projectName, projectId })
    : 'slr_queue';

  if (loading && !report) {
    return <div className="flex items-center justify-center h-64 text-sm text-secondary">Loading retrieval progress...</div>;
  }
  if (error && !report) {
    return <div className="p-6 text-sm text-destructive">Error loading retrieval progress: {error}</div>;
  }
  if (!report) return <div className="p-6 text-sm text-secondary">No progress data available.</div>;

  return (
    <div className="flex flex-col gap-4 p-4 max-w-7xl mx-auto w-full">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div className="flex items-center gap-3">
            <Button size="sm" variant="outline" onClick={() => onBackToWorkbench()}>
              <ArrowLeft className="w-4 h-4 mr-1" />
              Full texts
            </Button>
            <div>
              <CardTitle className="text-base font-semibold">Retrieval Progress</CardTitle>
              <div className="text-xs text-muted">Headline numbers and daily pace consistent with PRISMA</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <UnpaywallStatusChip enabled={unpaywallConfig.enabled} email={unpaywallConfig.contactEmail} />
            <Badge variant="outline" className="text-xs font-medium bg-[var(--status-include-bg)] text-[var(--status-include-text)] border-[var(--status-include-border)]">
              <CheckCircle2 className="w-3 h-3 mr-1" />
              {report.readyForStage2Count} ready for Stage 2 (Stage 1 included + PDF + v2 text)
            </Badge>
            <Button size="sm" variant="ghost" onClick={refresh} title="Refresh progress">
              <RefreshCw className="w-4 h-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="pt-3 flex flex-wrap items-center justify-between gap-3 border-t">
          <RetrievalQueueExportControls
            report={report}
            pdfishConfig={pdfishConfig}
            defaultFolderId={defaultFolderId}
            pushingToPdfish={pushingToPdfish}
            pushResult={pushResult}
            onExportCsv={handleExportPdfishQueue}
            onPushToPdfish={handlePushToPdfish}
          />
          <div className="flex items-center gap-2">
            <AddPdfsDropdown
              onOpenImportDrawer={() => setImportDrawerOpen(true)}
              onUploadForSelectedRecord={() => {
                toast.info('Switching to workbench to select a record for upload...');
                onBackToWorkbench();
              }}
              onCheckUnpaywall={handleBulkUnpaywall}
              unpaywallEnabled={unpaywallConfig.enabled}
              unpaywallEmail={unpaywallConfig.contactEmail}
              unpaywallRunning={unpaywallRunning}
            />
          </div>
        </CardContent>
      </Card>

      {unpaywallSummary && (
        <div className="p-4 bg-muted rounded-md text-xs flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold">Unpaywall Pass Results:</span>
            {unpaywallSummary.message && <span className="text-amber-700 font-medium">{unpaywallSummary.message}</span>}
          </div>
          <div className="flex gap-4">
            <span className="text-[var(--status-include-text)] font-medium">Found & attached: {unpaywallSummary.foundAndAttached}</span>
            <span className="text-[var(--status-review-text)] font-medium">OA landing only: {unpaywallSummary.oaLandingOnly}</span>
            <span className="text-secondary font-medium">Closed: {unpaywallSummary.closed}</span>
            <span className="text-destructive font-medium">Errors: {unpaywallSummary.errors}</span>
          </div>
        </div>
      )}

      {Boolean(projectId && unpaywallSummary?.errorDetails) && (
        <RetrievalErrorsSection projectId={projectId!} errors={unpaywallSummary!.errorDetails!} />
      )}

      <RetrievalProgressBreakdowns report={report} />

      <MissingOnDiskTable
        missingFiles={report.missingOnDiskFiles}
        rescanRunningId={rescanRunningId}
        onReattach={(recordId) => onBackToWorkbench(recordId)}
        onRescan={handleRescanRecord}
      />

      <FullTextImportDrawer
        open={importDrawerOpen}
        onClose={() => setImportDrawerOpen(false)}
        projectId={projectId}
        onAttached={refresh}
        onNavigateToProgress={() => setImportDrawerOpen(false)}
      />
    </div>
  );
}
