import type { TextContent } from 'pdfjs-dist/types/src/display/api';
import {
  joinPdfTextItems,
  type PdfItemOffset,
  type PdfItemRect,
  type PdfTextItem,
} from '@/domain/fulltext/pdf-geometry-join';
import {
  findViewportRectsForRange,
  resolveHighlightRangesOnPage,
} from '@/domain/fulltext/pdf-viewport-rects';

export function extractPdfTextItems(textContent: TextContent): PdfTextItem[] {
  const textItems: PdfTextItem[] = [];
  for (const item of textContent.items) {
    if ('str' in item && typeof item.str === 'string') {
      textItems.push({
        str: item.str,
        width: typeof item.width === 'number' ? item.width : undefined,
        height: typeof item.height === 'number' ? item.height : undefined,
        transform: Array.isArray(item.transform) ? item.transform : undefined,
        hasEOL: Boolean(item.hasEOL),
      });
    }
  }
  return textItems;
}

export function findSearchMatches(
  query: string,
  joinedPageText: string,
  itemOffsets: readonly PdfItemOffset[],
  convertPt: (x: number, y: number) => readonly [number, number]
): readonly PdfItemRect[] {
  if (query.trim().length === 0) return [];
  const queryLower = query.toLowerCase();
  const textLower = joinedPageText.toLowerCase();
  const matches: PdfItemRect[] = [];
  let pos = 0;
  while ((pos = textLower.indexOf(queryLower, pos)) !== -1) {
    const end = pos + queryLower.length;
    const rects = findViewportRectsForRange(itemOffsets, pos, end, convertPt);
    matches.push(...rects);
    pos = end;
  }
  return matches;
}

function getLineCenterY(rect: PdfItemRect): number {
  return rect.y + rect.height / 2;
}

export function mergeCollinearHighlightRects(
  rects: readonly PdfItemRect[]
): readonly PdfItemRect[] {
  if (rects.length <= 1) return rects;

  const sortedByY = [...rects].sort((a, b) => getLineCenterY(a) - getLineCenterY(b));
  const lines: PdfItemRect[][] = [];

  for (const r of sortedByY) {
    const rCy = getLineCenterY(r);
    const targetLine = lines.find((line) => {
      const ref = line[0]!;
      const tol = Math.max(3, 0.45 * Math.min(ref.height, r.height));
      return Math.abs(getLineCenterY(ref) - rCy) <= tol;
    });
    if (targetLine) {
      targetLine.push(r);
    } else {
      lines.push([r]);
    }
  }

  const merged: PdfItemRect[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let curr = line[0]!;
    for (let i = 1; i < line.length; i += 1) {
      const next = line[i]!;
      const gap = next.x - (curr.x + curr.width);
      const maxGap = Math.max(12, 1.2 * Math.min(curr.height, next.height));
      if (gap <= maxGap && next.x >= curr.x - 4) {
        const minX = Math.min(curr.x, next.x);
        const maxX = Math.max(curr.x + curr.width, next.x + next.width);
        const minY = Math.min(curr.y, next.y);
        const maxY = Math.max(curr.y + curr.height, next.y + next.height);
        curr = {
          itemIndex: curr.itemIndex,
          x: minX,
          y: minY,
          width: maxX - minX,
          height: maxY - minY,
        };
      } else {
        merged.push(curr);
        curr = next;
      }
    }
    merged.push(curr);
  }

  return merged;
}

function findFirstTextNode(el: HTMLElement | undefined): Text | null {
  if (!el) return null;
  if (el.firstChild && el.firstChild.nodeType === 3) {
    return el.firstChild as Text;
  }
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 3) return child as Text;
  }
  return null;
}

export function createDomRangeForCharSpan(
  textDivs: readonly HTMLElement[],
  itemOffsets: readonly PdfItemOffset[],
  startChar: number,
  endChar: number
): Range | null {
  if (typeof document === 'undefined' || textDivs.length === 0) return null;

  const overlapping = itemOffsets.filter(
    (it) => it.start < endChar && it.end > startChar && it.end > it.start
  );
  if (overlapping.length === 0) return null;

  let startEntry: { item: PdfItemOffset; node: Text } | null = null;
  for (const item of overlapping) {
    const el = textDivs[item.itemIndex];
    const node = findFirstTextNode(el);
    if (node && el?.isConnected !== false) {
      startEntry = { item, node };
      break;
    }
  }

  let endEntry: { item: PdfItemOffset; node: Text } | null = null;
  for (let i = overlapping.length - 1; i >= 0; i -= 1) {
    const item = overlapping[i]!;
    const el = textDivs[item.itemIndex];
    const node = findFirstTextNode(el);
    if (node && el?.isConnected !== false) {
      endEntry = { item, node };
      break;
    }
  }

  if (!startEntry || !endEntry) return null;

  const startOffset = Math.max(0, Math.min(startEntry.node.length, startChar - startEntry.item.start));
  const endOffset = Math.max(0, Math.min(endEntry.node.length, endChar - endEntry.item.start));
  if (startEntry.node === endEntry.node && endOffset <= startOffset) {
    return null;
  }

  try {
    const range = document.createRange();
    range.setStart(startEntry.node, startOffset);
    range.setEnd(endEntry.node, endOffset);
    return range;
  } catch {
    return null;
  }
}

export function extractDomRangeViewportRects(
  range: Range | null,
  containerEl: HTMLElement | null,
  itemIndexFallback = 0
): readonly PdfItemRect[] {
  if (!range || !containerEl) return [];
  const containerBox = containerEl.getBoundingClientRect();
  if (containerBox.width <= 0 || containerBox.height <= 0) return [];

  const clientRects = Array.from(range.getClientRects());
  if (clientRects.length === 0) return [];

  const rects: PdfItemRect[] = [];
  for (const r of clientRects) {
    if (
      r.width > 0.5 &&
      r.height > 0.5 &&
      r.width <= containerBox.width * 1.05 &&
      r.height <= containerBox.height * 0.5
    ) {
      rects.push({
        itemIndex: itemIndexFallback,
        x: r.left - containerBox.left,
        y: r.top - containerBox.top,
        width: r.width,
        height: r.height,
      });
    }
  }
  return rects;
}

export function selectDomRangeInWindow(
  range: Range | null,
  skipSelection = false
): string {
  if (!range || skipSelection || typeof window === 'undefined' || !window.getSelection) {
    return '';
  }
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
    return '';
  }
  const sel = window.getSelection();
  if (!sel) return '';
  sel.removeAllRanges();
  sel.addRange(range);
  return sel.toString();
}

export interface PdfPageTextDoc {
  getPage(pageNumber: number): Promise<{
    getTextContent(): Promise<unknown>;
  }>;
}

/**
 * Scans up to 50 pages of a loaded PDF document to find a fallback page matching `quote`.
 */
export async function findMatchingPageInPdfDoc(
  pdfDoc: PdfPageTextDoc,
  numPages: number,
  skipPage: number,
  quote: string,
  isCancelled: () => boolean
): Promise<number | null> {
  if (!quote.trim() || numPages <= 1) return null;
  const maxPagesToScan = Math.min(numPages, 50);
  for (let p = 1; p <= maxPagesToScan; p += 1) {
    if (isCancelled()) return null;
    if (p === skipPage) continue;
    try {
      const page = await pdfDoc.getPage(p);
      if (isCancelled()) return null;
      const textContent = (await page.getTextContent()) as TextContent;
      const items = extractPdfTextItems(textContent);
      const { text } = joinPdfTextItems(items);
      const matches = resolveHighlightRangesOnPage(text, { quote });
      if (matches.length > 0) return p;
    } catch {
      // continue scanning remaining pages
    }
  }
  return null;
}
