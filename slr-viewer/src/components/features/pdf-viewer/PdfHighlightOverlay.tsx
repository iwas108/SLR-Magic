'use client';

import React, { useState } from 'react';
import { Check, Copy, Loader2 } from 'lucide-react';
import type { PdfItemRect } from '@/lib/pdf/pdf-geometry-join';
import type { CriterionHighlightStyle } from '@/lib/pdf/quote-colors';
import type { PdfHighlightSpan } from './pdf-viewer-types';

export interface PdfHighlightBannersProps {
  readonly activeQuote: PdfHighlightSpan | null | undefined;
  readonly highlightRects: readonly PdfItemRect[];
  readonly highlightUnavailable: boolean;
  readonly isScanningPages?: boolean;
  readonly highlightStyle: CriterionHighlightStyle;
  readonly selectedText: string;
}

export function PdfHighlightBanners({
  activeQuote,
  highlightRects,
  highlightUnavailable,
  isScanningPages = false,
  highlightStyle,
  selectedText,
}: PdfHighlightBannersProps): React.ReactElement | null {
  const [copied, setCopied] = useState(false);

  if (!activeQuote) return null;

  const handleCopyQuote = () => {
    const textToCopy = selectedText.trim() || activeQuote?.quote?.trim() || '';
    if (!textToCopy || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    void navigator.clipboard
      .writeText(textToCopy)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {});
  };

  return (
    <>
      {highlightRects.length > 0 && (
        <div
          className="px-3 py-1.5 border-b text-xs flex flex-wrap items-center justify-between gap-2 font-medium shrink-0"
          style={{
            backgroundColor: highlightStyle.bgLight,
            color: highlightStyle.textLight,
            borderColor: highlightStyle.borderLight,
          }}
          id="pdf-highlight-banner"
        >
          <span>Highlight: {activeQuote.label ?? highlightStyle.label}</span>
          <div className="flex items-center gap-2.5 text-xs">
            <span className="opacity-85">
              {selectedText.trim().length > 0 ? 'Text selected · Ctrl+C to copy' : `${highlightRects.length} line(s) highlighted`}
            </span>
            <button
              type="button"
              onClick={handleCopyQuote}
              data-testid="btn-copy-highlighted-quote"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-current/30 bg-card/80 hover:bg-card text-xs font-medium cursor-pointer transition-colors"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Copied' : 'Copy quote'}</span>
            </button>
          </div>
        </div>
      )}

      {isScanningPages && highlightRects.length === 0 && (
        <div className="px-3 py-1.5 bg-secondary/40 border-b border-border text-xs flex items-center gap-2 font-medium text-muted-foreground shrink-0">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Scanning pages for quote…</span>
        </div>
      )}

      {!isScanningPages && highlightUnavailable && (
        <div
          className="px-3 py-1.5 bg-amber-500/15 border-b border-amber-500/40 text-xs flex items-center justify-between gap-2 font-medium text-amber-800 dark:text-amber-200 shrink-0"
          id="pdf-highlight-unavailable"
          data-testid="pdf-highlight-unavailable"
        >
          <span>Highlight unavailable — quote copied to clipboard</span>
          <button
            type="button"
            onClick={handleCopyQuote}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-current/30 bg-card/80 hover:bg-card text-xs font-medium cursor-pointer transition-colors"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      )}
    </>
  );
}

export interface PdfPageHighlightLayerProps {
  readonly searchMatches: readonly PdfItemRect[];
  readonly searchMatchIdx: number;
  readonly highlightRects: readonly PdfItemRect[];
  readonly highlightStyle: CriterionHighlightStyle;
}

export function PdfPageHighlightLayer({
  searchMatches,
  searchMatchIdx,
  highlightRects,
  highlightStyle,
}: PdfPageHighlightLayerProps): React.ReactElement {
  return (
    <div className="absolute inset-0 pointer-events-none z-[1]">
      {searchMatches.map((r, i) => (
        <div
          key={`sm-${i}`}
          className="absolute pointer-events-none rounded-[2px]"
          data-testid="pdf-search-highlight"
          style={{
            left: r.x,
            top: r.y,
            width: r.width,
            height: r.height,
            backgroundColor: i === searchMatchIdx ? 'rgba(59, 130, 246, 0.5)' : 'rgba(147, 197, 253, 0.35)',
            boxShadow: '0 0 0 1px rgba(37, 99, 235, 0.7)',
          }}
        />
      ))}
      {highlightRects.map((r, i) => (
        <div
          key={`hl-${i}`}
          className="absolute pointer-events-none rounded-[2px] animate-pulse"
          data-testid="pdf-quote-highlight"
          style={{
            left: r.x,
            top: r.y,
            width: r.width,
            height: r.height,
            backgroundColor: highlightStyle.bgLight,
            boxShadow: `0 0 0 1px ${highlightStyle.borderLight}`,
            mixBlendMode: 'multiply',
          }}
        />
      ))}
    </div>
  );
}
