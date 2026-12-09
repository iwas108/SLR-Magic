import fs from 'node:fs';
import { joinPdfTextItems } from './pdf-geometry-join.mjs';

const EXTRACTOR_VERSION = 2;

async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    process.stderr.write('Missing file path argument', () => process.exit(1));
    return;
  }

  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const buf = fs.readFileSync(filePath);
    const data = new Uint8Array(buf);
    const doc = await pdfjs.getDocument({
      data,
      useSystemFonts: true,
      isEvalSupported: false,
    }).promise;

    const pages = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const textContent = await page.getTextContent();
      const { text: textRaw } = joinPdfTextItems(textContent.items);
      pages.push({ pageNumber: i, textRaw });
    }

    const payload = JSON.stringify({
      extractorVersion: EXTRACTOR_VERSION,
      pageCount: doc.numPages,
      pages,
    });
    process.stdout.write(payload, () => process.exit(0));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(msg, () => process.exit(1));
  }
}

void main();
