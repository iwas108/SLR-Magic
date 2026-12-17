import fs from 'node:fs';
import type { PdfTextItemLike } from '@/domain/fulltext/pdf-geometry-join';

export interface RawPdfPageItems {
  readonly pageNumber: number;
  readonly pageWidth: number;
  readonly items: readonly PdfTextItemLike[];
}

export async function extractPdfPageItemsFromFile(
  absFilePath: string
): Promise<readonly RawPdfPageItems[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const buf = fs.readFileSync(absFilePath);
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buf),
    useSystemFonts: true,
  }).promise;

  const pages: RawPdfPageItems[] = [];
  for (let i = 1; i <= doc.numPages; i += 1) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 1.0 });
    const textContent = await page.getTextContent();
    pages.push({
      pageNumber: i,
      pageWidth: viewport.width,
      items: textContent.items as readonly PdfTextItemLike[],
    });
  }
  return pages;
}
