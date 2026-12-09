'use client';

import React, { useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Search,
  X,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { getCriterionHighlightStyle } from '@/lib/pdf/quote-colors';

export interface PdfViewerToolbarProps {
  readonly currentPage: number;
  readonly numPages: number;
  readonly scale: number;
  readonly onPageChange: (page: number) => void;
  readonly onScaleChange: (scale: number) => void;
  readonly onToggleNative: () => void;
  readonly hideNativeToggle?: boolean;
  readonly totalQuotes: number;
  readonly currentQuoteIndex: number;
  readonly activeCriterionCode?: string | null;
  readonly onPrevQuote?: () => void;
  readonly onNextQuote?: () => void;
  readonly searchOpen: boolean;
  readonly searchQuery: string;
  readonly searchMatchIndex: number;
  readonly totalSearchMatches: number;
  readonly onToggleSearch: (open: boolean) => void;
  readonly onSearchQueryChange: (query: string) => void;
  readonly onPrevMatch?: () => void;
  readonly onNextMatch?: () => void;
}

export function PdfViewerToolbar({
  currentPage,
  numPages,
  scale,
  onPageChange,
  onScaleChange,
  onToggleNative,
  hideNativeToggle = false,
  totalQuotes,
  currentQuoteIndex,
  activeCriterionCode,
  onPrevQuote,
  onNextQuote,
  searchOpen,
  searchQuery,
  searchMatchIndex,
  totalSearchMatches,
  onToggleSearch,
  onSearchQueryChange,
  onPrevMatch,
  onNextMatch,
}: PdfViewerToolbarProps): React.ReactElement {
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }
  }, [searchOpen]);

  const style = getCriterionHighlightStyle(activeCriterionCode);

  return (
    <div
      className="flex flex-col border-b border-border bg-secondary/40 text-xs select-none shrink-0"
      data-testid="pdf-viewer-toolbar"
    >
      <div className="flex flex-wrap items-center justify-between px-2.5 py-1.5 gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            className="h-7 px-2 rounded border border-border bg-card hover:bg-secondary disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Previous page"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono text-muted-foreground text-[11px]">
            Page {currentPage} of {numPages || '…'}
          </span>
          <button
            type="button"
            disabled={currentPage >= numPages}
            onClick={() => onPageChange(Math.min(numPages, currentPage + 1))}
            className="h-7 px-2 rounded border border-border bg-card hover:bg-secondary disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Next page"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {totalQuotes > 0 && (
          <div
            className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-card border border-border"
            data-testid="pdf-evidence-navigator"
          >
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: style.borderLight }}
              title={`Criterion: ${style.label}`}
            />
            {activeCriterionCode && (
              <span className="text-[10px] px-1.5 py-0.5 rounded border border-border font-mono font-semibold text-foreground">
                {activeCriterionCode}
              </span>
            )}
            <span className="font-mono font-medium text-foreground text-[11px]">
              Quote {currentQuoteIndex + 1} of {totalQuotes}
            </span>
            <div className="flex items-center ml-0.5">
              <button
                type="button"
                onClick={onPrevQuote}
                className="h-6 w-6 rounded hover:bg-secondary flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Previous quote"
                title="Previous quote"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={onNextQuote}
                className="h-6 w-6 rounded hover:bg-secondary flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Next quote"
                title="Next quote"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onScaleChange(Math.max(0.6, Number((scale - 0.2).toFixed(2))))}
              className="h-7 px-2 rounded border border-border bg-card hover:bg-secondary flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono text-muted-foreground w-10 text-center text-[11px]">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => onScaleChange(Math.min(2.5, Number((scale + 0.2).toFixed(2))))}
              className="h-7 px-2 rounded border border-border bg-card hover:bg-secondary flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onToggleSearch(!searchOpen)}
            className={`h-7 px-2 rounded border text-xs flex items-center justify-center transition-colors cursor-pointer ${
              searchOpen
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card border-border hover:bg-secondary text-foreground'
            }`}
            aria-label="Search inside PDF (Ctrl+F)"
            title="Search inside PDF (Ctrl+F)"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          {!hideNativeToggle && (
            <button
              type="button"
              onClick={onToggleNative}
              className="h-7 px-2.5 rounded border border-border bg-card hover:bg-secondary text-[11px] font-medium text-foreground transition-colors cursor-pointer"
            >
              Native view
            </button>
          )}
        </div>
      </div>

      {searchOpen && (
        <div
          className="flex items-center gap-2 px-3 py-1.5 bg-card border-t border-border"
          data-testid="pdf-search-bar"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            placeholder="Search in PDF (press Enter for next)..."
            onChange={(e) => onSearchQueryChange(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') {
                onToggleSearch(false);
              } else if (e.key === 'Enter') {
                if (e.shiftKey) onPrevMatch?.();
                else onNextMatch?.();
              }
            }}
            className="flex-1 bg-transparent border-none text-xs focus:outline-none text-foreground"
            data-testid="pdf-search-input"
          />
          {searchQuery && (
            <span className="font-mono text-[11px] text-muted-foreground whitespace-nowrap">
              {totalSearchMatches > 0
                ? `${searchMatchIndex + 1} of ${totalSearchMatches}`
                : 'No matches'}
            </span>
          )}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={totalSearchMatches === 0}
              onClick={onPrevMatch}
              className="h-6 w-6 rounded hover:bg-secondary disabled:opacity-40 flex items-center justify-center cursor-pointer"
              aria-label="Previous search match"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={totalSearchMatches === 0}
              onClick={onNextMatch}
              className="h-6 w-6 rounded hover:bg-secondary disabled:opacity-40 flex items-center justify-center cursor-pointer"
              aria-label="Next search match"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => onToggleSearch(false)}
              className="h-6 w-6 rounded hover:bg-secondary text-muted-foreground hover:text-foreground flex items-center justify-center cursor-pointer"
              aria-label="Close search"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
