import * as pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs';
import * as pdfjs from 'pdfjs-dist/build/pdf.min.mjs';
import type { PdfJsRuntimeModule } from '@/ui/components/pdfjs-runtime';

(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfWorker;

export async function loadPdfJsModule(): Promise<PdfJsRuntimeModule> {
  return pdfjs as unknown as PdfJsRuntimeModule;
}
