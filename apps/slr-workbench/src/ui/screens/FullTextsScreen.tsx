'use client';

import React, { useMemo, useState } from 'react';
import { BarChart2, Download, PlayCircle, RefreshCw } from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { VirtualizedDataTable } from '@/ui/components/DataTable';
import { Input } from '@/ui/components/Input';
import { toast } from '@/ui/components/Sonner';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout, type BreadcrumbItem } from '@/ui/layout/ScreenLayout';
import type { FullTextQueueFilterUi } from '@/ui/types';
import { FullTextRecordFullView } from './fulltexts/FullTextRecordFullView';
import { FullTextToolbarForms } from './fulltexts/FullTextToolbarForms';
import { BatchPdfDropzoneBar } from './fulltexts/BatchPdfDropzoneBar';
import { RetrievalProgressView } from './fulltexts/RetrievalProgressView';
import { UnpaywallStatusChip } from './fulltexts/UnpaywallStatusChip';
import { AddPdfsDropdown } from './fulltexts/AddPdfsDropdown';
import { FullTextImportDrawer } from './fulltexts/FullTextImportDrawer';
import { OversizedPdfPrepDialog } from './fulltexts/OversizedPdfPrepDialog';
import { PdfishImportDrawer } from './fulltexts/PdfishImportDrawer';
import { createFullTextsColumns } from './fulltexts/fullTextsColumns';
import { useFullTextsWorkbench } from './fulltexts/useFullTextsWorkbench';

export function FullTextsScreen(props?: {
  readonly initialView?: string;
  readonly initialRecordId?: string | null;
}): React.ReactElement {
  const wb = useFullTextsWorkbench(props);
  const counts = wb.workbench?.prismaCounts;
  const [importDrawerOpen, setImportDrawerOpen] = useState(false);
  const [pdfishDrawerOpen, setPdfishDrawerOpen] = useState(false);
  const [oversizedDialogOpen, setOversizedDialogOpen] = useState(false);

  const columns = useMemo(
    () =>
      createFullTextsColumns({
        onSelectRecord: (id) => void wb.handleSelectRecord(id),
      }),
    [wb]
  );

  const breadcrumbs = useMemo(() => {
    if (wb.currentView === 'progress') {
      return [{ label: 'Full texts', href: '?screen=fulltexts', onClick: () => wb.setCurrentView('workbench') }, { label: 'Retrieval progress' }];
    }
    const isRecordOpen = Boolean(wb.selectedItem);
    const items: BreadcrumbItem[] = [{ label: 'Full texts', href: isRecordOpen ? '?screen=fulltexts' : undefined, onClick: isRecordOpen ? () => void wb.handleCloseRecord() : undefined }];
    if (wb.selectedItem) items.push({ label: wb.selectedItem.record.id.slice(-8), isIdentifier: true });
    return items;
  }, [wb]);

  const handleTriggerUpload = () => {
    if (!wb.selectedItem) {
      toast.info('Please select a report first.');
      return;
    }
    document.querySelector<HTMLInputElement>('input[aria-label="Choose PDF full text"]')?.click();
  };

  const primaryAction = useMemo(() => {
    if (wb.currentView === 'progress') return undefined;
    return (
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setOversizedDialogOpen(true)} data-testid="open-prepare-oversized-btn" className="text-xs h-8 font-semibold cursor-pointer">
          Prepare oversized PDFs
        </Button>
        <Button size="sm" variant="outline" onClick={() => wb.setCurrentView('progress')} className="text-xs h-8 gap-1.5 font-semibold cursor-pointer">
          <BarChart2 className="h-3.5 w-3.5" />
          <span>Retrieval progress</span>
        </Button>
        <AddPdfsDropdown
          onOpenImportDrawer={() => setImportDrawerOpen(true)}
          onOpenPdfishImport={() => setPdfishDrawerOpen(true)}
          onUploadForSelectedRecord={handleTriggerUpload}
          onCheckUnpaywall={() => void wb.handleRunBatchUnpaywall()}
          unpaywallEnabled={wb.unpaywallEnabled}
          unpaywallEmail={wb.unpaywallEmail}
          unpaywallRunning={Boolean(wb.batchProgress?.running)}
        />
      </div>
    );
  }, [wb]);

  const currentItemIndex = useMemo(() => {
    if (!wb.selectedItem) return -1;
    return wb.items.findIndex((i) => i.record.id === wb.selectedItem!.record.id);
  }, [wb.items, wb.selectedItem]);

  const prevRecordId = useMemo(() => {
    if (currentItemIndex > 0) return wb.items[currentItemIndex - 1]?.record.id ?? null;
    return null;
  }, [wb.items, currentItemIndex]);

  const nextRecordId = useMemo(() => {
    if (currentItemIndex >= 0 && currentItemIndex < wb.items.length - 1) {
      return wb.items[currentItemIndex + 1]?.record.id ?? null;
    }
    return null;
  }, [wb.items, currentItemIndex]);

  return (
    <AppShell
      activeNavId="fulltexts"
      activeProjectName={wb.activeProject?.name ?? null}
      activeProtocolLabel={wb.activeProtocol ? `v${wb.activeProtocol.semver}` : null}
      activeProtocolStatus={wb.activeProtocol?.status ?? null}
      onDataRestored={() => void wb.loadAll()}
    >
      <ScreenLayout
        breadcrumbs={breadcrumbs}
        title={wb.currentView === 'progress' ? 'Retrieval progress' : 'Full texts'}
        description={
          wb.currentView === 'progress'
            ? 'PRISMA 2020 retrieval progress, daily pace, publisher & year breakdown, PDFish queue CSV export, and folder repair.'
            : 'PRISMA 2020 reports sought for retrieval, bulk local PDF matching, Unpaywall OA lookup, and PDF checks.'
        }
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="text-xs whitespace-nowrap">
              {counts?.reportsSought ?? 0} sought · {counts?.reportsAssessed ?? 0} retrieved
            </Badge>
            <UnpaywallStatusChip
              enabled={wb.unpaywallEnabled}
              email={wb.unpaywallEmail}
              className="whitespace-nowrap"
            />
          </div>
        }
        primaryAction={primaryAction}
        search={
          wb.currentView === 'workbench' && !wb.selectedItem ? (
            <Input
              type="search"
              aria-label="Search records"
              value={wb.searchQuery}
              onChange={(e) => void wb.handleSearchChange(e.target.value)}
              placeholder="Search ID, title, author, DOI, file..."
              className="h-8 text-xs bg-surface max-w-[220px]"
            />
          ) : undefined
        }
        filters={
          wb.currentView === 'workbench' && !wb.selectedItem ? [
            <select
              key="filter"
              aria-label="Filter sought reports"
              data-testid="fulltext-queue-filter"
              value={wb.filter}
              onChange={(e) => void wb.handleFilterChange(e.target.value as FullTextQueueFilterUi)}
              className="h-8 text-xs rounded border border-default bg-surface px-2 text-primary max-w-[210px]"
            >
              <option value="ALL_SOUGHT">All Sought ({wb.filterCounts?.allSought ?? counts?.reportsSought ?? 0})</option>
              <option value="ALL_ATTACHED">All Attached Files ({wb.filterCounts?.allAttached ?? 0})</option>
              <option value="NEEDS_V2">Needs v2 ({wb.filterCounts?.needsV2 ?? 0})</option>
              <option value="NEEDS_V3">Needs v3 ({wb.filterCounts?.needsV3 ?? 0})</option>
              <option value="NO_TEXT">No Extracted Text ({wb.filterCounts?.noText ?? 0})</option>
              <option value="PENDING">Pending Retrieval ({wb.filterCounts?.pending ?? counts?.reportsPendingRetrieval ?? 0})</option>
              <option value="RETRIEVED">Retrieved ({wb.filterCounts?.retrieved ?? counts?.reportsAssessed ?? 0})</option>
              <option value="NOT_RETRIEVED">Not Retrieved ({wb.filterCounts?.notRetrieved ?? counts?.reportsNotRetrieved ?? 0})</option>
              <option value="EMPTY_DOI">Empty DOI ({wb.filterCounts?.emptyDoi ?? 0})</option>
              <option value="NEEDS_CHECK">Needs Check / Rejected ({wb.filterCounts?.needsCheck ?? 0})</option>
              <option value="HYGIENE_FLAGGED">Hygiene Flagged ({wb.filterCounts?.hygieneFlagged ?? 0})</option>
              <option value="CHECK_OK">Check: OK ({wb.filterCounts?.checkOk ?? 0})</option>
              <option value="CHECK_NEEDS_REVIEW">Check: Needs Review ({wb.filterCounts?.checkNeedsReview ?? 0})</option>
              <option value="CHECK_INVALID">Check: Invalid ({wb.filterCounts?.checkInvalid ?? 0})</option>
              <option value="CONFIRMED_WITH_WARNINGS">Confirmed despite warnings ({wb.filterCounts?.confirmedWithWarnings ?? 0})</option>
            </select>,
            <select key="reason-filter" aria-label="Filter by check reason" value={wb.reasonFilter} onChange={(e) => void wb.handleReasonFilterChange(e.target.value)} className="h-8 text-xs rounded border border-default bg-surface px-2 text-primary max-w-[180px]">
              <option value="">All Reasons</option>
              {wb.availableReasons.map((r) => (<option key={r} value={r}>{r}</option>))}
            </select>,
          ] : undefined
        }
        moreActions={
          wb.currentView === 'workbench' ? [
            { label: 'Export PDFish queue (CSV)', icon: <Download className="h-3.5 w-3.5" />, onSelect: () => { if (wb.activeProjectId) window.location.href = `/api/projects/${wb.activeProjectId}/fulltexts?export=retrieval_queue`; } },
            { label: 'Run checks', icon: <PlayCircle className="h-3.5 w-3.5" />, onSelect: () => void wb.handleRunChecks() },
            { label: 'Re-run all checks', icon: <RefreshCw className="h-3.5 w-3.5" />, onSelect: () => void wb.handleRerunAllChecks() },
            { label: 'Bulk Confirm OK', icon: <RefreshCw className="h-3.5 w-3.5" />, onSelect: () => void wb.handleBulkConfirmOk() },
            { label: 'Re-extract full texts (v2)', icon: <RefreshCw className="h-3.5 w-3.5" />, onSelect: () => void wb.handleReextractV2() },
            { label: 'Upgrade to v3 Layout', icon: <RefreshCw className="h-3.5 w-3.5" />, onSelect: () => void wb.handleReextractV3() },
          ] : undefined
        }
      >
        {wb.currentView === 'progress' ? (
          <div className="flex-1 overflow-y-auto">
            <RetrievalProgressView projectId={wb.activeProjectId} projectName={wb.activeProject?.name ?? null} configuredBatchId={wb.workbench?.pdfishConfig?.batchId ?? null} onBackToWorkbench={(recordId) => { wb.setCurrentView('workbench'); if (recordId) void wb.handleSelectRecord(recordId); }} />
          </div>
        ) : (
          <div className="flex flex-col flex-1 min-h-0 w-full overflow-hidden">
            {wb.activeProjectId && (
              <BatchPdfDropzoneBar projectId={wb.activeProjectId} items={wb.items} busy={wb.busy} onUploaded={async () => { await wb.loadAll(); }} />
            )}
            <FullTextToolbarForms
              showBulkFolder={false}
              showUnpaywall={false}
              folderPath={wb.folderPath}
              unpaywallEnabled={wb.unpaywallEnabled}
              unpaywallEmail={wb.unpaywallEmail}
              lastBulkSummary={wb.lastBulkSummary}
              busy={wb.busy}
              batchProgress={wb.batchProgress}
              reextractProgress={wb.reextractProgress}
              onChangeFolderPath={wb.setFolderPath}
              onChangeUnpaywallEnabled={wb.setUnpaywallEnabled}
              onChangeUnpaywallEmail={wb.setUnpaywallEmail}
              onSubmitBulkFolder={(e) => void wb.handleBulkMatchFolder(e)}
              onAcceptProposals={(method) => void wb.handleAcceptProposals(method)}
              onAcceptSingleProposal={(p) => void wb.handleAcceptSingleProposal(p)}
              onSubmitUnpaywall={(e) => void wb.handleSaveUnpaywallConfig(e)}
              onRunBatchUnpaywall={() => void wb.handleRunBatchUnpaywall()}
              onCancelBatchUnpaywall={() => void wb.handleCancelBatchUnpaywall()}
              onSelectRecord={(id) => void wb.handleSelectRecord(id)}
            />

            {(counts?.reportsSought ?? 0) === 0 && (wb.workbench?.totalAttachedFiles ?? 0) === 0 ? (
              <div className="p-8 text-center text-sm text-muted">
                No Stage 1 Include records sought for full-text retrieval yet. Complete a Stage 1 screening run first.
              </div>
            ) : wb.selectedItem ? (
              <FullTextRecordFullView
                projectId={wb.activeProjectId}
                item={wb.selectedItem}
                pages={wb.selectedFilePages}
                notRetrievedReason={wb.notRetrievedReason}
                notRetrievedNote={wb.notRetrievedNote}
                lastUnpaywallLookup={wb.lastUnpaywallLookup}
                busy={wb.busy}
                onAttachFile={wb.handleAttachFile}
                onConfirmFile={wb.handleConfirmFile}
                onRejectFile={wb.handleRejectFile}
                onDeleteFile={wb.handleDeleteFile}
                onRunCheck={wb.handleRunChecks}
                onRescanRecord={wb.handleRescanRecord}
                onChangeNotRetrievedReason={wb.setNotRetrievedReason}
                onChangeNotRetrievedNote={wb.setNotRetrievedNote}
                onMarkNotRetrieved={wb.handleMarkNotRetrieved}
                onLookupUnpaywall={wb.handleLookupUnpaywall}
                onDoiUpdated={wb.handleDoiUpdated}
                onAttached={() => void wb.loadAll()}
                onCloseRecord={() => void wb.handleCloseRecord()}
                onSelectRecord={(id) => void wb.handleSelectRecord(id)}
                currentIndex={currentItemIndex}
                totalInQueue={wb.items.length}
                prevRecordId={prevRecordId}
                nextRecordId={nextRecordId}
              />
            ) : (
              <div className="h-full flex flex-col min-w-0 overflow-hidden">
                <div className="flex-1 min-h-0 overflow-hidden">
                  <VirtualizedDataTable
                    caption={`Reports (${wb.items.length})`}
                    data={wb.items}
                    columns={columns}
                    getRowKey={(i) => i.record.id}
                    selectedRowKey={wb.selectedRecordId ?? undefined}
                    onRowClick={(i) => void wb.handleSelectRecord(i.record.id)}
                    sorting={wb.sorting}
                    onSortingChange={wb.handleSortingChange}
                    manualSorting={true}
                    emptyMessage="No reports match the current filter."
                    className="h-full rounded-none border-0"
                  />
                </div>
                <div className="flex items-center justify-between px-3 py-1.5 border-t border-default text-xs text-muted bg-surface shrink-0">
                  <span>Showing {wb.items.length} of {wb.totalCount}</span>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" disabled={!wb.hasPrevPage} onClick={() => void wb.handlePrevPage()} className="h-6 text-xs px-2">Prev</Button>
                    <Button size="sm" variant="ghost" disabled={!wb.hasNextPage} onClick={() => void wb.handleNextPage()} className="h-6 text-xs px-2">Next</Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </ScreenLayout>

      <FullTextImportDrawer
        open={importDrawerOpen} onClose={() => setImportDrawerOpen(false)} projectId={wb.activeProjectId}
        onAttached={() => void wb.loadAll()}
        onNavigateToProgress={() => { setImportDrawerOpen(false); wb.setCurrentView('progress'); }}
      />
      <PdfishImportDrawer open={pdfishDrawerOpen} onClose={() => setPdfishDrawerOpen(false)} projectId={wb.activeProjectId} onAttached={() => void wb.loadAll()} />
      <OversizedPdfPrepDialog open={oversizedDialogOpen} projectId={wb.activeProjectId} onClose={() => setOversizedDialogOpen(false)} onChanged={() => void wb.loadAll()} />
    </AppShell>
  );
}
