'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, TextContent } from 'pdfjs-dist/types/src/display/api';
import { joinPdfTextItems, type PdfItemRect } from '@/lib/pdf/pdf-geometry-join';
import { extractPdfTextItems, findSearchMatches } from '@/components/features/pdf-viewer/pdf-viewer-geometry';
import type { RenderedPageData } from './usePdfPageRenderer';

export interface PdfDocumentSearchResult {
  readonly pageMatchRects: readonly PdfItemRect[];
  readonly activePageMatchIdx: number;
  readonly totalDocMatches: number;
  readonly globalMatchIdx: number;
  readonly goNextMatch: () => void;
  readonly goPrevMatch: () => void;
}

interface PageMatchEntry {
  readonly pageNumber: number;
  readonly count: number;
}

function countOccurrences(haystackLower: string, needleLower: string): number {
  if (!needleLower) return 0;
  let count = 0;
  let pos = 0;
  while ((pos = haystackLower.indexOf(needleLower, pos)) !== -1) {
    count += 1;
    pos += needleLower.length;
  }
  return count;
}

export function usePdfDocumentSearch(params: {
  readonly pdfDoc: PDFDocumentProxy | null;
  readonly numPages: number;
  readonly currentPage: number;
  readonly renderedPage: RenderedPageData | null;
  readonly searchQuery: string;
  readonly setCurrentPage: (page: number) => void;
}): PdfDocumentSearchResult {
  const { pdfDoc, numPages, currentPage, renderedPage, searchQuery, setCurrentPage } = params;
  const textCacheRef = useRef<WeakMap<PDFDocumentProxy, Map<number, string>>>(new WeakMap());
  const [pageMatchRects, setPageMatchRects] = useState<readonly PdfItemRect[]>([]);
  const [activePageMatchIdx, setActivePageMatchIdx] = useState<number>(0);
  const [docMatches, setDocMatches] = useState<readonly PageMatchEntry[]>([]);
  const pendingJumpRef = useRef<{ readonly page: number; readonly matchInPage: number } | null>(null);

  useEffect(() => {
    if (!renderedPage || renderedPage.pageNumber !== currentPage) {
      setPageMatchRects([]);
      return;
    }
    const rects = findSearchMatches(
      searchQuery,
      renderedPage.joinedPageText,
      renderedPage.itemOffsets,
      renderedPage.convertPt
    );
    setPageMatchRects(rects);
    const pending = pendingJumpRef.current;
    if (pending && pending.page === currentPage) {
      pendingJumpRef.current = null;
      setActivePageMatchIdx(Math.max(0, Math.min(rects.length - 1, pending.matchInPage)));
    } else {
      setActivePageMatchIdx(0);
    }
  }, [renderedPage, currentPage, searchQuery]);

  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !pdfDoc || numPages <= 0) {
      setDocMatches([]);
      return;
    }
    let cancelled = false;
    let pageCache = textCacheRef.current.get(pdfDoc);
    if (!pageCache) {
      pageCache = new Map<number, string>();
      textCacheRef.current.set(pdfDoc, pageCache);
    }

    const scanAll = async () => {
      const results: PageMatchEntry[] = [];
      for (let p = 1; p <= numPages; p += 1) {
        if (cancelled) return;
        let textLower = pageCache!.get(p);
        if (textLower === undefined) {
          try {
            const page = await pdfDoc.getPage(p);
            if (cancelled) return;
            const tc = (await page.getTextContent()) as TextContent;
            textLower = joinPdfTextItems(extractPdfTextItems(tc)).text.toLowerCase();
            pageCache!.set(p, textLower);
          } catch {
            textLower = '';
          }
        }
        const count = countOccurrences(textLower, q);
        if (count > 0) results.push({ pageNumber: p, count });
      }
      if (!cancelled) setDocMatches(results);
    };

    void scanAll();
    return () => { cancelled = true; };
  }, [pdfDoc, numPages, searchQuery]);

  const totalDocMatches = docMatches.reduce((acc, m) => acc + m.count, 0);
  const currentEntryIdx = docMatches.findIndex((m) => m.pageNumber === currentPage);
  const offsetBeforeCurrent = docMatches
    .slice(0, currentEntryIdx >= 0 ? currentEntryIdx : 0)
    .reduce((acc, m) => acc + m.count, 0);
  const globalMatchIdx = currentEntryIdx >= 0 ? offsetBeforeCurrent + activePageMatchIdx : 0;

  const goNextMatch = useCallback(() => {
    if (totalDocMatches === 0) return;
    if (pageMatchRects.length > 0 && activePageMatchIdx + 1 < pageMatchRects.length) {
      setActivePageMatchIdx(activePageMatchIdx + 1);
      return;
    }
    const nextEntry = docMatches.find((m) => m.pageNumber > currentPage) ?? docMatches[0];
    if (!nextEntry) return;
    if (nextEntry.pageNumber === currentPage) {
      setActivePageMatchIdx(0);
    } else {
      pendingJumpRef.current = { page: nextEntry.pageNumber, matchInPage: 0 };
      setCurrentPage(nextEntry.pageNumber);
    }
  }, [totalDocMatches, pageMatchRects.length, activePageMatchIdx, docMatches, currentPage, setCurrentPage]);

  const goPrevMatch = useCallback(() => {
    if (totalDocMatches === 0) return;
    if (pageMatchRects.length > 0 && activePageMatchIdx > 0) {
      setActivePageMatchIdx(activePageMatchIdx - 1);
      return;
    }
    const prevEntries = docMatches.filter((m) => m.pageNumber < currentPage);
    const prevEntry = prevEntries.length > 0 ? prevEntries[prevEntries.length - 1] : docMatches[docMatches.length - 1];
    if (!prevEntry) return;
    if (prevEntry.pageNumber === currentPage) {
      setActivePageMatchIdx(Math.max(0, pageMatchRects.length - 1));
    } else {
      pendingJumpRef.current = { page: prevEntry.pageNumber, matchInPage: Math.max(0, prevEntry.count - 1) };
      setCurrentPage(prevEntry.pageNumber);
    }
  }, [totalDocMatches, pageMatchRects.length, activePageMatchIdx, docMatches, currentPage, setCurrentPage]);

  return { pageMatchRects, activePageMatchIdx, totalDocMatches, globalMatchIdx, goNextMatch, goPrevMatch };
}
