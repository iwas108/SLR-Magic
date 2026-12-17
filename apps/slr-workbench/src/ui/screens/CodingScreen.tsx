'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Play, Download, PlusCircle, EyeOff, Eye, Upload } from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/ui/components/ResizablePanels';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { CodingAmendmentDrawer } from './coding/CodingAmendmentDrawer';
import { CodingFieldsPane } from './coding/CodingFieldsPane';
import { CodingHumanMigrationDrawer } from './coding/CodingHumanMigrationDrawer';
import { CodingQueuePanel } from './coding/CodingQueuePanel';
import { CodingReaderPane } from './coding/CodingReaderPane';
import { useCodingWorkbench } from './coding/useCodingWorkbench';
import type { PdfHighlightSpan } from '@/ui/components/PdfCanvasViewer';
import { workbenchDownload, workbenchNavigate, useWorkbenchMode } from '@/ui/lib/workbench-mode';

export function CodingScreen(props: {
  readonly initialPage?: number;
  readonly initialQuote?: string;
} = {}): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const wb = useCodingWorkbench();
  const [blindMode, setBlindMode] = useState(false);
  const [isQueueCollapsed, setIsQueueCollapsed] = useState(false);
  const [isFieldsDirty, setIsFieldsDirty] = useState(false);
  const [codingPdfHighlight, setCodingPdfHighlight] = useState<PdfHighlightSpan | null>(() =>
    props.initialQuote
      ? { pageNumber: props.initialPage && props.initialPage > 0 ? props.initialPage : 1, quote: props.initialQuote, criterionCode: 'CODING' }
      : null
  );
  const [openImportNonce, setOpenImportNonce] = useState(0);
  const [exportDraftNonce, setExportDraftNonce] = useState(0);
  const [jumpToPageRequest, setJumpToPageRequest] = useState<{ readonly pageNumber: number; readonly nonce: number } | null>(null);
  const [pendingCiteRequest, setPendingCiteRequest] = useState<{ readonly fieldId: string; readonly quote: string; readonly pageNumber: number; readonly nonce: number } | null>(null);
  const [focusEvidenceRequest, setFocusEvidenceRequest] = useState<{
    readonly evidenceId: string;
    readonly nonce: number;
  } | null>(null);

  const prevRecIdRef = useRef<string | null>(null);
  const activeRecId = wb.currentItem?.record.id ?? null;
  useEffect(() => {
    if (prevRecIdRef.current !== null && prevRecIdRef.current !== activeRecId) {
      setCodingPdfHighlight(null);
      setJumpToPageRequest(null);
    }
    prevRecIdRef.current = activeRecId;
  }, [activeRecId]);

  useEffect(() => {
    if (!isFieldsDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isFieldsDirty]);

  const guardUnsaved = (action: () => void) => {
    if (isFieldsDirty && !window.confirm('You have unsaved coding edits on this paper. Discard changes and switch?')) return;
    action();
  };
  const currentQueueIdx = wb.currentItem ? wb.filteredItems.findIndex((i) => i.record.id === wb.currentItem?.record.id) : -1;
  const handlePrevPaper = currentQueueIdx > 0 ? () => guardUnsaved(() => wb.setSelectedRecordId(wb.filteredItems[currentQueueIdx - 1]!.record.id)) : undefined;
  const handleNextPaper = currentQueueIdx >= 0 && currentQueueIdx < wb.filteredItems.length - 1 ? () => guardUnsaved(() => wb.setSelectedRecordId(wb.filteredItems[currentQueueIdx + 1]!.record.id)) : undefined;

  const pilotBlindPending = Boolean(
    (wb.currentItem as { readonly pilotBlindPending?: boolean } | null)?.pilotBlindPending
  );
  const blindLockReason = wb.currentItem?.blindLockReason ?? null;
  const isPreDrawBlindLocked = blindLockReason === 'SNOWBALL_PRE_DRAW_LOCK';
  const isCorePendingLocked = blindLockReason === 'INDEPENDENT_CORE_PENDING';
  const isIndependentCoreMode = wb.filter === 'INDEPENDENT_CORE' || isCorePendingLocked;
  const isBlindFilter = wb.filter === 'PILOT_SAMPLE' || isIndependentCoreMode;
  const effectiveBlindMode =
    blindMode || isBlindFilter || pilotBlindPending || isPreDrawBlindLocked || isCorePendingLocked;
  const isHumanCoding = wb.currentItem?.codingRecord?.coderType === 'HUMAN';
  const isBlindActive =
    isIndependentCoreMode ||
    isPreDrawBlindLocked ||
    isCorePendingLocked ||
    pilotBlindPending ||
    (effectiveBlindMode && !isHumanCoding);
  const fieldsItem = wb.currentItem;
  const isIndependentCoreRecord = Boolean(
    wb.currentItem &&
      (wb.workbench?.independentCoreRecordIds ?? []).includes(wb.currentItem.record.id)
  );
  const savedIncompleteDraft =
    !isIndependentCoreMode &&
    !isBlindActive &&
    !isHumanCoding &&
    !isIndependentCoreRecord &&
    wb.currentItem?.incompleteHumanDraft?.status === 'INCOMPLETE'
      ? wb.currentItem.incompleteHumanDraft
      : null;
  const currentMigrationReport =
    wb.migrationPreview?.papers.find((p) => p.recordId === wb.currentItem?.record.id) ?? null;

  const [amendTarget, setAmendTarget] = useState<{
    fieldId?: string;
    fromCode?: string;
    otherText?: string;
  }>({});

  const handleOpenAmend = (
    fieldId: string,
    fromCode: string,
    otherText?: string
  ) => {
    setAmendTarget({ fieldId, fromCode, otherText });
    wb.setAmendmentOpen(true);
  };

  const handleJumpToPage = (pageNum: number) => {
    setJumpToPageRequest((prev) => ({ pageNumber: pageNum, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  const stats = wb.workbench?.stats;
  const currentSemver = wb.workbench?.activeProtocol?.semver ?? '1.0.0';

  return (
    <AppShell
      activeNavId="coding"
      activeProjectName={wb.activeProject?.name ?? null}
      activeProtocolLabel={
        wb.workbench?.activeProtocol
          ? `v${wb.workbench.activeProtocol.semver}`
          : null
      }
      activeProtocolStatus={
        (wb.workbench?.activeProtocol?.status as 'DRAFT' | 'FROZEN') ?? null
      }
      onDataRestored={() => void wb.loadAll()}
    >
      <ScreenLayout
        title="Coding"
        description="Stage 4 data extraction, automated derived variables (R/M/N), verbatim quote verification, and codebook amendments."
        badge={
          stats ? (
            <Badge variant="outline" className="text-xs">
              Total Papers: {stats.totalRecords} · {stats.codedCount}/{stats.totalRecords} coded
            </Badge>
          ) : undefined
        }
        primaryAction={!isReadOnly ? { label: 'Run Stage 4', icon: <Play className="h-3.5 w-3.5" />, onClick: () => workbenchNavigate('/?screen=runs&newRunStage=STAGE_4'), disabled: wb.busy || !wb.activeProjectId } : undefined}
        moreActions={[
          { label: blindMode ? 'Disable Blind Mode' : 'Enable Blind Mode', icon: blindMode ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />, onSelect: () => setBlindMode((prev) => !prev) },
          ...(!isReadOnly ? [
            { label: 'Amend Codebook', icon: <PlusCircle className="h-3.5 w-3.5" />, onSelect: () => { setAmendTarget({}); wb.setAmendmentOpen(true); } },
            { label: `Saved Human Codings Check (${wb.migrationPreview?.papersNeedingAction ?? 0})`, icon: <PlusCircle className="h-3.5 w-3.5" />, onSelect: () => wb.setMigrationOpen(true) },
            ...(wb.currentItem ? [{ label: 'Import Coding JSON (Ctrl+J)', icon: <Upload className="h-3.5 w-3.5" />, onSelect: () => setOpenImportNonce((n) => n + 1) }] : []),
          ] : []),
          ...(wb.currentItem ? [{ label: 'Export Draft JSON (Ctrl+Shift+E)', icon: <Download className="h-3.5 w-3.5" />, onSelect: () => setExportDraftNonce((n) => n + 1) }] : []),
          ...(wb.activeProjectId ? [
            { label: 'Export Long CSV', icon: <Download className="h-3.5 w-3.5" />, onSelect: () => void workbenchDownload(`/api/projects/${wb.activeProjectId}/coding/export?type=long`, 'coding-long.csv') },
            { label: 'Export Wide CSV', icon: <Download className="h-3.5 w-3.5" />, onSelect: () => void workbenchDownload(`/api/projects/${wb.activeProjectId}/coding/export?type=wide`, 'coding-wide.csv') },
            { label: 'Export Replication Supplement', icon: <Download className="h-3.5 w-3.5" />, onSelect: () => void workbenchDownload(`/api/projects/${wb.activeProjectId}/coding/export?type=supplement`, 'coding-supplement.csv') },
            { label: 'Export Agreement Report CSV', icon: <Download className="h-3.5 w-3.5" />, onSelect: () => void workbenchDownload(`/api/projects/${wb.activeProjectId}/coding/export?type=agreement`, 'coding-agreement.csv') },
          ] : []),
        ]}
      >
        <div className="flex flex-1 min-h-0 w-full overflow-hidden">
          {/* Collapsible Queue Rail / Panel */}
          <CodingQueuePanel
            items={wb.filteredItems}
            allItems={wb.workbench?.items}
            currentId={wb.currentItem?.record.id ?? null}
            unsavedRecordId={isFieldsDirty ? (wb.currentItem?.record.id ?? null) : null}
            filter={wb.filter}
            isCollapsed={isQueueCollapsed}
            filterCounts={wb.filterCounts}
            onToggleCollapse={() => setIsQueueCollapsed((prev) => !prev)}
            onSelectId={(id) => guardUnsaved(() => wb.setSelectedRecordId(id))}
            onFilterChange={(f) => guardUnsaved(() => wb.setFilter(f))}
          />

          {/* 2-Pane Resizable Workbench (Reader | Fields) */}
          <div className="flex-1 min-w-0 h-full overflow-hidden">
            <ResizablePanelGroup
              direction="horizontal"
              autoSaveId="coding-workbench-layout"
              className="h-full w-full"
            >
              <ResizablePanel
                defaultSize={46}
                minSize={30}
                className="h-full min-w-0 bg-surface overflow-hidden"
              >
                <CodingReaderPane
                  item={wb.currentItem}
                  hideAiForBlindMode={isBlindActive}
                  fullTextLoading={wb.fullTextLoading}
                  highlight={codingPdfHighlight}
                  jumpToPageRequest={jumpToPageRequest}
                  focusEvidenceRequest={focusEvidenceRequest}
                  codebookFields={(wb.currentItem?.codebook ?? wb.workbench?.codebook)?.fields ?? []}
                  onCiteSelectedQuote={(fieldId, quote, pageNumber) =>
                    setPendingCiteRequest((prev) => ({ fieldId, quote, pageNumber, nonce: (prev?.nonce ?? 0) + 1 }))
                  }
                  onHighlightChange={setCodingPdfHighlight}
                />
              </ResizablePanel>

              <ResizableHandle withHandle />

              <ResizablePanel
                defaultSize={54}
                minSize={35}
                className="h-full min-w-0 bg-surface overflow-hidden"
              >
                {isPreDrawBlindLocked ? (
                  <div className="h-full overflow-y-auto p-6 flex items-center justify-center">
                    <div
                      className="max-w-lg rounded border border-status-review-border bg-subtle p-5 text-xs text-status-review-fg space-y-2"
                      data-testid="coding-blind-lock-shield"
                    >
                      <div className="text-sm font-semibold text-primary">
                        AI Stage 4 coding hidden — D38 pre-draw blindness lock active
                      </div>
                      <p className="leading-relaxed">
                        This other-methods (snowball) record is in the candidate pool for the D38 independent core-field check. AI Stage 4 values, quotes, and flags remain hidden and editing is locked until the new snowball sample is drawn on the Validation screen.
                      </p>
                    </div>
                  </div>
                ) : (
                  <CodingFieldsPane
                    projectId={wb.activeProjectId ?? undefined}
                    isIndependentCoreRecord={isIndependentCoreRecord}
                    item={fieldsItem}
                    codebook={wb.currentItem?.codebook ?? wb.workbench?.codebook ?? { fields: [] }}
                    consistencyRules={wb.workbench?.consistencyRules}
                    maxQuoteWords={wb.workbench?.maxQuoteWords}
                    hideAiForBlindMode={isBlindActive}
                    coreFieldsOnly={isIndependentCoreMode}
                    blindHumanRecord={isIndependentCoreMode ? (wb.currentItem?.blindHumanRecord ?? null) : undefined}
                    savedIncompleteDraft={savedIncompleteDraft}
                    migrationReport={currentMigrationReport}
                    onOpenMigration={() => wb.setMigrationOpen(true)}
                    onSaveReview={wb.handleSaveReview}
                    onOpenAmend={handleOpenAmend}
                    onJumpToPage={handleJumpToPage}
                    onShowInPdf={setCodingPdfHighlight}
                    onRevealEvidenceInReader={(evidenceId) =>
                      setFocusEvidenceRequest((prev) => ({ evidenceId, nonce: (prev?.nonce ?? 0) + 1 }))
                    }
                    isSaving={wb.busy}
                    saveError={wb.error}
                    onDismissSaveError={wb.clearError}
                    onDirtyChange={setIsFieldsDirty}
                    openImportNonce={openImportNonce}
                    exportDraftNonce={exportDraftNonce}
                    pendingCiteRequest={pendingCiteRequest}
                    queueIndex={currentQueueIdx >= 0 ? currentQueueIdx : undefined}
                    queueTotal={wb.filteredItems.length}
                    onPrevPaper={handlePrevPaper}
                    onNextPaper={handleNextPaper}
                  />
                )}
              </ResizablePanel>
            </ResizablePanelGroup>
          </div>
        </div>

        {/* Codebook Amendment Drawer */}
        <CodingAmendmentDrawer
          open={wb.amendmentOpen}
          onClose={() => { setAmendTarget({}); wb.setAmendmentOpen(false); }}
          currentProtocolSemver={currentSemver}
          codebookFields={(wb.currentItem?.codebook ?? wb.workbench?.codebook)?.fields ?? []}
          initialFieldId={amendTarget.fieldId}
          initialOtherText={amendTarget.otherText}
          amendments={wb.workbench?.amendments ?? []}
          onPropose={wb.handleAmendCodebook}
          isSubmitting={wb.busy}
        />

        {/* Human Coding Migration Drawer */}
        <CodingHumanMigrationDrawer
          open={wb.migrationOpen}
          preview={wb.migrationPreview}
          busy={wb.busy}
          onClose={() => wb.setMigrationOpen(false)}
          onApplyAll={() => void wb.handleApplyHumanMigration()}
          onApplyOne={(recId) => void wb.handleApplyHumanMigration([recId])}
          onJumpToPaper={(id) => guardUnsaved(() => wb.setSelectedRecordId(id))}
        />
      </ScreenLayout>
    </AppShell>
  );
}
