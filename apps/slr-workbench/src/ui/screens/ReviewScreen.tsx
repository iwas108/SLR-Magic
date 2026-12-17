'use client';

import React from 'react';
import { PanelLeftOpen } from 'lucide-react';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout, type BreadcrumbItem } from '@/ui/layout/ScreenLayout';
import { Button } from '@/ui/components/Button';
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/ui/components/ResizablePanels';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import { getProtocolCriteria } from '@/ui/lib/protocol-criteria';
import { formatSubFilterDisplayLabel } from '@/ui/lib/review-queue-subfilters';
import {
  safeStorageGet,
  safeStorageSet,
  useWorkbenchMode,
  workbenchNavigate,
} from '@/ui/lib/workbench-mode';
import { ReviewQueuePanel } from './screening/ReviewQueuePanel';
import { ReviewSourcePane } from './screening/ReviewSourcePane';
import { ReviewAssessmentPane } from './screening/ReviewAssessmentPane';
import { ReviewToolbar } from './screening/ReviewToolbar';
import { useReviewWorkbench } from './screening/useReviewWorkbench';
import type { PdfHighlightSpan } from '@/ui/components/PdfCanvasViewer';
import { extractPdfSearchSnippet } from '@/domain/fulltext/pdf-viewport-rects';
import { toast } from '@/ui/components/Sonner';

export function ReviewScreen(props: {
  readonly initialStage?: string;
  readonly initialFilter?: string;
  readonly initialSubFilter?: string;
  readonly initialView?: string;
  readonly initialPage?: number;
  readonly initialQuote?: string;
} = {}): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const wb = useReviewWorkbench(props.initialStage, props.initialFilter, props.initialSubFilter);
  const [queueCollapsed, setQueueCollapsed] = React.useState<boolean>(false);
  const [pdfHighlight, setPdfHighlight] = React.useState<PdfHighlightSpan | null>(() =>
    props.initialQuote
      ? { pageNumber: props.initialPage && props.initialPage > 0 ? props.initialPage : 1, quote: props.initialQuote }
      : null
  );
  const [jumpToPageRequest, setJumpToPageRequest] = React.useState<{ readonly pageNumber: number; readonly seq: number } | null>(null);
  const lastRecordIdRef = React.useRef<string | undefined>(undefined);
  const currentRecordId = wb.currentItem?.record.id;
  React.useEffect(() => {
    if (lastRecordIdRef.current !== undefined && lastRecordIdRef.current !== currentRecordId) {
      setPdfHighlight(null);
      setJumpToPageRequest(null);
    }
    lastRecordIdRef.current = currentRecordId;
  }, [currentRecordId]);

  const handleJumpToPage = React.useCallback((pageNumber: number) => {
    setJumpToPageRequest((prev) => ({ pageNumber, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const { setViewMode } = wb;

  React.useEffect(() => {
    if (props.initialView === 'pdf' || props.initialQuote) {
      setViewMode('pdf');
    }
  }, [props.initialView, props.initialQuote, setViewMode]);

  const handleShowInPdf = React.useCallback((hl: PdfHighlightSpan) => {
    setPdfHighlight(hl);
    wb.setViewMode('pdf');
    if (hl.quote) {
      const snippet = extractPdfSearchSnippet(hl.quote);
      if (snippet && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(snippet).catch(() => {});
      }
      toast.info('Quote copied: press Ctrl+F, Ctrl+V', { id: 'pdf-quote-copied-toast' });
    }
  }, [wb]);

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = safeStorageGet('slr.reviewQueueCollapsed');
      if (saved !== null) setQueueCollapsed(saved === 'true');
      else if (window.innerWidth < 1600) setQueueCollapsed(true);
    }
  }, []);

  const handleToggleCollapse = React.useCallback(() => {
    setQueueCollapsed((prev) => {
      const next = !prev;
      safeStorageSet('slr.reviewQueueCollapsed', String(next));
      return next;
    });
  }, []);

  const pilotBlindPending = wb.stage === 'STAGE_3' && Boolean((wb.currentItem as { readonly pilotBlindPending?: boolean } | null)?.pilotBlindPending);
  const hideAiForBlindMode = pilotBlindPending || (wb.blindMode && wb.currentItem?.status.latestHumanDecision === null);
  const assessmentItem = hideAiForBlindMode && wb.currentItem ? { ...wb.currentItem, status: { ...wb.currentItem.status, latestStageResult: null, latestHumanDecision: null } } : wb.currentItem;
  const stageHeading = wb.stage === 'STAGE_3' ? 'Stage 3 Quality Appraisal Queue' : wb.stage === 'STAGE_2' ? 'Stage 2 Full-Text Review Queue' : 'Stage 1 Screening Review Queue';
  const stageLabel = wb.stage === 'STAGE_3' ? 'Stage 3' : wb.stage === 'STAGE_2' ? 'Stage 2' : 'Stage 1';
  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'Review', href: '/?screen=review' },
    { label: stageLabel, onClick: () => void wb.handleStageChange(wb.stage) },
    { label: formatEnumLabel(wb.filter), onClick: () => void wb.handleFilterChange(wb.filter) },
    ...(wb.currentItem ? [
      { label: wb.currentItem.record.id.slice(-8), isIdentifier: true },
    ] : []),
  ];

  const decidedPvId = wb.currentItem?.status.latestHumanDecision?.protocolVersionId;
  const humanDecisionPvSemver = decidedPvId
    ? (wb.workbench?.availableProtocols?.find((p) => p.id === decidedPvId)?.semver ?? null)
    : null;

  return (
    <AppShell
      activeNavId="review"
      activeProjectName={wb.activeProject?.name ?? null}
      activeProtocolLabel={wb.activeProtocol ? `v${wb.activeProtocol.semver}` : null}
      activeProtocolStatus={wb.activeProtocol?.status ?? null}
      onDataRestored={() => void wb.loadAll()}
    >
      <ScreenLayout
        breadcrumbs={breadcrumbs}
        title={stageHeading}
        description="Split-view verification of screening & appraisal, quote verification, and blind review."
        moreActions={[
          { label: 'Shortcuts (?)', onSelect: () => wb.setShowShortcutHelp((s) => !s) },
          ...(!isReadOnly
            ? [{ label: 'Manage Runs', onSelect: () => { workbenchNavigate('/?screen=runs'); } }]
            : []),
        ]}
      >
        <div className="flex flex-col h-full w-full overflow-hidden">
          {/* Dedicated Toolbar Row: Stage tabs, Protocol selector, Highlights, Blind Mode, Shortcuts */}
          <ReviewToolbar
            stage={wb.stage}
            onStageChange={(st) => void wb.handleStageChange(st)}
            protocols={wb.protocols}
            availableProtocols={wb.workbench?.availableProtocols}
            protocolVersionId={wb.protocolVersionId}
            onProtocolVersionChange={(id) => void wb.handleProtocolVersionChange(id)}
            inheritedLabel={wb.inheritedLabel}
            showHighlights={wb.showHighlights}
            onToggleHighlights={(val) => wb.setShowHighlights(val)}
            blindMode={wb.blindMode} onToggleBlindMode={(val) => wb.setBlindMode(val)}
            autoAdvance={wb.autoAdvance} onToggleAutoAdvance={wb.setAutoAdvance}
            sessionReviewedCount={wb.sessionReviewedCount} sessionPacePerHour={wb.sessionPacePerHour}
            onToggleShortcutHelp={() => wb.setShowShortcutHelp((s) => !s)}
          />
          {wb.showShortcutHelp && (
            <div role="region" aria-label="Keyboard shortcuts legend" className="px-4 py-2 border-b border-default bg-subtle text-xs flex flex-wrap items-center gap-3 shrink-0 select-none">
              <strong className="text-primary">Shortcuts:</strong>
              <span><code className="font-mono bg-surface px-1 py-0.5 rounded border border-default">I</code> Include</span> <span><code className="font-mono bg-surface px-1 py-0.5 rounded border border-default">E</code> Exclude</span> <span><code className="font-mono bg-surface px-1 py-0.5 rounded border border-default">1–9</code> Reason</span> <span><code className="font-mono bg-surface px-1 py-0.5 rounded border border-default">F</code> Flag</span> <span><code className="font-mono bg-surface px-1 py-0.5 rounded border border-default">H</code> Highlights</span> <span><code className="font-mono bg-surface px-1 py-0.5 rounded border border-default">J</code> Next</span> <span><code className="font-mono bg-surface px-1 py-0.5 rounded border border-default">K</code> Prev</span> <span><code className="font-mono bg-surface px-1 py-0.5 rounded border border-default">Ctrl+Enter</code> Save</span> <span><code className="font-mono bg-surface px-1 py-0.5 rounded border border-default">?</code> Close</span>
            </div>
          )}

          {wb.autoSwitchedNotice && (
            <div className="p-2.5 px-4 border-b border-default bg-subtle text-primary text-xs flex items-center justify-between gap-2 shrink-0" data-testid="protocol-auto-switched-notice">
              <span>{wb.autoSwitchedNotice}</span>
              <button type="button" onClick={wb.clearAutoSwitchedNotice} className="text-muted hover:text-primary cursor-pointer px-1">&times;</button>
            </div>
          )}

          {wb.notice && (
            <div className="p-2.5 px-4 border-b border-status-review-border bg-status-review-bg text-status-review-fg text-xs flex items-center justify-between gap-2 shrink-0" data-testid="review-queue-notice">
              <span>Record {wb.notice} is not in the current {formatEnumLabel(wb.filter)} queue.</span>
              <Button size="sm" variant="outline" onClick={() => void wb.handleFilterChange('ALL_SCREENED')} className="h-6 text-xs px-2">
                Show in All screened
              </Button>
            </div>
          )}

          {wb.error && (
            <div role="alert" className="p-3 border-b border-status-exclude-border bg-status-exclude-bg text-status-exclude-fg text-xs shrink-0">
              {wb.error}
            </div>
          )}

          <div className="flex h-full w-full overflow-hidden">
            {queueCollapsed ? (
              <div aria-label="Collapsed Review Queue" className="w-12 h-full bg-subtle border-r border-default flex flex-col items-center py-2 shrink-0 select-none">
                <button
                  type="button" onClick={handleToggleCollapse} aria-label="Expand review queue" title="Expand review queue"
                  className="relative z-10 p-1.5 rounded hover:bg-surface text-muted hover:text-primary transition-colors cursor-pointer"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
                <span className="text-xs font-mono text-muted mt-8 rotate-90 whitespace-nowrap pointer-events-none select-none">
                  Queue ({wb.items.length})
                </span>
              </div>
            ) : null}

            <ResizablePanelGroup
              direction="horizontal"
              autoSaveId={queueCollapsed ? 'review-panels-collapsed' : 'review-workbench-panels'}
              className="flex-1 min-h-0 w-full"
            >
              {!queueCollapsed && (
                <>
                  <ResizablePanel defaultSize={18} minSize={15} maxSize={28} className="flex flex-col min-w-0">
                    <ReviewQueuePanel
                      items={wb.items}
                      currentIndex={wb.safeIndex}
                      stage={wb.stage}
                      filter={wb.filter}
                      subFilter={wb.subFilter}
                      sort={wb.sort}
                      counts={wb.workbench?.counts}
                      activeProtocol={wb.activeProtocol}
                      pageMeta={wb.workbench?.page}
                      exportUrl={wb.exportUrl}
                      query={wb.query}
                      onSelectIndex={wb.setSelectedIndex}
                      onMoveSelection={wb.moveSelection}
                      onFilterChange={(f) => void wb.handleFilterChange(f)}
                      onSubFilterChange={(s) => void wb.handleSubFilterChange(s)}
                      onSortChange={(s) => void wb.handleSortChange(s)}
                      onNextPage={() => void wb.handleNextPage()}
                      onPrevPage={() => void wb.handlePrevPage()}
                      onQueryChange={wb.setQuery}
                      onSearchSubmit={(e) => void wb.handleSearchSubmit(e)}
                      onToggleCollapse={handleToggleCollapse}
                    />
                  </ResizablePanel>
                  <ResizableHandle withHandle />
                </>
              )}

              {!wb.currentItem ? (
                <ResizablePanel defaultSize={queueCollapsed ? 100 : 82} minSize={30} className="flex flex-col min-w-0">
                  <div className="flex-1 flex items-center justify-center p-8 text-center text-sm text-muted">
                    <div className="max-w-[480px] space-y-3">
                      <p className="text-base font-semibold text-primary">No records match the current view</p>
                      <p className="text-xs text-muted">
                        Stage: <strong>{formatEnumLabel(wb.stage)}</strong> · Filter: <strong>{formatEnumLabel(wb.filter)}</strong>
                        {wb.subFilter && (
                          <> · Sub-filter: <strong>{formatSubFilterDisplayLabel(wb.subFilter, getProtocolCriteria(wb.activeProtocol))}</strong></>
                        )}
                        {wb.query.trim() && <> · Query: <strong>&ldquo;{wb.query}&rdquo;</strong></>}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                        {wb.subFilter && (<Button size="sm" variant="outline" onClick={() => void wb.handleSubFilterChange(null)} className="text-xs">Clear sub-filter</Button>)}
                        {wb.query.trim() && (<Button size="sm" variant="outline" onClick={() => void wb.handleClearSearch()} className="text-xs">Clear search</Button>)}
                        <Button size="sm" variant="outline" onClick={() => void wb.handleFilterChange('ALL_SCREENED')} className="text-xs">Show all screened</Button>
                        {!isReadOnly && (<Button asChild size="sm" variant="default" className="text-xs"><a href="/?screen=runs">Go to Runs</a></Button>)}
                      </div>
                    </div>
                  </div>
                </ResizablePanel>
              ) : (
                <>
                  <ResizablePanel defaultSize={queueCollapsed ? 65 : 51} minSize={30} className="flex flex-col min-w-0">
                    <ReviewSourcePane
                      stage={wb.stage} items={wb.items} currentIndex={wb.safeIndex} currentItem={wb.currentItem}
                      hideAiForBlindMode={hideAiForBlindMode} sourceDetail={wb.sourceDetail} sourceLoading={wb.sourceLoading}
                      viewMode={wb.viewMode} onViewModeChange={wb.setViewMode}
                      showHighlights={wb.showHighlights} onToggleHighlights={wb.toggleHighlights}
                      onSelectIndex={wb.setSelectedIndex} onMoveSelection={wb.moveSelection}
                      pdfHighlight={pdfHighlight} activeProtocol={wb.activeProtocol}
                      jumpToPageRequest={jumpToPageRequest}
                    />
                  </ResizablePanel>
                  <ResizableHandle withHandle />
                  <ResizablePanel defaultSize={queueCollapsed ? 35 : 31} minSize={31} className="flex flex-col min-w-0">
                    <ReviewAssessmentPane
                      stage={wb.stage} currentItem={assessmentItem!} hideAiForBlindMode={hideAiForBlindMode}
                      activeProtocol={wb.activeProtocol} protocolSemver={humanDecisionPvSemver}
                      draftDecision={wb.draftDecision} draftCodes={wb.draftCodes} draftQaScores={wb.draftQaScores}
                      draftRationale={wb.draftRationale} busy={wb.busy}
                      onSelectDecision={(dec) => {
                        wb.setDraftDecision(dec);
                        if (dec === 'INCLUDE') wb.setDraftCodes([]);
                      }}
                      onToggleCode={wb.toggleDraftCode} onSetQaItemScore={wb.setQaItemScore}
                      onChangeRationale={wb.setDraftRationale} onSaveDecision={() => wb.handleSaveDecision()}
                      onShowInPdf={handleShowInPdf} onJumpToPage={handleJumpToPage}
                      onPrefillQaFromAi={wb.handlePrefillQaFromAi}
                      onPinEdgeCase={() => void wb.handlePinEdgeCase()}
                      onAddToGroundTruth={() => void wb.handleAddToGroundTruth()}
                      onStudyGroupingUpdated={() => void wb.reloadCurrentView()}
                    />
                  </ResizablePanel>
                </>
              )}
            </ResizablePanelGroup>
          </div>
        </div>
      </ScreenLayout>
    </AppShell>
  );
}
