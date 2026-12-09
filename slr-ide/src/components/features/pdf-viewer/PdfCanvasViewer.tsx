'use client';

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import type { PdfItemRect } from '@/lib/pdf/pdf-geometry-join';
import {
  buildNativePdfFragmentUrl,
  extractPdfSearchSnippet,
} from '@/lib/pdf/pdf-viewport-rects';
import { getCriterionHighlightStyle } from '@/lib/pdf/quote-colors';
import { usePdfDocLoader } from '@/hooks/pdf-viewer/usePdfLoader';
import { computePageQuoteHighlights, usePdfPageRenderer } from '@/hooks/pdf-viewer/usePdfPageRenderer';
import { useSyncedPdfNavigation } from '@/hooks/pdf-viewer/useSyncedPdfNavigation';
import { usePdfDocumentSearch } from '@/hooks/pdf-viewer/usePdfDocumentSearch';
import { PdfViewerToolbar } from './PdfViewerToolbar';
import { PdfHighlightBanners, PdfPageHighlightLayer } from './PdfHighlightOverlay';
import { findMatchingPageInPdfDoc, selectDomRangeInWindow } from './pdf-viewer-geometry';
import {
  type PdfHighlightSpan,
  type PdfCanvasViewerProps,
} from './pdf-viewer-types';

export type { PdfHighlightSpan, PdfCanvasViewerProps };

function readViewerModePref(): 'interactive' | 'native' {
  if (typeof window === 'undefined') return 'interactive';
  try {
    return window.localStorage.getItem('slr_pdf_viewer_mode') === 'native' ? 'native' : 'interactive';
  } catch {
    return 'interactive';
  }
}

function writeViewerModePref(mode: 'interactive' | 'native'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem('slr_pdf_viewer_mode', mode);
  } catch {
    // ignore storage errors
  }
}

function buildQuoteKey(q: PdfHighlightSpan): string {
  return `${q.pageNumber}:${q.quote ?? ''}:${q.matchStart ?? ''}:${q.matchEnd ?? ''}:${q.source ?? ''}`;
}

function isQuoteAllowedInMode(q: PdfHighlightSpan, hideAiForBlindMode: boolean): boolean {
  if (!hideAiForBlindMode) return true;
  return q.source === 'reviewer' || q.source === 'manual';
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
}: PdfCanvasViewerProps): React.ReactElement {
  const nativeAllowed = !disableNativeFallback && Boolean(pdfUrl);
  const [retryCount, setRetryCount] = useState<number>(0);
  const { pdfDoc, numPages, loading, loadError } = usePdfDocLoader(pdfUrl, pdfData, retryCount);
  const [currentPage, setCurrentPage] = useState<number>(initialPage && initialPage > 0 ? initialPage : 1);
  const [scale, setScale] = useState<number>(1.2);
  const [viewerMode, setViewerMode] = useState<'interactive' | 'native'>(() =>
    nativeAllowed && readViewerModePref() === 'native' ? 'native' : 'interactive'
  );

  const [activeQuoteIdx, setActiveQuoteIdx] = useState<number>(0);
  const [followExplicitHighlight, setFollowExplicitHighlight] = useState<boolean>(true);
  const [highlightRects, setHighlightRects] = useState<readonly PdfItemRect[]>([]);
  const [highlightUnavailable, setHighlightUnavailable] = useState<boolean>(false);
  const [isScanningPages, setIsScanningPages] = useState<boolean>(false);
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
  const { renderedPage, viewportDims } = usePdfPageRenderer({
    pdfDoc,
    currentPage,
    numPages,
    scale,
    loading,
    viewerMode: effectiveViewerMode,
    loadError,
    canvasRef,
    textLayerRef,
    pageContainerRef,
  });
  const {
    pageMatchRects: searchMatches,
    activePageMatchIdx: searchMatchIdx,
    totalDocMatches,
    globalMatchIdx,
    goNextMatch,
    goPrevMatch,
  } = usePdfDocumentSearch({ pdfDoc, numPages, currentPage, renderedPage, searchQuery, setCurrentPage });

  const allQuotes = useMemo(() => {
    const base = highlights.length > 0 ? highlights : (highlight ? [highlight] : []);
    return base.filter((q) => isQuoteAllowedInMode(q, hideAiForBlindMode));
  }, [highlights, highlight, hideAiForBlindMode]);

  const filteredExplicitHighlight = useMemo(() => {
    if (!highlight) return null;
    return isQuoteAllowedInMode(highlight, hideAiForBlindMode) ? highlight : null;
  }, [highlight, hideAiForBlindMode]);

  const activeQuote = (followExplicitHighlight ? filteredExplicitHighlight : null) ?? allQuotes[activeQuoteIdx] ?? null;

  useEffect(() => {
    setCurrentPage(initialPage && initialPage > 0 ? initialPage : 1);
    setActiveQuoteIdx(0);
  }, [pdfUrl, pdfData, initialPage]);

  useEffect(() => {
    if (numPages > 0) {
      setCurrentPage((prev) => Math.min(Math.max(1, prev), numPages));
    }
  }, [numPages]);

  useEffect(() => {
    setActiveQuoteIdx((prev) => {
      if (allQuotes.length === 0) return 0;
      return Math.min(prev, allQuotes.length - 1);
    });
  }, [allQuotes.length]);

  const isSyncingScrollRef = useSyncedPdfNavigation({
    currentPage,
    setCurrentPage,
    controlledPage,
    onPageChange,
    scrollRatio,
    scrollContainerRef,
  });

  useEffect(() => {
    scannedQuoteKeyRef.current = null;
    setRelocatedQuotePage(null);
    setIsScanningPages(false);
    setFollowExplicitHighlight(true);
    if (!filteredExplicitHighlight) return;
    const idx = allQuotes.findIndex(
      (q) => q.quote === filteredExplicitHighlight.quote && q.pageNumber === filteredExplicitHighlight.pageNumber
    );
    if (idx >= 0) setActiveQuoteIdx(idx);
    if (filteredExplicitHighlight.pageNumber > 0) setCurrentPage(filteredExplicitHighlight.pageNumber);
  }, [filteredExplicitHighlight, allQuotes]);

  const triggerFallbackCopy = useCallback((quote?: string) => {
    setHighlightUnavailable(true);
    setHighlightRects([]);
    setSelectedText('');
    setIsScanningPages(false);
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
    if (!activeQuote) {
      setHighlightRects([]);
      setHighlightUnavailable(false);
      setIsScanningPages(false);
      setSelectedText('');
      return;
    }

    const quoteKey = buildQuoteKey(activeQuote);
    const effectivePage = relocatedQuotePage?.key === quoteKey ? relocatedQuotePage.page : activeQuote.pageNumber;
    if (effectivePage > 0 && currentPage !== effectivePage) {
      setHighlightRects([]);
      setHighlightUnavailable(false);
      setIsScanningPages(false);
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
      setIsScanningPages(false);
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
      setIsScanningPages(true);
      setHighlightUnavailable(false);
      void findMatchingPageInPdfDoc(pdfDoc, numPages, currentPage, activeQuote.quote, () => cancelled).then((p) => {
        if (cancelled) return;
        setIsScanningPages(false);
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
  }, [renderedPage, currentPage, activeQuote, relocatedQuotePage, pdfDoc, numPages, triggerFallbackCopy]);

  const handleToggleMode = (next: 'interactive' | 'native') => {
    if (!nativeAllowed && next === 'native') return;
    setViewerMode(next);
    writeViewerModePref(next);
    if (next === 'native') {
      onFallbackToNative?.();
    } else if (loadError) {
      setRetryCount((prev) => prev + 1);
    }
  };

  if (loadError && !nativeAllowed) {
    return (
      <div className="p-4 rounded border border-destructive/40 bg-destructive/10 text-xs text-destructive space-y-2">
        <div className="font-semibold">Unable to render PDF document</div>
        <div>{loadError}</div>
        {onReplacePdf && (
          <button
            type="button"
            onClick={onReplacePdf}
            className="px-2.5 py-1 rounded border border-border bg-card text-foreground text-xs h-7 cursor-pointer"
          >
            Load another PDF
          </button>
        )}
      </div>
    );
  }

  if (nativeAllowed && (viewerMode === 'native' || loadError)) {
    const fallbackSrc = buildNativePdfFragmentUrl(pdfUrl!, currentPage, activeQuote?.quote ?? null);
    return (
      <div className="flex flex-col h-full gap-2">
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-secondary/40 border-b border-border text-xs text-muted-foreground">
          <div className="flex items-center gap-2 min-w-0">
            <span className="shrink-0">Native viewer fallback active</span>
            {loadError && (
              <span className="truncate text-[11px] text-destructive" title={loadError}>
                ({loadError})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => handleToggleMode('interactive')}
            className="px-2.5 py-1 rounded border border-border bg-card hover:bg-secondary text-foreground text-xs h-7 shrink-0 cursor-pointer"
          >
            {loadError ? 'Retry interactive viewer' : 'Try interactive viewer'}
          </button>
        </div>
        <iframe
          key={fallbackSrc}
          src={fallbackSrc}
          className="w-full flex-1 min-h-[400px] border-none bg-card"
          title="PDF document viewer"
        />
      </div>
    );
  }

  const highlightStyle = getCriterionHighlightStyle(activeQuote?.criterionCode ?? activeQuote?.label);

  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
          e.preventDefault();
          e.stopPropagation();
          setSearchOpen(true);
        }
      }}
      className="flex flex-col h-full bg-card overflow-hidden focus:outline-none"
      data-testid="pdf-canvas-viewer-container"
    >
      <PdfViewerToolbar
        currentPage={currentPage}
        numPages={numPages}
        scale={scale}
        onPageChange={setCurrentPage}
        onScaleChange={setScale}
        onToggleNative={() => handleToggleMode('native')}
        hideNativeToggle={!nativeAllowed}
        totalQuotes={allQuotes.length}
        currentQuoteIndex={activeQuoteIdx}
        activeCriterionCode={activeQuote?.criterionCode ?? activeQuote?.label ?? null}
        onPrevQuote={() => {
          const nextIdx = (activeQuoteIdx - 1 + allQuotes.length) % allQuotes.length;
          scannedQuoteKeyRef.current = null;
          setRelocatedQuotePage(null);
          setFollowExplicitHighlight(false);
          setActiveQuoteIdx(nextIdx);
          if (allQuotes[nextIdx]?.pageNumber) setCurrentPage(allQuotes[nextIdx]!.pageNumber);
        }}
        onNextQuote={() => {
          const nextIdx = (activeQuoteIdx + 1) % allQuotes.length;
          scannedQuoteKeyRef.current = null;
          setRelocatedQuotePage(null);
          setFollowExplicitHighlight(false);
          setActiveQuoteIdx(nextIdx);
          if (allQuotes[nextIdx]?.pageNumber) setCurrentPage(allQuotes[nextIdx]!.pageNumber);
        }}
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        searchMatchIndex={globalMatchIdx}
        totalSearchMatches={totalDocMatches}
        onToggleSearch={setSearchOpen}
        onSearchQueryChange={setSearchQuery}
        onPrevMatch={goPrevMatch}
        onNextMatch={goNextMatch}
      />
      <PdfHighlightBanners
        activeQuote={activeQuote}
        highlightRects={highlightRects}
        highlightUnavailable={highlightUnavailable}
        isScanningPages={isScanningPages}
        highlightStyle={highlightStyle}
        selectedText={selectedText}
      />

      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          if (isSyncingScrollRef.current || !onScrollRatioChange) return;
          const maxScroll = e.currentTarget.scrollHeight - e.currentTarget.clientHeight;
          if (maxScroll > 0) onScrollRatioChange(e.currentTarget.scrollTop / maxScroll);
        }}
        className="flex-1 overflow-auto p-4 flex justify-center bg-secondary/20"
      >
        {loading ? (
          <div className="m-auto text-xs text-muted-foreground">Loading PDF document…</div>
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
              highlightStyle={highlightStyle}
            />
            <div ref={textLayerRef} className="textLayer select-text" data-testid="pdf-text-layer" />
          </div>
        )}
      </div>
    </div>
  );
}
