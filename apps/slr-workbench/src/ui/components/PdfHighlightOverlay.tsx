'use client';

import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { PdfItemRect } from '@/domain/fulltext/pdf-geometry-join';
import type { CriterionHighlightStyle } from '@/ui/theme/quote-colors';
import type { PdfHighlightSpan } from './pdf-viewer-types';

export interface PdfHighlightBannersProps {
  readonly hideAiForBlindMode: boolean;
  readonly activeQuote: PdfHighlightSpan | null | undefined;
  readonly highlightRects: readonly PdfItemRect[];
  readonly highlightUnavailable: boolean;
  readonly highlightStyle: CriterionHighlightStyle;
  readonly selectedText: string;
}

export function PdfHighlightBanners({
  hideAiForBlindMode,
  activeQuote,
  highlightRects,
  highlightUnavailable,
  highlightStyle,
  selectedText,
}: PdfHighlightBannersProps): React.ReactElement | null {
  const [copied, setCopied] = useState(false);

  if (hideAiForBlindMode) return null;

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
      {activeQuote && highlightRects.length > 0 && (
        <div
          className="px-3 py-1.5 border-b text-xs flex flex-wrap items-center justify-between gap-2 font-medium"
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
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-current/30 bg-surface/80 hover:bg-surface text-xs font-medium cursor-pointer transition-colors"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Copied' : 'Copy quote'}</span>
            </button>
          </div>
        </div>
      )}

      {highlightUnavailable && (
        <div
          className="px-3 py-1.5 bg-status-review-bg/40 border-b border-status-review-border text-xs flex items-center justify-between font-medium text-status-review-text"
          id="pdf-highlight-unavailable"
          data-testid="pdf-highlight-unavailable"
        >
          <span>highlight unavailable: quote copied</span>
        </div>
      )}
    </>
  );
}

export interface PdfPageHighlightLayerProps {
  readonly searchMatches: readonly PdfItemRect[];
  readonly searchMatchIdx: number;
  readonly highlightRects: readonly PdfItemRect[];
  readonly hideAiForBlindMode: boolean;
  readonly highlightStyle: CriterionHighlightStyle;
}

export function PdfPageHighlightLayer({
  searchMatches,
  searchMatchIdx,
  highlightRects,
  hideAiForBlindMode,
  highlightStyle,
}: PdfPageHighlightLayerProps): React.ReactElement {
  return (
    <div className="absolute inset-0 pointer-events-none z-[1]">
      {searchMatches.map((r, i) => (
        <div
          key={`sm-${i}`}
          className="absolute pointer-events-none rounded-xs"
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
      {!hideAiForBlindMode &&
        highlightRects.map((r, i) => (
          <div
            key={`hl-${i}`}
            className="absolute pointer-events-none rounded-xs animate-pulse"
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
