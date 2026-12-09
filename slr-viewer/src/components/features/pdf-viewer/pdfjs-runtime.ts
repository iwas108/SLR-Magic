export type PdfJsRuntimeModule = typeof import('pdfjs-dist');

let workerInitPromise: Promise<void> | null = null;

async function ensureInlinePdfWorker(): Promise<void> {
  const g = globalThis as { pdfjsWorker?: unknown };
  if (g.pdfjsWorker) return;
  if (!workerInitPromise) {
    workerInitPromise = import('pdfjs-dist/legacy/build/pdf.worker.min.mjs')
      .then((workerMod) => {
        g.pdfjsWorker = workerMod;
      })
      .catch((err) => {
        workerInitPromise = null;
        throw err;
      });
  }
  await workerInitPromise;
}

export async function loadPdfJsModule(_configureWorker = true): Promise<PdfJsRuntimeModule> {
  await ensureInlinePdfWorker();
  const mod = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return mod as unknown as PdfJsRuntimeModule;
}
