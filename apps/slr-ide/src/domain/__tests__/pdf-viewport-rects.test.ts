import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import {
  buildNativePdfFragmentUrl,
  createPdfViewportConverter,
  extractPdfSearchSnippet,
  findViewportRectsForRange,
  resolveHighlightRangeOnPage,
} from '../fulltext/pdf-viewport-rects';
import { joinPdfTextItems, type PdfTextItem } from '../fulltext/pdf-geometry-join';

function extractItems(content: { readonly items: readonly unknown[] }): PdfTextItem[] {
  const result: PdfTextItem[] = [];
  for (const raw of content.items) {
    if (typeof raw === 'object' && raw !== null && 'str' in raw && typeof raw.str === 'string') {
      const it = raw as Record<string, unknown>;
      result.push({
        str: it.str as string,
        width: typeof it.width === 'number' ? it.width : undefined,
        height: typeof it.height === 'number' ? it.height : undefined,
        transform: Array.isArray(it.transform) ? (it.transform as number[]) : undefined,
        hasEOL: Boolean(it.hasEOL),
      });
    }
  }
  return result;
}

describe('Item 15 — Native PDF fragment helpers, v1/v2 highlight range resolution, and viewport transforms', () => {
  it('extracts 8–12 word search snippets and builds #page=N&search= fragment URLs', () => {
    const shortQuote = 'Bidirectional digital twin synchronizes valve actuation.';
    expect(extractPdfSearchSnippet(shortQuote)).toBe(shortQuote);

    const longQuote =
      'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen';
    const snippet = extractPdfSearchSnippet(longQuote);
    expect(snippet.split(' ')).toHaveLength(10);
    expect(snippet).toBe('One two three four five six seven eight nine ten');

    const url = buildNativePdfFragmentUrl('/api/projects/p1/fulltexts/files/f1', 7, shortQuote);
    expect(url).toContain('#page=7&search=');
    expect(decodeURIComponent(url.split('search=')[1] ?? '')).toBe(shortQuote);
  });

  it('resolves v2 offsets when stored matchStart/matchEnd came from v1 text, and returns null when unavailable', () => {
    const v2PageText =
      'Header Line\nParagraph one introduces the greenhouse controller.\nTarget quote on bidirectional state synchronization in real time.\nFooter';
    const targetQuote = 'Target quote on bidirectional state synchronization in real time.';
    const trueStart = v2PageText.indexOf(targetQuote);
    const trueEnd = trueStart + targetQuote.length;

    // 1. Exact v2 offsets match directly
    const direct = resolveHighlightRangeOnPage(v2PageText, {
      quote: targetQuote,
      matchStart: trueStart,
      matchEnd: trueEnd,
    });
    expect(direct).toEqual({ matchStart: trueStart, matchEnd: trueEnd });

    // 2. Shifted v1 offsets (pointing to wrong text "Header Line\nParagraph...") are corrected to true v2 offsets
    const correctedFromV1 = resolveHighlightRangeOnPage(v2PageText, {
      quote: targetQuote,
      matchStart: 0,
      matchEnd: 25,
    });
    expect(correctedFromV1).toEqual({ matchStart: trueStart, matchEnd: trueEnd });

    // 3. Unmatched quote returns null so viewer displays "Highlight unavailable" instead of a wrong box
    const unavailable = resolveHighlightRangeOnPage(v2PageText, {
      quote: 'Completely nonexistent sentence from another paper entirely.',
      matchStart: 5,
      matchEnd: 30,
    });
    expect(unavailable).toBeNull();
  });

  it('projects generated PDF text items accurately at zoom 100%, zoom 150%, and on a rotated page', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);

    // Page 1: standard 600x800 page
    const page1 = doc.addPage([600, 800]);
    page1.drawText('Header on page one', { x: 50, y: 740, size: 12, font });
    page1.drawText('Quoted calibration sentence for zoom test', { x: 50, y: 680, size: 12, font });

    // Page 2: rotated 90 degrees
    const page2 = doc.addPage([600, 800]);
    page2.setRotation(degrees(90));
    page2.drawText('Rotated page target quote for geometry check', { x: 80, y: 500, size: 12, font });

    const pdfBytes = new Uint8Array(await doc.save());
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdfDoc = await pdfjs.getDocument({
      data: pdfBytes,
      useSystemFonts: true,
    }).promise;

    // Page 1 at zoom 100% (scale = 1.0) and zoom 150% (scale = 1.5)
    const p1 = await pdfDoc.getPage(1);
    const p1Items = extractItems(await p1.getTextContent());
    const { text: p1Text, itemOffsets: p1Offsets } = joinPdfTextItems(p1Items);

    const p1Resolved = resolveHighlightRangeOnPage(p1Text, {
      quote: 'Quoted calibration sentence for zoom test',
    });
    expect(p1Resolved).not.toBeNull();

    const vp100 = p1.getViewport({ scale: 1.0 });
    const vp150 = p1.getViewport({ scale: 1.5 });
    const toPt = (vp: { convertToViewportPoint: (x: number, y: number) => number[] }) =>
      (x: number, y: number): readonly [number, number] => {
        const pt = vp.convertToViewportPoint(x, y);
        return [pt[0] ?? 0, pt[1] ?? 0]; // invariant-ok: viewport coordinate fallback
      };

    const rects100 = findViewportRectsForRange(
      p1Offsets,
      p1Resolved!.matchStart,
      p1Resolved!.matchEnd,
      toPt(vp100)
    );
    const rects150 = findViewportRectsForRange(
      p1Offsets,
      p1Resolved!.matchStart,
      p1Resolved!.matchEnd,
      toPt(vp150)
    );

    expect(rects100.length).toBeGreaterThan(0);
    expect(rects150.length).toBe(rects100.length);

    // Verify y-axis flip (y=680 in bottom-up 800pt page -> y ~ 108..120 in top-down canvas at 100%)
    const r100 = rects100[0]!;
    const r150 = rects150[0]!;
    expect(r100.x).toBeCloseTo(50, 0);
    expect(r100.y).toBeGreaterThan(100);
    expect(r100.y).toBeLessThan(130);
    expect(r100.width).toBeGreaterThan(150);

    // Verify 150% zoom scales x, y, width, height by 1.5x
    expect(r150.x).toBeCloseTo(r100.x * 1.5, 2);
    expect(r150.y).toBeCloseTo(r100.y * 1.5, 2);
    expect(r150.width).toBeCloseTo(r100.width * 1.5, 2);
    expect(r150.height).toBeCloseTo(r100.height * 1.5, 2);

    // Page 2: rotated 90 degrees via page.setRotation(degrees(90))
    const p2 = await pdfDoc.getPage(2);
    const p2Items = extractItems(await p2.getTextContent());
    const { text: p2Text, itemOffsets: p2Offsets } = joinPdfTextItems(p2Items);

    const p2Resolved = resolveHighlightRangeOnPage(p2Text, {
      quote: 'Rotated page target quote for geometry check',
    });
    expect(p2Resolved).not.toBeNull();

    const vpRot90 = p2.getViewport({ scale: 1.0 });
    const convertRot90 = toPt(vpRot90);
    const rectsRot90 = findViewportRectsForRange(
      p2Offsets,
      p2Resolved!.matchStart,
      p2Resolved!.matchEnd,
      convertRot90
    );
    const allSpansRot90 = findViewportRectsForRange(
      p2Offsets,
      0,
      p2Text.length,
      convertRot90
    );
    expect(rectsRot90.length).toBeGreaterThan(0);
    // In 90° rotation, horizontal PDF text becomes vertical in viewport (height > width) and overlaps its text span
    const hlRot = rectsRot90[0]!;
    const spanRot = allSpansRot90.find((s) => s.itemIndex === hlRot.itemIndex)!;
    expect(hlRot.x).toBeCloseTo(spanRot.x, 3);
    expect(hlRot.y).toBeCloseTo(spanRot.y, 3);
    expect(hlRot.height).toBeGreaterThan(100);

    // Also verify rotated text transform [0, 12, -12, 0, 100, 200] with createPdfViewportConverter
    const pureVp = createPdfViewportConverter({ width: 600, height: 800, scale: 1.0, rotation: 0 });
    const rotatedItemJoined = joinPdfTextItems([
      { str: 'Vertical sensor label', width: 110, height: 12, transform: [0, 12, -12, 0, 100, 200] },
    ]);
    const rotItemRects = findViewportRectsForRange(
      rotatedItemJoined.itemOffsets,
      0,
      rotatedItemJoined.text.length,
      pureVp.convertToViewportPoint
    );
    expect(rotItemRects).toHaveLength(1);
    expect(rotItemRects[0]!.width).toBeCloseTo(12, 1);
    expect(rotItemRects[0]!.height).toBeCloseTo(110, 1);
  });

  it('covers all edge cases in extractPdfSearchSnippet and buildNativePdfFragmentUrl', () => {
    expect(extractPdfSearchSnippet('')).toBe('');
    expect(extractPdfSearchSnippet('   \t\n  ')).toBe('');
    expect(buildNativePdfFragmentUrl('/base')).toBe('/base');
    expect(buildNativePdfFragmentUrl('/base', 0, '')).toBe('/base');
    expect(buildNativePdfFragmentUrl('/base', -5, null)).toBe('/base');
    expect(buildNativePdfFragmentUrl('/base', null, '   ')).toBe('/base');
    expect(buildNativePdfFragmentUrl('/base', 3, null)).toBe('/base#page=3');
    expect(buildNativePdfFragmentUrl('/base', null, 'hello world')).toBe('/base#search=hello%20world');
  });

  it('covers all edge cases in resolveHighlightRangeOnPage', () => {
    expect(resolveHighlightRangeOnPage('', { quote: 'a' })).toBeNull();
    expect(resolveHighlightRangeOnPage('Some long text here', { quote: '', matchStart: 5, matchEnd: 9 })).toEqual({ matchStart: 5, matchEnd: 9 });
    expect(resolveHighlightRangeOnPage('Some long text here', { quote: undefined, matchStart: 5, matchEnd: 9 })).toEqual({ matchStart: 5, matchEnd: 9 });
    expect(resolveHighlightRangeOnPage('Some long text here', { quote: '', matchStart: -1, matchEnd: 4 })).toBeNull();

    // Valid range where normalized quote matches sliceCheck via ellipsis
    const ellipsisText = 'Alpha beta gamma delta epsilon';
    expect(
      resolveHighlightRangeOnPage(ellipsisText, { quote: 'Alpha ... epsilon', matchStart: 0, matchEnd: ellipsisText.length })
    ).toEqual({ matchStart: 0, matchEnd: ellipsisText.length });

    // Valid range where normalized quote matches sliceCheck
    const pageText = 'The quick brown fox jumps over the lazy dog';
    expect(
      resolveHighlightRangeOnPage(pageText, { quote: 'fox jumps', matchStart: 16, matchEnd: 25 })
    ).toEqual({ matchStart: 16, matchEnd: 25 });
  });

  it('covers all rotations and degenerate transforms in viewport conversion', () => {
    // Rotations 0, 90, 180, 270
    const vp0 = createPdfViewportConverter({ width: 100, height: 200, scale: 2 });
    expect(vp0.width).toBe(200);
    expect(vp0.height).toBe(400);
    expect(vp0.convertToViewportPoint(10, 20)).toEqual([20, (200 - 20) * 2]);

    const vp90 = createPdfViewportConverter({ width: 100, height: 200, scale: 1, rotation: 90 });
    expect(vp90.width).toBe(200);
    expect(vp90.height).toBe(100);
    expect(vp90.convertToViewportPoint(10, 20)).toEqual([20, 10]);

    const vp180 = createPdfViewportConverter({ width: 100, height: 200, scale: 1, rotation: 180 });
    expect(vp180.width).toBe(100);
    expect(vp180.height).toBe(200);
    expect(vp180.convertToViewportPoint(10, 20)).toEqual([90, 20]);

    const vp270 = createPdfViewportConverter({ width: 100, height: 200, scale: 1, rotation: 270 });
    expect(vp270.width).toBe(200);
    expect(vp270.height).toBe(100);
    expect(vp270.convertToViewportPoint(10, 20)).toEqual([180, 90]);

    // Degenerate transforms (scaleX == 0, scaleY == 0, zero width/height, fallback height, NaN coords)
    const degenerateItem = {
      itemIndex: 0,
      start: 0,
      end: 4,
      transform: [Number.NaN, Number.POSITIVE_INFINITY, 0, 0, 0, 0] as readonly number[],
      width: 0,
      height: 0,
    };
    const scaleYFallbackItem = { itemIndex: 1, start: 0, end: 4, transform: [10, 0, 0, 12, 0, 0], width: 0, height: 0 };
    const scaleXFallbackItem = { itemIndex: 2, start: 0, end: 4, transform: [10, 0, 0, 0, 0, 0], width: 0, height: 0 };
    const nonMatchingItem = { itemIndex: 3, start: 10, end: 20, transform: [1, 0, 0, 1, 0, 0], width: 10, height: 10 };
    const rects = findViewportRectsForRange(
      [degenerateItem, scaleYFallbackItem, scaleXFallbackItem, nonMatchingItem],
      0,
      4,
      vp0.convertToViewportPoint
    );
    expect(rects).toHaveLength(3);
    expect(rects[0]!.width).toBe(0);
    expect(rects[0]!.height).toBeGreaterThan(0);
    expect(rects[1]!.height).toBeGreaterThan(0);
    expect(rects[2]!.height).toBeGreaterThan(0);
  });
});
