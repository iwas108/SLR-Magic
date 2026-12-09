'use client';

import { useEffect, useState, useRef } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { loadPdfJsModule } from '@/components/features/pdf-viewer/pdfjs-runtime';

export interface PdfDocLoadResult {
  readonly pdfDoc: PDFDocumentProxy | null;
  readonly numPages: number;
  readonly loading: boolean;
  readonly loadError: string | null;
}

export function usePdfDocLoader(
  pdfUrl?: string | null,
  pdfData?: Uint8Array | null,
  retryKey = 0
): PdfDocLoadResult {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);

  useEffect(() => {
    let active = true;
    let currentTask: { destroy?: () => Promise<void> } | null = null;
    if (!pdfData && !pdfUrl) {
      setPdfDoc(null);
      setNumPages(0);
      setLoading(false);
      setLoadError('No PDF source provided.');
      return;
    }

    setLoading(true);
    setLoadError(null);
    setPdfDoc(null);

    async function loadDoc() {
      try {
        const pdfjs = await loadPdfJsModule(true);
        if (!active) return;
        const loadingTask = pdfData
          ? pdfjs.getDocument({
              data: pdfData.slice(),
              useWasm: false,
              useWorkerFetch: false,
              useSystemFonts: false,
              disableRange: true,
              disableStream: true,
              disableAutoFetch: true,
              verbosity: 0,
            })
          : pdfjs.getDocument({ url: pdfUrl! });
        currentTask = loadingTask;
        const doc = await loadingTask.promise;
        if (!active) {
          try {
            void loadingTask.destroy?.();
            const d = doc as unknown as { destroy?: () => Promise<void> };
            void d.destroy?.();
          } catch {
            // ignore cleanup errors
          }
          return;
        }
        pdfDocRef.current = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);
      } catch (err) {
        if (!active) return;
        console.warn('[PdfCanvasViewer] Failed to load PDF in interactive mode:', err);
        setLoadError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      }
    }

    void loadDoc();
    return () => {
      active = false;
      if (currentTask && typeof currentTask.destroy === 'function') {
        try {
          void currentTask.destroy();
        } catch {
          // ignore
        }
      }
      if (pdfDocRef.current) {
        try {
          const d = pdfDocRef.current as unknown as { destroy?: () => Promise<void> };
          void d.destroy?.();
        } catch {
          // ignore
        }
        pdfDocRef.current = null;
      }
    };
  }, [pdfUrl, pdfData, retryKey]);

  return {
    pdfDoc,
    numPages,
    loading,
    loadError,
  };
}
