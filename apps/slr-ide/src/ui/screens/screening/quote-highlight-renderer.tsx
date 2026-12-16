'use client';

import * as React from 'react';
import type { QuoteCheckResult } from '@/domain/screening/types';
import { resolveHighlightRangesOnPage } from '@/domain/fulltext/pdf-viewport-rects';
import {
  splitQuoteIntoEllipsisSegments,
  stripOuterQuoteMarks,
  trimBoundaryEllipses,
} from '@/domain/screening/quote-verifier';

interface MatchInterval {
  readonly start: number;
  readonly end: number;
  readonly matchText: string;
  readonly check: QuoteCheckResult;
  readonly pageNum: number | null;
}

export function renderTextWithHighlightedQuotes(
  text: string,
  quoteChecks: ReadonlyArray<QuoteCheckResult>,
  hideAi: boolean,
  onJumpToPage?: (pageNum: number) => void,
  showHighlights = true
): React.ReactNode {
  if (hideAi || !showHighlights || !text) {
    return text || 'No text available.';
  }

  const activeQuotes = quoteChecks.filter((q) => q.quote && q.quote.trim().length >= 6);
  if (activeQuotes.length === 0) {
    return text;
  }

  const lowerText = text.toLowerCase();
  const intervals: MatchInterval[] = [];

  for (const check of activeQuotes) {
    const rawQuote = check.quote.trim();
    const initialCount = intervals.length;
    const segments = splitQuoteIntoEllipsisSegments(rawQuote);
    if (segments.length >= 2) {
      let searchFrom = 0;
      for (const seg of segments) {
        const cleanSeg = seg.trim().toLowerCase();
        if (cleanSeg.length < 3) continue;
        const idx = lowerText.indexOf(cleanSeg, searchFrom);
        if (idx !== -1) {
          intervals.push({
            start: idx,
            end: idx + cleanSeg.length,
            matchText: text.slice(idx, idx + cleanSeg.length),
            check,
            pageNum: check.page ?? null,
          });
          searchFrom = idx + cleanSeg.length;
        }
      }
    } else {
      const unwrapped = stripOuterQuoteMarks(rawQuote).trim();
      const cleaned = trimBoundaryEllipses(unwrapped);
      const target = (cleaned.length >= 4 ? cleaned : unwrapped).toLowerCase();
      const idx = lowerText.indexOf(target);
      if (idx !== -1) {
        intervals.push({
          start: idx,
          end: idx + target.length,
          matchText: text.slice(idx, idx + target.length),
          check,
          pageNum: check.page ?? null,
        });
      }
    }

    if (intervals.length === initialCount) {
      const fallbackRanges = resolveHighlightRangesOnPage(text, {
        quote: check.quote,
        matchStart: check.matchStart,
        matchEnd: check.matchEnd,
      });
      for (const r of fallbackRanges) {
        if (r.matchEnd > r.matchStart) {
          intervals.push({
            start: r.matchStart,
            end: r.matchEnd,
            matchText: text.slice(r.matchStart, r.matchEnd),
            check,
            pageNum: check.page ?? null,
          });
        }
      }
    }
  }

  if (intervals.length === 0) {
    return text;
  }

  // Sort by start index
  intervals.sort((a, b) => a.start - b.start);

  // Keep non-overlapping matches
  const nonOverlapping: MatchInterval[] = [];
  let lastEnd = 0;
  for (const interval of intervals) {
    if (interval.start >= lastEnd) {
      nonOverlapping.push(interval);
      lastEnd = interval.end;
    }
  }

  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  for (let i = 0; i < nonOverlapping.length; i++) {
    const item = nonOverlapping[i]!;
    if (item.start > cursor) {
      nodes.push(text.slice(cursor, item.start));
    }

    nodes.push(
      <React.Fragment key={`${item.check.criterionCode}-${item.start}`}>
        <mark
          className={`px-1 py-0.5 rounded-xs font-medium border-b-2 ${
            item.check.quoteVerified
              ? 'bg-[var(--quote-verified-bg)] text-[var(--quote-verified-text)] border-[var(--quote-verified-border)]'
              : 'bg-[var(--quote-unverified-bg)] text-[var(--quote-unverified-text)] border-[var(--quote-unverified-border)]'
          }`}
          title={`${item.check.criterionCode} quote (${item.check.matchType})`}
        >
          {item.matchText}
        </mark>
        {item.pageNum && onJumpToPage && (
          <button
            type="button"
            onClick={() => onJumpToPage(item.pageNum!)}
            className="text-xs text-accent underline ml-1 hover:opacity-80 cursor-pointer font-mono"
            title={`Jump to page ${item.pageNum}`}
          >
            [Page {item.pageNum}]
          </button>
        )}
        {item.check.location && (
          <span className="text-xs text-muted font-mono ml-1">
            ({item.check.location})
          </span>
        )}
      </React.Fragment>
    );

    cursor = item.end;
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }

  return <>{nodes}</>;
}
