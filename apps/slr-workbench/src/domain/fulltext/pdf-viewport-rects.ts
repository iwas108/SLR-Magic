import type { PdfItemOffset, PdfItemRect } from './pdf-geometry-join';
import {
  normalizeTextForQuoteMatch,
  matchQuoteInFullText,
  splitQuoteIntoEllipsisSegments,
} from '../screening/quote-verifier';

function getCoord(val: number | undefined): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : 0; // invariant-ok: coordinate fallback
}

/**
 * Extracts a concise search snippet from a quote (the full quote if <= 12 words,
 * or the first 10 words if longer, matching the 8–12 word specification).
 */
export function extractPdfSearchSnippet(quote: string, maxWords: number = 10): string {
  const words = quote.trim().split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return '';
  return words.length <= 12 ? words.join(' ') : words.slice(0, maxWords).join(' ');
}

/** Builds the native PDF viewer URL with `#page=N` and `&search=...` fragment parameters. */
export function buildNativePdfFragmentUrl(
  baseUrl: string,
  pageNumber?: number | null,
  quote?: string | null
): string {
  const params: string[] = [];
  if (typeof pageNumber === 'number' && Number.isFinite(pageNumber) && pageNumber > 0) {
    params.push(`page=${Math.floor(pageNumber)}`);
  }
  if (typeof quote === 'string' && quote.trim().length > 0) {
    const snippet = extractPdfSearchSnippet(quote);
    if (snippet.length > 0) params.push(`search=${encodeURIComponent(snippet)}`);
  }
  return params.length === 0 ? baseUrl : `${baseUrl}#${params.join('&')}`;
}

/**
 * Resolves the character offset range `[matchStart, matchEnd]` for a quote on a v2-joined page.
 * - First checks if stored `[matchStart, matchEnd]` is valid and matches the quote in `joinedPageText`.
 * - If offsets were built from v1 text (or missing) while the viewer joined v2 text, re-verifies
 *   `highlight.quote` against `joinedPageText` so the highlight lands on the true v2 offsets.
 * - If no reliable match exists on the page, returns `null` so the viewer displays
 *   "Highlight unavailable" rather than a misplaced box.
 */
export function resolveHighlightRangeOnPage(
  joinedPageText: string,
  highlight: {
    readonly quote?: string;
    readonly matchStart?: number | null;
    readonly matchEnd?: number | null;
  }
): { readonly matchStart: number; readonly matchEnd: number } | null {
  if (!joinedPageText || joinedPageText.length === 0) {
    return null;
  }

  const hasValidRange =
    typeof highlight.matchStart === 'number' &&
    typeof highlight.matchEnd === 'number' &&
    Number.isFinite(highlight.matchStart) &&
    Number.isFinite(highlight.matchEnd) &&
    highlight.matchStart >= 0 &&
    highlight.matchEnd > highlight.matchStart &&
    highlight.matchEnd <= joinedPageText.length;

  const rawQuote = highlight.quote?.trim() ?? '';

  if (hasValidRange) {
    const start = highlight.matchStart as number;
    const end = highlight.matchEnd as number;
    if (rawQuote.length === 0) {
      return { matchStart: start, matchEnd: end };
    }
    const slice = joinedPageText.slice(start, end);
    const normSlice = normalizeTextForQuoteMatch(slice);
    const normQuote = normalizeTextForQuoteMatch(rawQuote);
    if (
      normSlice.length > 0 &&
      normQuote.length > 0 &&
      (normSlice.includes(normQuote) || normQuote.includes(normSlice))
    ) {
      return { matchStart: start, matchEnd: end };
    }
    const sliceCheck = matchQuoteInFullText({ quote: rawQuote, sourceText: slice, pages: [{ pageNumber: 1, text: slice }] });
    if (sliceCheck.quoteVerified) return { matchStart: start, matchEnd: end };
  }

  if (rawQuote.length > 0) {
    const verified = matchQuoteInFullText({ quote: rawQuote, sourceText: joinedPageText, pages: [{ pageNumber: 1, text: joinedPageText }] });
    if (
      verified.quoteVerified &&
      typeof verified.matchStart === 'number' &&
      typeof verified.matchEnd === 'number' &&
      verified.matchEnd > verified.matchStart &&
      verified.matchStart >= 0 &&
      verified.matchEnd <= joinedPageText.length
    ) {
      return { matchStart: verified.matchStart, matchEnd: verified.matchEnd };
    }
  }

  return null;
}

export interface HighlightCharRange {
  readonly matchStart: number;
  readonly matchEnd: number;
}

/**
 * Resolves one or more character ranges `[matchStart, matchEnd]` on `joinedPageText`.
 * For ellipsis quotes (`...`), resolves each segment in forward order so omitted middle text is not highlighted.
 */
export function resolveHighlightRangesOnPage(
  joinedPageText: string,
  highlight: { readonly quote?: string; readonly matchStart?: number | null; readonly matchEnd?: number | null }
): readonly HighlightCharRange[] {
  const overall = resolveHighlightRangeOnPage(joinedPageText, highlight);
  if (!overall) return [];

  const rawQuote = highlight.quote?.trim() ?? '';
  const segments = rawQuote.length > 0 ? splitQuoteIntoEllipsisSegments(rawQuote) : [];
  if (segments.length < 2) return [overall];

  const segmentRanges: HighlightCharRange[] = [];
  let cursor = overall.matchStart;
  for (const seg of segments) {
    const slice = joinedPageText.slice(cursor, overall.matchEnd);
    const verified = matchQuoteInFullText({ quote: seg, sourceText: slice, pages: [{ pageNumber: 1, text: slice }] });
    if (
      verified.quoteVerified &&
      typeof verified.matchStart === 'number' &&
      typeof verified.matchEnd === 'number' &&
      verified.matchEnd > verified.matchStart
    ) {
      segmentRanges.push({ matchStart: cursor + verified.matchStart, matchEnd: cursor + verified.matchEnd });
      cursor += verified.matchEnd;
    } else {
      return [overall];
    }
  }
  return segmentRanges;
}

/**
 * Projects a single PDF text item offset (with 2D transform `[a, b, c, d, tx, ty]`, width, height)
 * into canvas viewport coordinates using `convertPoint` (which applies scale, y-axis flip, and page rotation).
 */
export function projectItemOffsetToViewportRect(
  item: PdfItemOffset,
  convertPoint: (x: number, y: number) => readonly [number, number],
  startFrac = 0,
  endFrac = 1
): PdfItemRect {
  const t = item.transform;
  const a = getCoord(t[0]);
  const b = getCoord(t[1]);
  const c = getCoord(t[2]);
  const d = getCoord(t[3]);
  const tx = getCoord(t[4]);
  const ty = getCoord(t[5]);

  const scaleX = Math.hypot(a, b);
  const ux = scaleX > 0 ? a / scaleX : 1;
  const uy = scaleX > 0 ? b / scaleX : 0;

  const scaleY = Math.hypot(c, d);
  // In standard PDF text matrices [fontSize, 0, 0, fontSize, tx, ty], ascent is along (+c, +d) = (0, 1).
  // If (c, d) is zero, perpendicular to (ux, uy) in right-handed PDF space is (-uy, ux).
  const vx = scaleY > 0 ? c / scaleY : -uy;
  const vy = scaleY > 0 ? d / scaleY : ux;

  const fontHeight =
    item.height > 0 ? item.height : scaleY > 0 ? scaleY : scaleX > 0 ? scaleX : 10;
  const advanceWidth = item.width > 0 ? item.width : 0;
  const ox = tx + ux * advanceWidth * startFrac;
  const oy = ty + uy * advanceWidth * startFrac;
  const spanWidth = Math.max(0, advanceWidth * (endFrac - startFrac));

  const corners: ReadonlyArray<readonly [number, number]> = [
    convertPoint(ox, oy),
    convertPoint(ox + ux * spanWidth, oy + uy * spanWidth),
    convertPoint(ox + vx * fontHeight, oy + vy * fontHeight),
    convertPoint(
      ox + ux * spanWidth + vx * fontHeight,
      oy + uy * spanWidth + vy * fontHeight
    ),
  ];

  const xs = corners.map((pt) => pt[0]);
  const ys = corners.map((pt) => pt[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  return {
    itemIndex: item.itemIndex,
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

/**
 * Projects all matching PDF item offsets overlapping `[startChar, endChar)` into viewport rects.
 */
export function findViewportRectsForRange(
  itemOffsets: readonly PdfItemOffset[],
  startChar: number,
  endChar: number,
  convertPoint: (x: number, y: number) => readonly [number, number]
): readonly PdfItemRect[] {
  const result: PdfItemRect[] = [];
  for (const item of itemOffsets) {
    if (item.start < endChar && item.end > startChar) {
      const itemLen = item.end - item.start;
      const needsSlice =
        itemLen > 0 && item.width > 0 && (startChar > item.start || endChar < item.end);
      const startFrac = needsSlice
        ? (Math.max(item.start, startChar) - item.start) / itemLen
        : 0;
      const endFrac = needsSlice
        ? (Math.min(item.end, endChar) - item.start) / itemLen
        : 1;
      result.push(projectItemOffsetToViewportRect(item, convertPoint, startFrac, endFrac));
    }
  }
  return result;
}

/**
 * Pure viewport coordinate converter matching PDF.js PageViewport for scale (e.g. 1.0, 1.5)
 * and page rotation (0, 90, 180, 270 degrees).
 */
export function createPdfViewportConverter(options: {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly rotation?: number;
}): {
  readonly width: number;
  readonly height: number;
  readonly convertToViewportPoint: (x: number, y: number) => readonly [number, number];
} {
  const { width: w, height: h, scale } = options;
  const rawRot = typeof options.rotation === 'number' ? options.rotation : 0; // invariant-ok: default unrotated page
  const rot = ((rawRot % 360) + 360) % 360;

  if (rot === 90) {
    return {
      width: h * scale,
      height: w * scale,
      convertToViewportPoint: (x: number, y: number) => [y * scale, x * scale],
    };
  }
  if (rot === 180) {
    return {
      width: w * scale,
      height: h * scale,
      convertToViewportPoint: (x: number, y: number) => [(w - x) * scale, y * scale],
    };
  }
  if (rot === 270) {
    return {
      width: h * scale,
      height: w * scale,
      convertToViewportPoint: (x: number, y: number) => [(h - y) * scale, (w - x) * scale],
    };
  }
  return {
    width: w * scale,
    height: h * scale,
    convertToViewportPoint: (x: number, y: number) => [x * scale, (h - y) * scale],
  };
}
