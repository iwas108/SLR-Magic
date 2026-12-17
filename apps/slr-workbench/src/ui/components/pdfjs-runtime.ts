export type PdfJsRuntimeModule = typeof import('pdfjs-dist');

export async function loadPdfJsModule(configureWorker = true): Promise<PdfJsRuntimeModule> {
  const pdfjs = await import('pdfjs-dist');
  const hasInlineWorker = Boolean((globalThis as { pdfjsWorker?: unknown }).pdfjsWorker);
  if (configureWorker && !hasInlineWorker && pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = '/api/pdfjs/worker';
  }
  return pdfjs;
}
