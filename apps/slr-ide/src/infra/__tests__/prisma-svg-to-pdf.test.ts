import { describe, expect, it } from 'vitest';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { renderPrisma2020Svg } from '@/domain/reporting/prisma-svg';
import { extractVisibleSvgTexts, parsePrismaSvg } from '../reporting/prisma-svg-parser';
import { renderPrismaSvgToPdf } from '../reporting/prisma-svg-to-pdf';

function decodePageContentOperators(doc: PDFDocument, pageIndex: number): string {
  const page = doc.getPage(pageIndex);
  const contents = page.node.Contents();
  const refsOrStreams: unknown[] = [];
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i += 1) {
      refsOrStreams.push(contents.lookup(i));
    }
  } else if (contents) {
    refsOrStreams.push(doc.context.lookup(contents));
  }

  return refsOrStreams
    .map((obj) => {
      if (obj instanceof PDFRawStream) {
        return Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1');
      }
      return '';
    })
    .join('\n');
}

describe('PRISMA 2020 SVG to Vector PDF rendering', () => {
  it('renders a true vector PDF with embedded fonts, fitted page size, and exact SVG text match', async () => {
    const metrics = computePrisma2020Flow({
      projectName: 'Precision & Recall <Review>',
      searchDateSummary: 'searches 13 Oct 2026',
      databaseSearches: [
        { sourceDb: 'IEEE Xplore', hitsReported: 120, rowsImported: 100 },
        { sourceDb: 'Scopus', hitsReported: 80, rowsImported: 60 },
      ],
      databaseRecordsIdentified: 160,
      databaseDuplicatesRemoved: 40,
      databaseBreakdown: [
        { name: 'IEEE Xplore', count: 120 },
        { name: 'Scopus', count: 80 },
      ],
      databaseAutomationRemoved: 10,
      databaseAutomationBreakdown: [
        { name: 'Date filter', count: 10, armBreakdown: 'S1 = 10' },
      ],
      databaseOtherRemoved: 2,
      otherMethodsRecordsIdentified: 16,
      otherMethodsDuplicatesRemoved: 2,
      otherMethodsUniqueRecords: 10,
      otherMethodsAutomationRemoved: 4,
      otherMethodsAutomationReason: 'ineligible document type or language',
      otherMethodsBreakdown: [
        { name: 'Google Scholar', count: 16, armBreakdown: 'GS1 10, GS2 6', hitsReported: 200 },
      ],
      stage1Decisions: [
        ...Array.from({ length: 40 }, (_, i) => ({ recordId: `db-inc-${i}`, decision: 'INCLUDE' as const })),
        ...Array.from({ length: 80 }, (_, i) => ({ recordId: `db-exc-${i}`, decision: 'EXCLUDE' as const, primaryReason: 'EC-1' })),
        ...Array.from({ length: 10 }, (_, i) => ({ recordId: `om-inc-${i}`, decision: 'INCLUDE' as const, isOtherMethods: true })),
      ],
      retrievalEvents: [
        ...Array.from({ length: 35 }, (_, i) => ({ recordId: `db-inc-${i}`, retrieved: true })),
        { recordId: 'db-inc-35', retrieved: false, reason: 'Paywalled & <PDF>' },
        ...Array.from({ length: 4 }, (_, i) => ({ recordId: `db-inc-${36 + i}`, retrieved: false, reason: 'NO_ACCESS' })),
        ...Array.from({ length: 10 }, (_, i) => ({ recordId: `om-inc-${i}`, retrieved: true, isOtherMethods: true })),
      ],
      stage2Decisions: [
        ...Array.from({ length: 20 }, (_, i) => ({ recordId: `db-inc-${i}`, decision: 'INCLUDE' as const })),
        ...Array.from({ length: 15 }, (_, i) => ({ recordId: `db-inc-${20 + i}`, decision: 'EXCLUDE' as const, primaryReason: 'EC-6' })),
        ...Array.from({ length: 8 }, (_, i) => ({ recordId: `om-inc-${i}`, decision: 'INCLUDE' as const, isOtherMethods: true })),
        ...Array.from({ length: 2 }, (_, i) => ({ recordId: `om-inc-${8 + i}`, decision: 'EXCLUDE' as const, primaryReason: 'EC-5', isOtherMethods: true })),
      ],
      stage3Decisions: [
        ...Array.from({ length: 28 }, (_, i) => ({
          recordId: i < 20 ? `db-inc-${i}` : `om-inc-${i - 20}`,
          decision: 'INCLUDE' as const,
          qaBand: i % 2 === 0 ? 'HIGH' : 'MODERATE',
        })),
      ],
      finalIncludedRecordIds: new Set([
        ...Array.from({ length: 20 }, (_, i) => `db-inc-${i}`),
        ...Array.from({ length: 8 }, (_, i) => `om-inc-${i}`),
      ]),
      codedRecordIds: new Set(Array.from({ length: 28 }, (_, i) => (i < 20 ? `db-inc-${i}` : `om-inc-${i - 20}`))),
    });

    const svg = renderPrisma2020Svg(metrics);
    const parsed = parsePrismaSvg(svg);
    const svgTexts = extractVisibleSvgTexts(svg);

    const pdfBytes = await renderPrismaSvgToPdf(svg);
    const header = Buffer.from(pdfBytes.slice(0, 8)).toString('ascii');
    expect(header.startsWith('%PDF-')).toBe(true);

    // 1. Verify fitted page dimensions match SVG viewBox at 0.75 pt/px + 16pt margins
    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBe(1);
    const page = doc.getPage(0);
    const { width, height } = page.getSize();
    expect(width).toBeCloseTo(parsed.viewBox.width * 0.75 + 32, 2);
    expect(height).toBeCloseTo(parsed.viewBox.height * 0.75 + 32, 2);

    // 2. Verify NO raster images exist in the PDF
    let imageObjectCount = 0;
    let fontFile2Count = 0;
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      const dict = obj instanceof PDFDict ? obj : obj instanceof PDFRawStream ? obj.dict : null;
      if (!dict) continue;
      if (dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) {
        imageObjectCount += 1;
      }
      if (dict.get(PDFName.of('Type')) === PDFName.of('FontDescriptor') && dict.get(PDFName.of('FontFile2'))) {
        fontFile2Count += 1;
      }
    }
    expect(imageObjectCount).toBe(0);
    expect(fontFile2Count).toBeGreaterThanOrEqual(2);

    // 3. Verify vector graphics + vector text operators in decompressed page content stream
    const operators = decodePageContentOperators(doc, 0);
    expect(operators).toMatch(/\bm\b/);
    expect(operators).toMatch(/\bl\b/);
    expect(operators).toMatch(/\bc\b/);
    expect(operators).toMatch(/\bBT\b/);
    expect(operators).toMatch(/\bTf\b/);
    expect(operators).toMatch(/\bTj\b/);
    expect(operators).toMatch(/\bET\b/);

    // 4. Extract text via pdfjs-dist and verify every visible SVG text string matches
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdfjsDoc = await pdfjs.getDocument({ data: pdfBytes.slice(), useSystemFonts: true }).promise;
    const pdfjsPage = await pdfjsDoc.getPage(1);
    const textContent = await pdfjsPage.getTextContent();
    const extracted = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ');

    expect(svgTexts.length).toBeGreaterThan(25);
    for (const line of svgTexts) {
      expect(extracted).toContain(line);
    }

    // Check rotated phase labels, XML-unescaped text, and absence of in-figure title/subtitle
    expect(extracted).toContain('IDENTIFICATION');
    expect(extracted).toContain('SCREENING');
    expect(extracted).toContain('INCLUDED');
    expect(extracted).toContain('Title & Abstract screening: n = 120');
    expect(extracted).toContain('Paywalled & <PDF>');
    expect(extracted).not.toContain('PRISMA 2020 Flow Diagram');
    expect(extracted).not.toContain('Precision & Recall <Review>');
    expect(extracted).toContain('Google Scholar: n = 16 (GS1 10, GS2 6; of 200 hits)');
    expect(extracted).toContain('Removed before screening — ineligible document type or language: n = 4');
    expect(extracted).toContain('Unique records: n = 10');
    expect(extracted).toContain('Studies included (databases)');
    expect(extracted).toContain('Studies included (other methods)');
    expect(extracted).toContain('Total studies included in review');
    expect(extracted).not.toMatch(/reconciliation/i);

    const arrowLines = parsed.primitives.filter(
      (p): p is Extract<typeof p, { kind: 'line' }> => p.kind === 'line' && p.hasArrowEnd
    );
    expect(arrowLines.some((l) => l.x1 === 180 && l.x2 === 340)).toBe(true);
    expect(arrowLines.some((l) => l.x1 === 860 && l.x2 === 720)).toBe(true);

    // 5. Verify taller SVG produces proportionally taller page size
    const tallerSvg = renderPrisma2020Svg({
      ...metrics,
      stage1ExclusionReasons: [
        ...metrics.stage1ExclusionReasons,
        { code: 'EC-2', label: 'Wrong domain', count: 10 },
        { code: 'EC-3', label: 'Not empirical study', count: 10 },
        { code: 'EC-4', label: 'Duplicate study', count: 10 },
      ],
    });
    const tallerPdfBytes = await renderPrismaSvgToPdf(tallerSvg);
    const tallerDoc = await PDFDocument.load(tallerPdfBytes);
    expect(tallerDoc.getPage(0).getSize().height).toBeGreaterThan(height);
  });

  it('rejects SVGs without a valid viewBox', async () => {
    await expect(renderPrismaSvgToPdf('<svg><text>No viewbox</text></svg>')).rejects.toThrow(/viewBox/);
  });
});
