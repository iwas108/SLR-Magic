'use client';

import React, { useState, useEffect } from 'react';
import { ExternalLink, FileText, BookOpen, FileCheck, Highlighter } from 'lucide-react';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { SourceLinks, getDoiUrl } from '@/ui/components/SourceLinks';
import { formatReferenceDecisionChipLabel } from '@/ui/lib/reference-labels';
import { safeStorageGet, safeStorageSet, useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { renderTextWithHighlightedQuotes } from './quote-highlight-renderer';
import { PdfCanvasViewer, type PdfHighlightSpan } from '@/ui/components/PdfCanvasViewer';
import { OfflinePdfReaderSlot } from '@/ui/components/OfflinePdfReaderSlot';
import { buildNativePdfFragmentUrl } from '@/domain/fulltext/pdf-viewport-rects';
import type { ProtocolVersionUiDto, RecordSourceDetailUiDto, ReviewQueueItemUiDto, ScreeningStageUi } from '@/ui/types';

export interface ReviewSourcePaneProps {
  readonly stage: ScreeningStageUi;
  readonly items: ReadonlyArray<ReviewQueueItemUiDto>;
  readonly currentIndex: number;
  readonly currentItem: ReviewQueueItemUiDto;
  readonly hideAiForBlindMode: boolean;
  readonly sourceDetail?: RecordSourceDetailUiDto | null;
  readonly sourceLoading?: boolean;
  readonly viewMode?: 'abstract' | 'fulltext' | 'pdf';
  readonly onViewModeChange?: (mode: 'abstract' | 'fulltext' | 'pdf') => void;
  readonly showHighlights?: boolean;
  readonly onToggleHighlights?: () => void;
  readonly onSelectIndex: (index: number) => void;
  readonly onMoveSelection: (delta: number) => void;
  readonly pdfHighlight?: PdfHighlightSpan | null;
  readonly activeProtocol?: ProtocolVersionUiDto | null;
  readonly jumpToPageRequest?: { readonly pageNumber: number; readonly seq: number } | null;
}

export function ReviewSourcePane({
  stage, currentItem, hideAiForBlindMode, sourceDetail, sourceLoading,
  viewMode: controlledViewMode, onViewModeChange, showHighlights = true,
  onToggleHighlights, pdfHighlight, activeProtocol, jumpToPageRequest,
}: ReviewSourcePaneProps): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const { record, status, tags, referenceDecision, disagreesWithV1 } = currentItem;
  const quoteChecks = status.latestStageResult?.quoteChecks ?? [];

  const [internalViewMode, setInternalViewMode] = useState<'abstract' | 'fulltext' | 'pdf'>(
    stage !== 'STAGE_1' ? 'fulltext' : 'abstract'
  );
  const [activePdfPage, setActivePdfPage] = useState<number | null>(null);
  const [useInteractiveViewer, setUseInteractiveViewer] = useState<boolean>(() => typeof window === 'undefined' || safeStorageGet('slr_pdf_viewer_mode') !== 'native');

  const handleSetInteractiveViewer = (next: boolean): void => {
    setUseInteractiveViewer(next);
    safeStorageSet('slr_pdf_viewer_mode', next ? 'interactive' : 'native');
  };

  useEffect(() => {
    setActivePdfPage(null);
  }, [record.id]);

  useEffect(() => {
    if (pdfHighlight?.pageNumber && pdfHighlight.pageNumber > 0) setActivePdfPage(pdfHighlight.pageNumber);
  }, [pdfHighlight]);

  const viewMode = controlledViewMode ?? internalViewMode;
  const handleViewChange = (mode: 'abstract' | 'fulltext' | 'pdf') => {
    if (onViewModeChange) onViewModeChange(mode);
    else setInternalViewMode(mode);
  };

  const pages = sourceDetail?.pages ?? [];
  const activeFile = sourceDetail?.activeFile ?? null;
  const fileNeedsCheck = sourceDetail?.fileNeedsCheck ?? false;
  const isRejected = sourceDetail?.fileDecision?.action === 'REJECT';
  const doiUrl = getDoiUrl(record.doi);
  const localPdfUrl = activeFile ? `/api/projects/${record.projectId}/fulltexts/files/${activeFile.id}` : null;

  const jumpToPage = (pageNum: number): void => {
    setActivePdfPage(pageNum);
    if (localPdfUrl) {
      handleViewChange('pdf');
    } else {
      handleViewChange('fulltext');
      setTimeout(() => {
        document.getElementById(`pdf-page-${pageNum}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    }
  };

  useEffect(() => {
    if (jumpToPageRequest && jumpToPageRequest.pageNumber > 0) {
      jumpToPage(jumpToPageRequest.pageNumber);
    }
  }, [jumpToPageRequest]);

  return (
    <section aria-labelledby="source-pane-heading" className="flex flex-col h-full bg-surface overflow-hidden">
      <div className="p-2.5 border-b border-default bg-subtle flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div role="tablist" aria-label="Source views" className="inline-flex rounded border border-default p-0.5 bg-surface text-xs">
          <button
            type="button" role="tab" aria-selected={viewMode === 'abstract'}
            onClick={() => handleViewChange('abstract')}
            className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'abstract' ? 'bg-accent text-accent-contrast font-semibold shadow-xs' : 'text-muted hover:text-primary'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" /><span>Abstract</span>
          </button>
          <button
            type="button" role="tab" aria-selected={viewMode === 'fulltext'}
            onClick={() => handleViewChange('fulltext')}
            className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'fulltext' ? 'bg-accent text-accent-contrast font-semibold shadow-xs' : 'text-muted hover:text-primary'
            }`}
          >
            <FileText className="h-3.5 w-3.5 shrink-0" /><span>Full text</span>
          </button>
          <button
            type="button" role="tab" aria-selected={viewMode === 'pdf'}
            onClick={() => handleViewChange('pdf')}
            className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'pdf' ? 'bg-accent text-accent-contrast font-semibold shadow-xs' : 'text-muted hover:text-primary'
            }`}
          >
            <FileCheck className="h-3.5 w-3.5 shrink-0" /><span>PDF</span>
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <SourceLinks projectId={record.projectId} doi={record.doi} activeFileId={activeFile?.id} fileNeedsCheck={fileNeedsCheck} isRejected={isRejected} showCheckBadge />
          {!isReadOnly && (
            <a href={`/?screen=fulltexts&record=${record.id}`} className="text-xs text-muted hover:text-primary hover:underline ml-1">Open in Full texts</a>
          )}
        </div>
      </div>

      <div tabIndex={0} aria-label="Study source content" className="flex-1 overflow-y-auto p-5 space-y-4 focus:outline-none focus:ring-1 focus:ring-accent">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted" data-identifier="true">ID: {record.id.slice(-8)}</span>
            {record.year && <Badge variant="secondary" className="text-xs">{record.year}</Badge>}
            {record.documentType && <Badge variant="outline" className="text-xs">{record.documentType}</Badge>}
            {tags.map((t) => <StatusBadge key={t} status="frozen" label={`tag:${t}`} />)}
            {!hideAiForBlindMode && referenceDecision && (
              <StatusBadge
                status={disagreesWithV1 ? 'needs_review' : 'neutral'}
                label={formatReferenceDecisionChipLabel({
                  decision: referenceDecision.decision, exclusionCode: referenceDecision.exclusionCode,
                  sourceLabel: referenceDecision.sourceLabel, disagrees: Boolean(disagreesWithV1),
                })}
              />
            )}
          </div>
          <h2 id="source-pane-heading" className="text-lg font-semibold leading-snug text-primary">{record.title}</h2>
          <p className="text-xs text-muted">
            <strong>Authors:</strong> {record.authors || 'Not listed'}{' '}
            {record.venue ? `· Venue: ${record.venue}` : ''}{' '}
            {record.doi ? <>· DOI: <span className="font-mono">{record.doi}</span></> : ''}
          </p>
        </div>

        {viewMode === 'abstract' && (
          <div className="space-y-2 pt-1 border-t border-default">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Source Abstract</h3>
              {!hideAiForBlindMode && quoteChecks.some((q) => q.quote.length > 0) && (
                <button
                  type="button"
                  onClick={onToggleHighlights}
                  aria-pressed={showHighlights}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs transition-colors cursor-pointer border ${
                    showHighlights
                      ? 'bg-status-review-bg border-status-review-border text-status-review-text font-medium'
                      : 'bg-surface border-default text-muted hover:text-primary'
                  }`}
                  title="Toggle quote highlights (Shortcut: H)"
                >
                  <Highlighter className="h-3 w-3" />
                  <span>{showHighlights ? 'Highlights ON' : 'Highlights OFF'}</span>
                </button>
              )}
            </div>
            <div id="abstract-reading-body" className="p-4 rounded border border-default bg-subtle text-base leading-[1.6] whitespace-pre-wrap max-w-[80ch] text-primary">
              {isReadOnly && !record.abstract
                ? <p className="text-xs text-muted">Full text PDF and bibliographic abstract omitted from shareable read-only archive (copyright compliance).</p>
                : renderTextWithHighlightedQuotes(record.abstract || 'No abstract available for this record.', quoteChecks, hideAiForBlindMode, jumpToPage, showHighlights)}
            </div>
          </div>
        )}

        {viewMode === 'fulltext' && (
          <div className="space-y-3 pt-3 border-t border-default">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
                Full-Text Document ({pages.length} {pages.length === 1 ? 'Page' : 'Pages'})
              </h3>
              {!hideAiForBlindMode && quoteChecks.some((q) => q.quote.length > 0) && (
                <button
                  type="button"
                  onClick={onToggleHighlights}
                  aria-pressed={showHighlights}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs transition-colors cursor-pointer border ${
                    showHighlights
                      ? 'bg-status-review-bg border-status-review-border text-status-review-text font-medium'
                      : 'bg-surface border-default text-muted hover:text-primary'
                  }`}
                  title="Toggle quote highlights (Shortcut: H)"
                >
                  <Highlighter className="h-3 w-3" />
                  <span>{showHighlights ? 'Highlights ON' : 'Highlights OFF'}</span>
                </button>
              )}
            </div>
            {sourceLoading ? (
              <div className="p-6 text-center text-xs text-muted">Loading full-text document...</div>
            ) : pages.length === 0 ? (
              <div className="p-8 rounded border border-default bg-subtle text-center space-y-2">
                <FileText className="h-8 w-8 mx-auto text-muted" />
                <p className="text-xs text-muted">
                  {activeFile ? 'No extracted text available for this file.' : 'No full text file attached for this record.'}
                </p>
                {!isReadOnly && (<Button asChild size="sm" variant="outline" className="text-xs"><a href={`/?screen=fulltexts&record=${record.id}`}>Attach / Manage in Full texts</a></Button>)}
              </div>
            ) : (
              <div tabIndex={0} role="region" aria-label="Full-text pages viewer" className="space-y-3 pr-1">
                {pages.map((pData) => (
                  <article key={pData.pageNumber} id={`pdf-page-${pData.pageNumber}`} className="p-4 rounded border border-default bg-surface space-y-2 shadow-xs">
                    <header className="flex items-center justify-between border-b border-default pb-1.5 text-xs text-muted">
                      <span className="font-semibold text-primary">Page {pData.pageNumber} of {pages.length}</span>
                    </header>
                    <div className="space-y-1.5 text-xs text-secondary leading-relaxed max-w-[80ch]">
                      <p>{renderTextWithHighlightedQuotes(pData.textRaw, quoteChecks.filter((q) => q.page == null || q.page === pData.pageNumber), hideAiForBlindMode, jumpToPage, showHighlights)}</p>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {viewMode === 'pdf' && (
          <div className="space-y-3 pt-3 border-t border-default flex-1 min-h-[500px]">
            {sourceLoading ? (
              <div className="p-6 text-center text-xs text-muted">Loading PDF document...</div>
            ) : isReadOnly ? (
              <OfflinePdfReaderSlot
                recordId={record.id} initialPage={activePdfPage ?? pdfHighlight?.pageNumber ?? 1} highlight={pdfHighlight}
                highlights={quoteChecks.filter((q) => q.quote && q.page).map((q) => {
                  const crit = activeProtocol?.criteria?.find((c) => c.code === q.criterionCode || c.code === `EC-${q.criterionCode?.replace(/^EC-?/i, '')}`);
                  return { pageNumber: q.page as number, quote: q.quote, matchStart: q.matchStart, matchEnd: q.matchEnd, matchType: q.matchType, similarityScore: q.similarityScore, criterionCode: q.criterionCode, label: crit?.title ? `${crit.code} · ${crit.title}` : q.criterionCode };
                })} hideAiForBlindMode={hideAiForBlindMode}
              />
            ) : activeFile?.deletedAt ? (
              <div className="p-8 rounded border border-default bg-subtle text-center space-y-3">
                <FileCheck className="h-8 w-8 mx-auto text-muted" />
                <p className="text-sm font-semibold text-primary">PDF Deleted</p>
                <p className="text-xs text-muted max-w-[60ch] mx-auto">PDF was deleted on {activeFile.deletedAt}. Extracted text is retained for quote verification in the Full text tab.</p>
                {doiUrl && (<Button asChild size="sm" variant="default" className="text-xs"><a href={doiUrl} target="_blank" rel="noopener noreferrer">Open Publisher Page <ExternalLink className="h-3 w-3 ml-1.5" /></a></Button>)}
                <div><a href={`/?screen=fulltexts&record=${record.id}`} className="text-xs text-muted hover:text-primary hover:underline">Manage files in Full texts screen</a></div>
              </div>
            ) : localPdfUrl ? (
              useInteractiveViewer ? (
                <div className="w-full h-[650px]">
                  <PdfCanvasViewer
                    pdfUrl={localPdfUrl} initialPage={activePdfPage ?? pdfHighlight?.pageNumber ?? 1} highlight={pdfHighlight}
                    highlights={quoteChecks.filter((q) => q.quote && q.page).map((q) => {
                      const crit = activeProtocol?.criteria?.find((c) => c.code === q.criterionCode || c.code === `EC-${q.criterionCode?.replace(/^EC-?/i, '')}`);
                      return { pageNumber: q.page as number, quote: q.quote, matchStart: q.matchStart, matchEnd: q.matchEnd, matchType: q.matchType, similarityScore: q.similarityScore, criterionCode: q.criterionCode, label: crit?.title ? `${crit.code} · ${crit.title}` : q.criterionCode };
                    })}
                    hideAiForBlindMode={hideAiForBlindMode} showHighlights={showHighlights} onFallbackToNative={() => handleSetInteractiveViewer(false)}
                  />
                </div>
              ) : (
                <div className="w-full h-[650px] flex flex-col gap-2">
                  <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => handleSetInteractiveViewer(true)} className="text-xs h-7">Canvas view</Button></div>
                  <iframe key={buildNativePdfFragmentUrl(localPdfUrl, activePdfPage ?? pdfHighlight?.pageNumber ?? null, pdfHighlight?.quote ?? null)} src={buildNativePdfFragmentUrl(localPdfUrl, activePdfPage ?? pdfHighlight?.pageNumber ?? null, pdfHighlight?.quote ?? null)} className="w-full flex-1 rounded border border-default bg-surface" title="PDF document viewer" />
                </div>
              )
            ) : (
              <div className="p-8 rounded border border-default bg-subtle text-center space-y-3">
                <FileCheck className="h-8 w-8 mx-auto text-muted" />
                <p className="text-sm font-semibold text-primary">No Local PDF File</p>
                <p className="text-xs text-muted max-w-[60ch] mx-auto">{doiUrl ? 'No PDF file is stored locally for this record. You can view the publisher page via DOI.' : 'No local file or DOI is registered for this record.'}</p>
                {doiUrl && (<Button asChild size="sm" variant="default" className="text-xs"><a href={doiUrl} target="_blank" rel="noopener noreferrer">Open Publisher Page <ExternalLink className="h-3 w-3 ml-1.5" /></a></Button>)}
                <div><a href={`/?screen=fulltexts&record=${record.id}`} className="text-xs text-muted hover:text-primary hover:underline">Manage files in Full texts screen</a></div>
              </div>
            )}
          </div>
        )}

        {(record.authorKeywords || record.indexTerms) && (
          <div className="text-xs text-muted space-y-1 pt-2 border-t border-default">
            {record.authorKeywords && <div><strong>Author keywords:</strong> {record.authorKeywords}</div>}
            {record.indexTerms && <div><strong>Index terms:</strong> {record.indexTerms}</div>}
          </div>
        )}
      </div>
    </section>
  );
}
