export type PdfJsRuntimeModule = typeof import('pdfjs-dist');

export async function loadPdfJsModule(configureWorker = true): Promise<PdfJsRuntimeModule> {
  const mod = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdfjs = mod as unknown as PdfJsRuntimeModule;
  const hasInlineWorker = Boolean((globalThis as { pdfjsWorker?: unknown }).pdfjsWorker);
  if (configureWorker && !hasInlineWorker && pdfjs.GlobalWorkerOptions) {
    const version = encodeURIComponent(pdfjs.version || 'unknown');
    pdfjs.GlobalWorkerOptions.workerSrc = `/api/pdfjs/worker?v=${version}&build=legacy`;
  }
  return pdfjs;
}
