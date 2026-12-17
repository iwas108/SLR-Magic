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
import { Button } from './Button';
import { Badge } from './Badge';
import { getCriterionHighlightStyle } from '@/ui/theme/quote-colors';

export interface PdfViewerToolbarProps {
  readonly currentPage: number;
  readonly numPages: number;
  readonly scale: number;
  readonly onPageChange: (page: number) => void;
  readonly onScaleChange: (scale: number) => void;
  readonly onToggleNative: () => void;
  readonly hideNativeToggle?: boolean;
  // Evidence navigation
  readonly totalQuotes: number;
  readonly currentQuoteIndex: number;
  readonly activeCriterionCode?: string | null;
  readonly onPrevQuote?: () => void;
  readonly onNextQuote?: () => void;
  // Search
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
      className="flex flex-col border-b border-default bg-subtle text-xs select-none"
      data-testid="pdf-viewer-toolbar"
    >
      <div className="flex flex-wrap items-center justify-between p-2 gap-2">
        {/* Page navigation */}
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            className="h-7 px-2"
            aria-label="Previous page"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="font-mono text-muted">
            Page {currentPage} of {numPages || '…'}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={currentPage >= numPages}
            onClick={() => onPageChange(Math.min(numPages, currentPage + 1))}
            className="h-7 px-2"
            aria-label="Next page"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Evidence Quote Navigation */}
        {totalQuotes > 0 && (
          <div
            className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface border border-default"
            data-testid="pdf-evidence-navigator"
          >
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: style.borderLight }}
              title={`Criterion: ${style.label}`}
            />
            {activeCriterionCode && (
              <Badge variant="outline" className="text-xs h-5 px-1 font-mono">
                {activeCriterionCode}
              </Badge>
            )}
            <span className="font-mono font-medium text-primary text-xs">
              Quote {currentQuoteIndex + 1} of {totalQuotes}
            </span>
            <div className="flex items-center ml-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={onPrevQuote}
                className="h-6 w-6 p-0"
                aria-label="Previous quote"
                title="Previous quote"
              >
                <ChevronLeft className="h-3 w-3" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={onNextQuote}
                className="h-6 w-6 p-0"
                aria-label="Next quote"
                title="Next quote"
              >
                <ChevronRight className="h-3 w-3" />
              </Button>
            </div>
          </div>
        )}

        {/* Zoom & Search & Native controls */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onScaleChange(Math.max(0.6, scale - 0.2))}
              className="h-7 px-2"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </Button>
            <span className="font-mono text-muted w-10 text-center">
              {Math.round(scale * 100)}%
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onScaleChange(Math.min(2.5, scale + 0.2))}
              className="h-7 px-2"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </Button>
          </div>

          <Button
            size="sm"
            variant={searchOpen ? 'default' : 'outline'}
            onClick={() => onToggleSearch(!searchOpen)}
            className="h-7 px-2 text-xs"
            aria-label="Search inside PDF (Ctrl+F)"
            title="Search inside PDF (Ctrl+F)"
          >
            <Search className="h-3.5 w-3.5" />
          </Button>

          {!hideNativeToggle && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={onToggleNative}
            >
              Native view
            </Button>
          )}
        </div>
      </div>

      {/* In-viewer Search Bar with shortcut isolation */}
      {searchOpen && (
        <div
          className="flex items-center gap-2 px-3 py-1.5 bg-surface border-t border-default"
          data-testid="pdf-search-bar"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Search className="h-3.5 w-3.5 text-muted shrink-0" />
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
            className="flex-1 bg-transparent border-none text-xs focus:outline-none text-primary"
            data-testid="pdf-search-input"
          />
          {searchQuery && (
            <span className="font-mono text-xs text-muted whitespace-nowrap">
              {totalSearchMatches > 0
                ? `${searchMatchIndex + 1} of ${totalSearchMatches}`
                : 'No matches'}
            </span>
          )}
          <div className="flex items-center gap-0.5">
            <Button
              size="sm"
              variant="ghost"
              disabled={totalSearchMatches === 0}
              onClick={onPrevMatch}
              className="h-6 w-6 p-0"
              aria-label="Previous search match"
            >
              <ArrowUp className="h-3 w-3" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={totalSearchMatches === 0}
              onClick={onNextMatch}
              className="h-6 w-6 p-0"
              aria-label="Next search match"
            >
              <ArrowDown className="h-3 w-3" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onToggleSearch(false)}
              className="h-6 w-6 p-0 text-muted hover:text-primary"
              aria-label="Close search"
            >
              <X className="h-3 w-3" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
