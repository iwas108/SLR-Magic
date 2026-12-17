'use client';

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import type { PdfItemRect } from '@/domain/fulltext/pdf-geometry-join';
import {
  buildNativePdfFragmentUrl,
  extractPdfSearchSnippet,
} from '@/domain/fulltext/pdf-viewport-rects';
import { Button } from './Button';
import { PdfViewerToolbar } from './PdfViewerToolbar';
import { PdfHighlightBanners, PdfPageHighlightLayer } from './PdfHighlightOverlay';
import { usePdfDocLoader } from './usePdfLoader';
import { computePageQuoteHighlights, usePdfPageRenderer } from './usePdfPageRenderer';
import { useSyncedPdfNavigation } from './useSyncedPdfNavigation';
import { usePdfDocumentSearch } from './usePdfDocumentSearch';
import { findMatchingPageInPdfDoc, selectDomRangeInWindow } from './pdf-viewer-geometry';
import { safeStorageGet, safeStorageSet } from '@/ui/lib/workbench-mode';
import { getCriterionHighlightStyle } from '@/ui/theme/quote-colors';
import {
  type PdfHighlightSpan,
  type PdfCanvasViewerProps,
} from './pdf-viewer-types';

export type { PdfHighlightSpan, PdfCanvasViewerProps };

function buildQuoteKey(q: PdfHighlightSpan): string {
  return `${q.pageNumber}:${q.quote}:${q.matchStart ?? ''}:${q.matchEnd ?? ''}`;
}

export function PdfCanvasViewer({
  pdfUrl,
  pdfData,
  initialPage = 1,
  highlight,
  highlights = [],
  disableNativeFallback = false,
  onReplacePdf,
  onFallbackToNative,
  onPageChange,
  controlledPage,
  scrollRatio,
  onScrollRatioChange,
  hideAiForBlindMode = false,
  showHighlights = true,
}: PdfCanvasViewerProps): React.ReactElement {
  const hideHighlights = hideAiForBlindMode || !showHighlights;
  const nativeAllowed = !disableNativeFallback && Boolean(pdfUrl);
  const { pdfDoc, numPages, loading, loadError } = usePdfDocLoader(pdfUrl, pdfData);
  const [currentPage, setCurrentPage] = useState<number>(initialPage && initialPage > 0 ? initialPage : 1);
  const [scale, setScale] = useState<number>(1.2);
  const [viewerMode, setViewerMode] = useState<'interactive' | 'native'>(() =>
    nativeAllowed && safeStorageGet('slr_pdf_viewer_mode') === 'native' ? 'native' : 'interactive'
  );

  const [activeQuoteIdx, setActiveQuoteIdx] = useState<number>(0);
  const [highlightRects, setHighlightRects] = useState<readonly PdfItemRect[]>([]);
  const [highlightUnavailable, setHighlightUnavailable] = useState<boolean>(false);
  const [selectedText, setSelectedText] = useState<string>('');
  const [relocatedQuotePage, setRelocatedQuotePage] = useState<{ key: string; page: number } | null>(null);

  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageContainerRef = useRef<HTMLDivElement | null>(null);
  const scannedQuoteKeyRef = useRef<string | null>(null);
  const searchOpenRef = useRef<boolean>(searchOpen);
  searchOpenRef.current = searchOpen;

  const effectiveViewerMode = nativeAllowed ? viewerMode : 'interactive';
  const { renderedPage, viewportDims } = usePdfPageRenderer({ pdfDoc, currentPage, numPages, scale, loading, viewerMode: effectiveViewerMode, loadError, canvasRef, textLayerRef, pageContainerRef });
  const { pageMatchRects: searchMatches, activePageMatchIdx: searchMatchIdx, totalDocMatches, globalMatchIdx, goNextMatch, goPrevMatch } = usePdfDocumentSearch({ pdfDoc, numPages, currentPage, renderedPage, searchQuery, setCurrentPage });

  const allQuotes = useMemo(() => {
    if (hideHighlights) return [];
    if (highlights.length > 0) return highlights;
    return highlight ? [highlight] : [];
  }, [highlights, highlight, hideHighlights]);

  const activeQuote = allQuotes[activeQuoteIdx] ?? (hideHighlights ? null : highlight);

  const isSyncingScrollRef = useSyncedPdfNavigation({ currentPage, setCurrentPage, controlledPage, onPageChange, scrollRatio, scrollContainerRef });

  useEffect(() => {
    scannedQuoteKeyRef.current = null;
    setRelocatedQuotePage(null);
    setActiveQuoteIdx(0);
    setHighlightRects([]);
    setHighlightUnavailable(false);
    setSelectedText('');
    setSearchOpen(false);
    setSearchQuery('');
    setCurrentPage(initialPage && initialPage > 0 ? initialPage : 1);
  }, [pdfUrl, pdfData]);

  useEffect(() => {
    scannedQuoteKeyRef.current = null;
    setRelocatedQuotePage(null);
    if (!highlight || hideHighlights) return;
    const idx = allQuotes.findIndex(
      (q) => q.quote === highlight.quote && q.pageNumber === highlight.pageNumber
    );
    if (idx >= 0) setActiveQuoteIdx(idx);
    if (highlight.pageNumber > 0) setCurrentPage(highlight.pageNumber);
    if (highlight.quote) {
      const snippet = extractPdfSearchSnippet(highlight.quote) || highlight.quote.slice(0, 60);
      if (snippet) {
        setSearchQuery(snippet);
        setSearchOpen(true);
      }
    }
  }, [highlight, allQuotes, hideHighlights]);

  const triggerFallbackCopy = useCallback((quote?: string) => {
    setHighlightUnavailable(true);
    setHighlightRects([]);
    setSelectedText('');
    if (quote && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      const snippet = extractPdfSearchSnippet(quote);
      void navigator.clipboard.writeText(snippet || quote).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const activeMatch = searchMatches[searchMatchIdx];
    const scrollEl = scrollContainerRef.current;
    const pageEl = pageContainerRef.current;
    if (activeMatch && scrollEl && pageEl) {
      const targetTop = Math.max(0, pageEl.offsetTop + activeMatch.y - scrollEl.clientHeight * 0.35);
      if (typeof scrollEl.scrollTo === 'function') scrollEl.scrollTo({ top: targetTop, behavior: 'smooth' });
      else scrollEl.scrollTop = targetTop;
    }
  }, [searchMatches, searchMatchIdx]);

  useEffect(() => {
    if (!renderedPage || renderedPage.pageNumber !== currentPage) return;
    if (hideHighlights || !activeQuote) {
      setHighlightRects([]);
      setHighlightUnavailable(false);
      setSelectedText('');
      return;
    }

    const quoteKey = buildQuoteKey(activeQuote);
    const effectivePage = relocatedQuotePage?.key === quoteKey ? relocatedQuotePage.page : activeQuote.pageNumber;
    if (effectivePage > 0 && currentPage !== effectivePage) {
      setHighlightRects([]);
      setHighlightUnavailable(false);
      setSelectedText('');
      return;
    }

    const { mergedRects, primaryRange } = computePageQuoteHighlights(
      renderedPage,
      activeQuote,
      pageContainerRef.current
    );
    if (mergedRects.length > 0) {
      setHighlightRects(mergedRects);
      setHighlightUnavailable(false);
      setSelectedText(selectDomRangeInWindow(primaryRange, searchOpenRef.current));
      const scrollEl = scrollContainerRef.current;
      const pageEl = pageContainerRef.current;
      if (scrollEl && pageEl) {
        const targetTop = Math.max(0, pageEl.offsetTop + mergedRects[0]!.y - scrollEl.clientHeight * 0.35);
        if (typeof scrollEl.scrollTo === 'function') scrollEl.scrollTo({ top: targetTop, behavior: 'smooth' });
        else scrollEl.scrollTop = targetTop;
      }
      return;
    }

    let cancelled = false;
    if (scannedQuoteKeyRef.current !== quoteKey && activeQuote.quote && pdfDoc && numPages > 1) {
      scannedQuoteKeyRef.current = quoteKey;
      void findMatchingPageInPdfDoc(pdfDoc, numPages, currentPage, activeQuote.quote, () => cancelled).then((p) => {
        if (cancelled) return;
        if (p !== null) {
          setRelocatedQuotePage({ key: quoteKey, page: p });
          setCurrentPage(p);
        } else {
          triggerFallbackCopy(activeQuote.quote);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    triggerFallbackCopy(activeQuote.quote);
    return undefined;
  }, [renderedPage, currentPage, activeQuote, hideHighlights, relocatedQuotePage, pdfDoc, numPages, triggerFallbackCopy]);

  const handleToggleMode = (next: 'interactive' | 'native') => {
    if (!nativeAllowed && next === 'native') return;
    setViewerMode(next);
    safeStorageSet('slr_pdf_viewer_mode', next);
    if (next === 'native') onFallbackToNative?.();
  };

  if (loadError && !nativeAllowed) {
    return (
      <div className="p-4 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-xs text-[var(--status-error-text)] space-y-2">
        <div className="font-semibold">Unable to render PDF document</div>
        <div>{loadError}</div>
        {onReplacePdf && <Button size="sm" variant="outline" onClick={onReplacePdf} className="text-xs h-7">Load another PDF</Button>}
      </div>
    );
  }

  if (nativeAllowed && (viewerMode === 'native' || loadError)) {
    const fallbackSrc = buildNativePdfFragmentUrl(pdfUrl!, currentPage, activeQuote?.quote ?? null);
    return (
      <div className="flex flex-col h-full gap-2">
        <div className="flex items-center justify-between text-xs text-muted">
          <span>Native viewer fallback active</span>
          <Button size="sm" variant="outline" onClick={() => handleToggleMode('interactive')} className="text-xs h-7">
            Try interactive viewer
          </Button>
        </div>
        <iframe key={fallbackSrc} src={fallbackSrc} className="w-full h-full min-h-[600px] rounded border border-default bg-surface" title="PDF document viewer" />
      </div>
    );
  }

  const highlightStyle = getCriterionHighlightStyle(activeQuote?.criterionCode ?? activeQuote?.label);

  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); e.stopPropagation(); setSearchOpen(true); }
      }}
      className="flex flex-col h-full rounded border border-default bg-surface overflow-hidden focus:outline-none"
      data-testid="pdf-canvas-viewer-container"
    >
      <PdfViewerToolbar
        currentPage={currentPage} numPages={numPages} scale={scale}
        onPageChange={setCurrentPage} onScaleChange={setScale} onToggleNative={() => handleToggleMode('native')}
        hideNativeToggle={!nativeAllowed} totalQuotes={allQuotes.length} currentQuoteIndex={activeQuoteIdx}
        activeCriterionCode={activeQuote?.criterionCode ?? activeQuote?.label ?? null}
        onPrevQuote={() => {
          const idx = (activeQuoteIdx - 1 + allQuotes.length) % allQuotes.length;
          scannedQuoteKeyRef.current = null; setRelocatedQuotePage(null); setActiveQuoteIdx(idx);
          if (allQuotes[idx]?.pageNumber) setCurrentPage(allQuotes[idx].pageNumber);
        }}
        onNextQuote={() => {
          const idx = (activeQuoteIdx + 1) % allQuotes.length;
          scannedQuoteKeyRef.current = null; setRelocatedQuotePage(null); setActiveQuoteIdx(idx);
          if (allQuotes[idx]?.pageNumber) setCurrentPage(allQuotes[idx].pageNumber);
        }}
        searchOpen={searchOpen} searchQuery={searchQuery} searchMatchIndex={globalMatchIdx}
        totalSearchMatches={totalDocMatches} onToggleSearch={setSearchOpen} onSearchQueryChange={setSearchQuery} onPrevMatch={goPrevMatch} onNextMatch={goNextMatch}
      />
      <PdfHighlightBanners hideAiForBlindMode={hideHighlights} activeQuote={activeQuote} highlightRects={highlightRects} highlightUnavailable={highlightUnavailable} highlightStyle={highlightStyle} selectedText={selectedText} />

      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          if (isSyncingScrollRef.current || !onScrollRatioChange) return;
          const maxScroll = e.currentTarget.scrollHeight - e.currentTarget.clientHeight;
          if (maxScroll > 0) onScrollRatioChange(e.currentTarget.scrollTop / maxScroll);
        }}
        className="flex-1 overflow-auto p-4 flex justify-center bg-subtle"
      >
        {loading ? (
          <div className="m-auto text-xs text-muted">Loading PDF document…</div>
        ) : (
          <div
            ref={pageContainerRef}
            className="relative shadow-md bg-white shrink-0"
            style={{ width: viewportDims.width, height: viewportDims.height }}
            id="pdf-canvas-container"
          >
            <canvas ref={canvasRef} className="block" />
            <PdfPageHighlightLayer
              searchMatches={searchMatches}
              searchMatchIdx={searchMatchIdx}
              highlightRects={highlightRects}
              hideAiForBlindMode={hideHighlights}
              highlightStyle={highlightStyle}
            />
            <div ref={textLayerRef} className="textLayer select-text" data-testid="pdf-text-layer" />
          </div>
        )}
      </div>
    </div>
  );
}
