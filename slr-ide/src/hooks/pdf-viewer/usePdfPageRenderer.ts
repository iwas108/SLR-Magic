'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import type { PDFDocumentProxy, TextContent } from 'pdfjs-dist/types/src/display/api';
import {
  joinPdfTextItems,
  type PdfItemOffset,
  type PdfItemRect,
} from '@/lib/pdf/pdf-geometry-join';
import {
  findViewportRectsForRange,
  resolveHighlightRangesOnPage,
} from '@/lib/pdf/pdf-viewport-rects';
import {
  extractPdfTextItems,
  createDomRangeForCharSpan,
  extractDomRangeViewportRects,
  mergeCollinearHighlightRects,
} from '@/components/features/pdf-viewer/pdf-viewer-geometry';
import { loadPdfJsModule } from '@/components/features/pdf-viewer/pdfjs-runtime';
import type { PdfHighlightSpan } from '@/components/features/pdf-viewer/pdf-viewer-types';

export interface RenderedPageData {
  readonly pageNumber: number;
  readonly joinedPageText: string;
  readonly itemOffsets: readonly PdfItemOffset[];
  readonly textDivs: readonly HTMLElement[];
  readonly convertPt: (x: number, y: number) => readonly [number, number];
}

interface CancelableTask {
  cancel(): void;
}

interface TextLayerHandle extends CancelableTask {
  render(): Promise<void>;
  textDivs?: HTMLElement[];
}

interface PdfJsTextLayerModule {
  TextLayer?: new (args: {
    textContentSource: TextContent;
    container: HTMLElement;
    viewport: unknown;
  }) => TextLayerHandle;
}

function applyScaleCssVars(el: HTMLElement | null, scale: number): void {
  if (!el) return;
  el.style.setProperty('--scale-factor', String(scale));
  el.style.setProperty('--user-unit', '1');
  el.style.setProperty('--total-scale-factor', String(scale));
  el.style.setProperty('--scale-round-x', '1px');
  el.style.setProperty('--scale-round-y', '1px');
}

function safeCancel(task: CancelableTask | null): void {
  if (!task) return;
  try {
    task.cancel();
  } catch {
    // ignore already-completed task cancellation
  }
}

async function renderTextLayerSpans(params: {
  pdfjs: PdfJsTextLayerModule;
  textContent: TextContent;
  textLayerDiv: HTMLDivElement | null;
  viewport: unknown;
  scale: number;
  textLayerInstanceRef: RefObject<TextLayerHandle | null>;
  isCancelled: () => boolean;
}): Promise<HTMLElement[]> {
  const { pdfjs, textContent, textLayerDiv, viewport, scale, textLayerInstanceRef, isCancelled } = params;
  if (!textLayerDiv || !pdfjs.TextLayer) return [];
  textLayerDiv.innerHTML = '';
  applyScaleCssVars(textLayerDiv, scale);
  const tl = new pdfjs.TextLayer({ textContentSource: textContent, container: textLayerDiv, viewport });
  textLayerInstanceRef.current = tl;
  await tl.render();
  if (textLayerInstanceRef.current === tl) textLayerInstanceRef.current = null;
  if (isCancelled()) return [];
  const textDivs = Array.isArray(tl.textDivs) ? tl.textDivs : [];
  textDivs.forEach((div, idx) => {
    if (div && div.isConnected) {
      div.setAttribute('data-testid', 'pdf-text-span');
      div.setAttribute('data-item-index', String(idx));
    }
  });
  return textDivs;
}

export interface UsePdfPageRendererParams {
  readonly pdfDoc: PDFDocumentProxy | null;
  readonly currentPage: number;
  readonly numPages: number;
  readonly scale: number;
  readonly loading: boolean;
  readonly viewerMode: 'interactive' | 'native';
  readonly loadError: string | null;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly textLayerRef: RefObject<HTMLDivElement | null>;
  readonly pageContainerRef: RefObject<HTMLDivElement | null>;
}

export function usePdfPageRenderer({
  pdfDoc,
  currentPage,
  numPages,
  scale,
  loading,
  viewerMode,
  loadError,
  canvasRef,
  textLayerRef,
  pageContainerRef,
}: UsePdfPageRendererParams): {
  readonly renderedPage: RenderedPageData | null;
  readonly viewportDims: { readonly width: number; readonly height: number };
} {
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [renderedPage, setRenderedPage] = useState<RenderedPageData | null>(null);
  const renderTaskRef = useRef<CancelableTask | null>(null);
  const renderPromiseRef = useRef<Promise<unknown> | null>(null);
  const textLayerInstanceRef = useRef<TextLayerHandle | null>(null);

  useEffect(() => {
    if (loading || viewerMode !== 'interactive' || loadError || !pdfDoc) return;
    if (currentPage < 1 || currentPage > numPages) return;

    let cancelled = false;
    setRenderedPage(null);
    safeCancel(renderTaskRef.current);
    renderTaskRef.current = null;
    safeCancel(textLayerInstanceRef.current);
    textLayerInstanceRef.current = null;

    const renderPageAndText = async () => {
      try {
        if (renderPromiseRef.current) {
          await renderPromiseRef.current.catch(() => {});
          if (cancelled) return;
        }
        const pdfjs = (await loadPdfJsModule(false)) as unknown as PdfJsTextLayerModule;
        if (cancelled) return;
        const page = await pdfDoc.getPage(currentPage);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const cssW = Math.floor(viewport.width);
        const cssH = Math.floor(viewport.height);
        setViewportDims({ width: cssW, height: cssH });
        applyScaleCssVars(pageContainerRef.current, scale);

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;

        const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;

        const renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        renderTaskRef.current = renderTask;
        const renderPromise = Promise.resolve(renderTask.promise);
        renderPromiseRef.current = renderPromise;
        try {
          await renderPromise;
        } finally {
          if (renderPromiseRef.current === renderPromise) renderPromiseRef.current = null;
        }
        if (renderTaskRef.current === renderTask) renderTaskRef.current = null;
        if (cancelled) return;

        const textContent = (await page.getTextContent()) as TextContent;
        if (cancelled) return;
        const textItems = extractPdfTextItems(textContent);
        const textDivs = await renderTextLayerSpans({
          pdfjs,
          textContent,
          textLayerDiv: textLayerRef.current,
          viewport,
          scale,
          textLayerInstanceRef,
          isCancelled: () => cancelled,
        });
        if (cancelled) return;

        const { text: joinedPageText, itemOffsets } = joinPdfTextItems(textItems);
        const convertPt = (x: number, y: number): readonly [number, number] => {
          const [vx, vy] = viewport.convertToViewportPoint(x, y);
          return [vx, vy];
        };
        setRenderedPage({ pageNumber: currentPage, joinedPageText, itemOffsets, textDivs, convertPt });
      } catch {
        // ignore cancelled renders or transient canvas aborts
      }
    };

    void renderPageAndText();
    return () => {
      cancelled = true;
      safeCancel(renderTaskRef.current);
      renderTaskRef.current = null;
      safeCancel(textLayerInstanceRef.current);
      textLayerInstanceRef.current = null;
    };
  }, [pdfDoc, currentPage, numPages, scale, loading, viewerMode, loadError, canvasRef, textLayerRef, pageContainerRef]);

  return { renderedPage, viewportDims };
}

export function computePageQuoteHighlights(
  renderedPage: RenderedPageData,
  activeQuote: PdfHighlightSpan,
  pageContainerEl: HTMLElement | null
): { readonly mergedRects: readonly PdfItemRect[]; readonly primaryRange: Range | null } {
  const ranges = resolveHighlightRangesOnPage(renderedPage.joinedPageText, activeQuote);
  if (ranges.length === 0) {
    return { mergedRects: [], primaryRange: null };
  }

  const domRanges: Range[] = [];
  const rawRects: PdfItemRect[] = [];
  for (const r of ranges) {
    const domRange = createDomRangeForCharSpan(
      renderedPage.textDivs,
      renderedPage.itemOffsets,
      r.matchStart,
      r.matchEnd
    );
    if (domRange) domRanges.push(domRange);
    const domRects = extractDomRangeViewportRects(domRange, pageContainerEl);
    if (domRects.length > 0) {
      rawRects.push(...domRects);
    } else {
      rawRects.push(
        ...findViewportRectsForRange(
          renderedPage.itemOffsets,
          r.matchStart,
          r.matchEnd,
          renderedPage.convertPt
        )
      );
    }
  }

  return {
    mergedRects: mergeCollinearHighlightRects(rawRects),
    primaryRange: domRanges[0] ?? null,
  };
}
