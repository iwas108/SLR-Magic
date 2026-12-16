import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalPdfTextExtractor } from '../fulltext/pdf-text-extractor';

describe('LocalPdfTextExtractor with compressed PDFs', () => {
  let tempDir: string;
  let extractor: LocalPdfTextExtractor;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-pdf-test-'));
    extractor = new LocalPdfTextExtractor();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it(
    'extracts multi-page compressed PDFs and finds known sentences on target pages',
    { timeout: 30000 },
    async () => {
    // Generate PDF 1: 3 pages
    const doc1 = await PDFDocument.create();
    const font = await doc1.embedFont(StandardFonts.Helvetica);

    const p1 = doc1.addPage([600, 400]);
    p1.drawText('Title: Edge Digital Twin Architectures in Agriculture.', { font, size: 12, x: 50, y: 350 });

    const p2 = doc1.addPage([600, 400]);
    const knownSentence1 = 'Known sentence page 2: STM32 microcontroller executes MPC with 120us latency.';
    p2.drawText(knownSentence1, { font, size: 12, x: 50, y: 350 });

    const p3 = doc1.addPage([600, 400]);
    p3.drawText('Page 3: Conclusion and future field trials.', { font, size: 12, x: 50, y: 350 });

    const pdf1Bytes = await doc1.save(); // compressed streams
    const pdf1Path = path.join(tempDir, 'compressed_paper_1.pdf');
    fs.writeFileSync(pdf1Path, pdf1Bytes);

    // Generate PDF 2: 2 pages
    const doc2 = await PDFDocument.create();
    const font2 = await doc2.embedFont(StandardFonts.Helvetica);
    const p21 = doc2.addPage([600, 400]);
    p21.drawText('Title: Thermal Observer for Induction Motor on Raspberry Pi.', { font: font2, size: 12, x: 50, y: 350 });

    const p22 = doc2.addPage([600, 400]);
    const knownSentence2 = 'Known sentence page 2: Kalman filter state convergence validated within 50ms.';
    p22.drawText(knownSentence2, { font: font2, size: 12, x: 50, y: 350 });

    const pdf2Bytes = await doc2.save();
    const pdf2Path = path.join(tempDir, 'compressed_paper_2.pdf');
    fs.writeFileSync(pdf2Path, pdf2Bytes);

    // Test scanLocalPdfFolder
    const scanned = await extractor.scanLocalPdfFolder(tempDir);
    expect(scanned).toHaveLength(2);

    const f1 = scanned.find((f) => f.fileName === 'compressed_paper_1.pdf')!;
    expect(f1).toBeDefined();
    expect(f1.pageCount).toBe(3);
    expect(f1.pages).toHaveLength(3);
    expect(f1.pages[1]?.pageNumber).toBe(2);
    expect(f1.pages[1]?.textRaw).toContain(knownSentence1);

    const f2 = scanned.find((f) => f.fileName === 'compressed_paper_2.pdf')!;
    expect(f2).toBeDefined();
    expect(f2.pageCount).toBe(2);
    expect(f2.pages).toHaveLength(2);
    expect(f2.pages[1]?.pageNumber).toBe(2);
    expect(f2.pages[1]?.textRaw).toContain(knownSentence2);
  });

  it(
    'fails safely with extractionFailed: true on corrupt PDF without chunking raw bytes',
    { timeout: 30000 },
    async () => {
    const corruptPdfContent = '%PDF-1.4\nBROKEN_GARBLED_BINARY_CORRUPT_TRAILER_EOF_NOT_VALID_AT_ALL';
    const res = await extractor.extractPagesFromContent({
      fileName: 'corrupt_test.pdf',
      rawTextOrPdfContent: corruptPdfContent,
    });

    expect(res.extractionFailed).toBe(true);
    expect(res.pageCount).toBe(0);
    expect(res.pages).toHaveLength(0);
  });

  it('marks corrupt PDF in scanned folder as extractionFailed: true', { timeout: 30000 }, async () => {
    const corruptPath = path.join(tempDir, 'broken.pdf');
    fs.writeFileSync(corruptPath, '%PDF-1.7\nCorrupt pdf body without objects or xref table');

    const scanned = await extractor.scanLocalPdfFolder(tempDir);
    const brokenFile = scanned.find((f) => f.fileName === 'broken.pdf')!;
    expect(brokenFile).toBeDefined();
    expect(brokenFile.extractionFailed).toBe(true);
    expect(brokenFile.pageCount).toBe(0);
    expect(brokenFile.pages).toHaveLength(0);
  });
});
