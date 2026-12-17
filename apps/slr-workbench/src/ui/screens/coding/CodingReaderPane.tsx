'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { BookOpen, FileText, Quote } from 'lucide-react';
import { SourceLinks } from '@/ui/components/SourceLinks';
import { Badge } from '@/ui/components/Badge';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import { PdfCanvasViewer, type PdfHighlightSpan } from '@/ui/components/PdfCanvasViewer';
import { OfflinePdfReaderSlot } from '@/ui/components/OfflinePdfReaderSlot';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { flashHighlightElement } from './coding-flag-navigation';
import { CodingFulltextView } from './CodingFulltextView';
import type { CodebookFieldDef } from '@/domain/coding/validate';
import type { CodingWorkbenchItem } from './types';

export function CodingReaderPane(props: {
  readonly item: CodingWorkbenchItem | null;
  readonly hideAiForBlindMode?: boolean;
  readonly fullTextLoading?: boolean;
  readonly highlight?: PdfHighlightSpan | null;
  readonly jumpToPageRequest?: { readonly pageNumber: number; readonly nonce: number } | null;
  readonly focusEvidenceRequest?: { readonly evidenceId: string; readonly nonce: number } | null;
  readonly codebookFields?: readonly CodebookFieldDef[];
  readonly onCiteSelectedQuote?: (fieldId: string, quote: string, pageNumber: number) => void;
  readonly onHighlightChange?: (hl: PdfHighlightSpan | null) => void;
}): React.ReactElement {
  const {
    item,
    hideAiForBlindMode = false,
    fullTextLoading = false,
    highlight: controlledHighlight,
    jumpToPageRequest,
    focusEvidenceRequest,
    codebookFields,
    onCiteSelectedQuote,
  } = props;
  const { isReadOnly } = useWorkbenchMode();
  const [viewMode, setViewMode] = useState<'abstract' | 'fulltext' | 'quotes' | 'pdf'>('fulltext');
  const [pdfPage, setPdfPage] = useState<number>(1);
  const [internalHighlight, setInternalHighlight] = useState<PdfHighlightSpan | null>(null);

  const activeHighlight = controlledHighlight ?? internalHighlight;

  useEffect(() => {
    setInternalHighlight(null);
    setPdfPage(controlledHighlight?.pageNumber ?? 1);
  }, [item?.record.id, controlledHighlight?.pageNumber]);

  useEffect(() => {
    if (controlledHighlight) {
      setViewMode('pdf');
      setPdfPage(controlledHighlight.pageNumber);
    }
  }, [controlledHighlight]);

  useEffect(() => {
    if (!jumpToPageRequest) return;
    setPdfPage(jumpToPageRequest.pageNumber);
    setViewMode('fulltext');
    const timer = window.setTimeout(() => {
      document.getElementById(`coding-page-${jumpToPageRequest.pageNumber}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [jumpToPageRequest]);

  useEffect(() => {
    if (!focusEvidenceRequest) return;
    setViewMode('quotes');
    const eid = focusEvidenceRequest.evidenceId.replace(/["\\]/g, '\\$&');
    const timer = window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-reader-evidence-id="${eid}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      flashHighlightElement(el);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [focusEvidenceRequest]);

  const isHumanRecord = item?.codingRecord?.coderType === 'HUMAN';
  const evidence =
    hideAiForBlindMode && !isHumanRecord
      ? []
      : (item?.codingRecord?.payload.evidence ?? []);

  const evidenceHighlights = useMemo<PdfHighlightSpan[]>(() => {
    return evidence.map((ev) => ({
      pageNumber: ev.page ?? 1,
      quote: ev.quote,
      criterionCode: 'CODING',
      criterionLabel: ev.location ? `Evidence ${ev.id}: ${ev.location}` : `Evidence ${ev.id}`,
    }));
  }, [evidence]);

  if (!item) {
    return (
      <div className="p-8 text-center text-sm text-muted">
        No paper selected. Select a paper from the queue on the left to view full text and coded quotes.
      </div>
    );
  }

  const { record } = item;

  const handleShowEvidenceInPdf = (ev: (typeof evidence)[number]): void => {
    const hl: PdfHighlightSpan = {
      pageNumber: ev.page ?? 1,
      quote: ev.quote,
      criterionCode: 'CODING',
      criterionLabel: ev.location ? `Evidence ${ev.id}: ${ev.location}` : `Evidence ${ev.id}`,
    };
    if (props.onHighlightChange) {
      props.onHighlightChange(hl);
    } else {
      setInternalHighlight(hl);
    }
    setPdfPage(ev.page ?? 1);
    setViewMode('pdf');
  };

  const jumpToPage = (pageNum: number): void => {
    setPdfPage(pageNum);
    if (viewMode === 'pdf') return;
    setViewMode('fulltext');
    setTimeout(() => {
      const el = document.getElementById(`coding-page-${pageNum}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  return (
    <section
      aria-labelledby="coding-reader-heading"
      className="flex flex-col h-full bg-surface overflow-hidden"
    >
      <div className="p-2.5 border-b border-default bg-subtle flex flex-wrap items-center justify-between gap-2 shrink-0 select-none">
        <div
          role="tablist"
          aria-label="Reader view mode"
          className="inline-flex rounded border border-default p-0.5 bg-surface text-xs"
        >
          {(
            [
              { id: 'abstract', label: 'Abstract', icon: BookOpen },
              { id: 'fulltext', label: 'Full text', icon: FileText },
              { id: 'quotes', label: `Evidence (${evidence.length})`, icon: Quote },
              { id: 'pdf', label: 'PDF', icon: FileText },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setViewMode(tab.id)}
                className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                  active ? 'bg-accent text-accent-contrast font-semibold shadow-xs' : 'text-muted hover:text-primary'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <SourceLinks
          projectId={record.projectId}
          doi={record.doi}
          activeFileId={item.activeFileId}
        />
      </div>

      <div
        tabIndex={0}
        aria-label="Paper reading area"
        data-identifier="paper-reading-area"
        className="flex-1 overflow-y-auto p-5 space-y-4 focus:outline-none focus:ring-1 focus:ring-accent"
      >
        <div className="space-y-1.5 border-b border-default pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted" data-identifier="true">
              ID: {record.id.length > 12 ? record.id.slice(-8) : record.id}
            </span>
            {record.year && (
              <Badge variant="secondary" className="text-xs">
                {record.year}
              </Badge>
            )}
            {record.venue && (
              <Badge variant="outline" className="text-xs">
                {record.venue}
              </Badge>
            )}
          </div>
          <h2 id="coding-reader-heading" className="text-base font-semibold leading-snug text-primary">{record.title}</h2>
          <p className="text-xs text-muted">
            <strong>Authors:</strong> {record.authors || 'Unknown authors'}{record.doi ? <> · DOI: <span className="font-mono">{record.doi}</span></> : null}
          </p>
        </div>
        {viewMode === 'abstract' && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Source Abstract</h3>
            <div className="p-4 rounded border border-default bg-subtle text-base leading-[1.6] whitespace-pre-wrap max-w-[80ch] text-primary">
              {record.abstract || 'No abstract recorded for this paper.'}
            </div>
          </div>
        )}

        {viewMode === 'fulltext' && (
          <CodingFulltextView
            item={item}
            loading={fullTextLoading}
            codebookFields={codebookFields}
            onCiteSelectedQuote={onCiteSelectedQuote}
          />
        )}

        {viewMode === 'pdf' && (
          <div className="h-full flex flex-col space-y-2">
            {isReadOnly ? (
              <OfflinePdfReaderSlot recordId={record.id} initialPage={pdfPage} highlight={activeHighlight} highlights={evidenceHighlights} hideAiForBlindMode={hideAiForBlindMode} onPageChange={setPdfPage} containerClassName="flex-1 min-h-[500px]" />
            ) : item.activeFileId ? (
              <div className="flex-1 min-h-[500px]">
                <PdfCanvasViewer pdfUrl={`/api/projects/${record.projectId}/fulltexts/files/${item.activeFileId}`} initialPage={pdfPage} highlight={activeHighlight} highlights={evidenceHighlights} hideAiForBlindMode={hideAiForBlindMode} onPageChange={setPdfPage} />
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted italic">No PDF file attached to this record.</div>
            )}
          </div>
        )}

        {viewMode === 'quotes' && (
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Coded Evidence Quotes ({evidence.length})
            </h3>
            {evidence.length === 0 ? (
              <p className="text-xs text-muted italic">No evidence quotes extracted yet. Run Stage 4 coding to extract evidence.</p>
            ) : (
              <div className="space-y-2.5">
                {evidence.map((ev) => {
                  const verified = ev.quote_verified ?? 'EXACT';
                  const pageNum = ev.page ?? null;
                  const badgeStatus = verified === 'EXACT' || verified === 'NORMALISED' ? 'include'
                    : verified === 'FUZZY' || verified === 'ELLIPSIS' || verified === 'TABLE_CELLS' || verified === 'CHECK_IN_PDF_VISUAL' ? 'needs_review' : 'exclude';
                  return (
                    <div key={ev.id} data-reader-evidence-id={ev.id} className="p-3 rounded border border-default bg-subtle space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-primary font-mono">{ev.id}</span>
                          <span className="text-muted">· {ev.location}</span>
                          {pageNum && (
                            <button type="button" onClick={() => jumpToPage(pageNum)} className="text-accent underline text-xs hover:opacity-80 cursor-pointer">
                              Jump to Page {pageNum}
                            </button>
                          )}
                          {(item.activeFileId || isReadOnly) && (
                            <button type="button" data-testid={`btn-coding-show-in-pdf-${ev.id}`} onClick={() => handleShowEvidenceInPdf(ev)}
                              className="text-xs px-2 py-0.5 rounded border border-default bg-surface hover:bg-subtle text-primary font-medium cursor-pointer">
                              Show in PDF
                            </button>
                          )}
                        </div>
                        <StatusBadge status={badgeStatus} label={formatEnumLabel(verified)} />
                      </div>
                      <p className="text-xs text-primary italic font-serif leading-relaxed">&ldquo;{ev.quote}&rdquo;</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
