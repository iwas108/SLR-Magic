import { describe, expect, it } from 'vitest';
import {
  joinPdfTextItems,
  findItemRectsForRange,
  type PdfTextItemLike,
} from '../pdf-geometry-join';

describe('pdf-geometry-join domain tests', () => {
  it('handles empty items array', () => {
    const res = joinPdfTextItems([]);
    expect(res.text).toBe('');
    expect(res.itemOffsets).toEqual([]);
  });

  it('handles sparse/undefined items and missing transform/dimensions', () => {
    const items: Array<PdfTextItemLike | undefined> = [
      undefined,
      { str: 'Hello' } as unknown as PdfTextItemLike,
      { str: ' World', width: 20, height: 10, transform: [10, 0, 0, 10, 50, 0] },
    ];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = joinPdfTextItems(items as any);
    expect(res.text).toBe('Hello World');
    expect(res.itemOffsets.length).toBe(2);
    expect(res.itemOffsets[0]!.width).toBe(0);
    expect(res.itemOffsets[0]!.height).toBe(1);
  });

  it('joins items without transforms on same default line', () => {
    const items: PdfTextItemLike[] = [
      { str: 'Hello' },
      { str: 'world' },
    ];
    const res = joinPdfTextItems(items);
    expect(res.text).toBe('Helloworld');
  });

  it('adds newline when prevItem has hasEOL=true', () => {
    const items: PdfTextItemLike[] = [
      { str: 'Line 1', transform: [10, 0, 0, 10, 10, 700], width: 30, height: 10, hasEOL: true },
      { str: 'Line 2', transform: [10, 0, 0, 10, 10, 680], width: 30, height: 10, hasEOL: false },
    ];
    const res = joinPdfTextItems(items);
    expect(res.text).toBe('Line 1\nLine 2');
  });

  it('adds newline when items are on different lines without hasEOL', () => {
    const items: PdfTextItemLike[] = [
      { str: 'Heading', transform: [10, 0, 0, 10, 10, 700], width: 40, height: 10, hasEOL: false },
      { str: 'Body paragraph', transform: [10, 0, 0, 10, 10, 670], width: 80, height: 10, hasEOL: false },
    ];
    const res = joinPdfTextItems(items);
    expect(res.text).toBe('Heading\nBody paragraph');
  });

  it('does not add space when boundary space already exists', () => {
    const items: PdfTextItemLike[] = [
      { str: 'Word1 ', transform: [10, 0, 0, 10, 10, 700], width: 30, height: 10, hasEOL: false },
      { str: 'Word2', transform: [10, 0, 0, 10, 50, 700], width: 30, height: 10, hasEOL: false },
    ];
    const res = joinPdfTextItems(items);
    expect(res.text).toBe('Word1 Word2');
  });

  it('adds trailing newline if last item has hasEOL=true', () => {
    const items: PdfTextItemLike[] = [
      { str: 'Last line', transform: [10, 0, 0, 10, 10, 700], width: 40, height: 10, hasEOL: true },
    ];
    const res = joinPdfTextItems(items);
    expect(res.text).toBe('Last line\n');
  });

  describe('findItemRectsForRange', () => {
    it('finds overlapping item rects accurately for character range', () => {
      const items: PdfTextItemLike[] = [
        { str: 'Alpha', transform: [10, 0, 0, 10, 10, 700], width: 25, height: 10, hasEOL: false },
        { str: 'Beta', transform: [10, 0, 0, 10, 45, 700], width: 20, height: 10, hasEOL: false },
        { str: 'Gamma', transform: [10, 0, 0, 10, 75, 700], width: 30, height: 10, hasEOL: false },
      ];
      const { itemOffsets } = joinPdfTextItems(items);
      // 'Alpha Beta Gamma' -> Alpha [0, 5], Beta [6, 10], Gamma [11, 16]
      const rects = findItemRectsForRange(itemOffsets, 4, 12);
      expect(rects.length).toBe(3); // overlaps Alpha (ends at 5), Beta [6, 10], Gamma (starts at 11)
      expect(rects[0]!.x).toBe(10);
      expect(rects[1]!.x).toBe(45);
      expect(rects[2]!.x).toBe(75);

      // Outside ranges
      expect(findItemRectsForRange(itemOffsets, 100, 120)).toEqual([]);
      expect(findItemRectsForRange(itemOffsets, 0, 0)).toEqual([]);
    });
  });
});
