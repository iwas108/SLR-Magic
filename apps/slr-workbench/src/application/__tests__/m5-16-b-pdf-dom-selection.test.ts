import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PdfItemOffset, PdfItemRect } from '@/domain/fulltext/pdf-geometry-join';
import {
  createDomRangeForCharSpan,
  extractDomRangeViewportRects,
  findMatchingPageInPdfDoc,
  mergeCollinearHighlightRects,
  selectDomRangeInWindow,
} from '@/ui/components/pdf-viewer-geometry';

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

afterEach(() => {
  if (originalDocument === undefined) {
    delete (globalThis as { document?: Document }).document;
  } else {
    globalThis.document = originalDocument;
  }
  if (originalWindow === undefined) {
    delete (globalThis as { window?: Window & typeof globalThis }).window;
  } else {
    globalThis.window = originalWindow;
  }
});

describe('mergeCollinearHighlightRects', () => {
  it('merges same-line rects and preserves two-column gutter splits', () => {
    expect(mergeCollinearHighlightRects([])).toEqual([]);
    const single: PdfItemRect[] = [{ itemIndex: 0, x: 10, y: 20, width: 40, height: 12 }];
    expect(mergeCollinearHighlightRects(single)).toEqual(single);

    const twoCol: PdfItemRect[] = [
      { itemIndex: 0, x: 20, y: 100, width: 50, height: 12 },
      { itemIndex: 1, x: 74, y: 101, width: 60, height: 12 },
      { itemIndex: 2, x: 320, y: 100, width: 80, height: 12 },
      { itemIndex: 3, x: 20, y: 120, width: 90, height: 12 },
    ];
    const merged = mergeCollinearHighlightRects(twoCol);
    expect(merged).toHaveLength(3);
    expect(merged[0]!.x).toBe(20);
    expect(merged[0]!.width).toBe(114);
    expect(merged[1]!.x).toBe(320);
    expect(merged[2]!.y).toBe(120);
  });
});

describe('DOM Range creation, viewport rect extraction, and window selection', () => {
  function installFakeDom(activeTag = 'DIV') {
    const selectedRanges: Range[] = [];
    const fakeSelection = {
      removeAllRanges: vi.fn(() => {
        selectedRanges.length = 0;
      }),
      addRange: vi.fn((r: Range) => {
        selectedRanges.push(r);
      }),
      toString: () => (selectedRanges.length > 0 ? 'digital-twin framework' : ''),
    };
    const fakeRange = {
      startContainer: null as Node | null,
      startOffset: 0,
      endContainer: null as Node | null,
      endOffset: 0,
      setStart(node: Node, off: number) {
        this.startContainer = node;
        this.startOffset = off;
      },
      setEnd(node: Node, off: number) {
        this.endContainer = node;
        this.endOffset = off;
      },
      getClientRects: () => [
        { left: 110, top: 220, width: 80, height: 14 },
        { left: 110, top: 240, width: 0.2, height: 14 },
      ],
    };

    globalThis.document = {
      activeElement: { tagName: activeTag },
      createRange: () => fakeRange,
    } as unknown as Document;

    globalThis.window = {
      getSelection: () => fakeSelection,
    } as unknown as Window & typeof globalThis;

    return { fakeRange, fakeSelection };
  }

  function makeSpan(text: string, connected = true): HTMLElement {
    const textNode = { nodeType: 3, length: text.length, textContent: text } as unknown as Text;
    return {
      firstChild: textNode,
      childNodes: [textNode],
      isConnected: connected,
    } as unknown as HTMLElement;
  }

  it('builds a DOM Range across TextLayer divs and extracts viewport-relative rects', () => {
    installFakeDom('DIV');
    const divs = [makeSpan('digital-twin'), makeSpan('framework')];
    const offsets: PdfItemOffset[] = [
      { itemIndex: 0, start: 0, end: 12, width: 60, height: 12, transform: [12, 0, 0, 12, 0, 0] },
      { itemIndex: 1, start: 13, end: 22, width: 55, height: 12, transform: [12, 0, 0, 12, 64, 0] },
    ];

    const range = createDomRangeForCharSpan(divs, offsets, 4, 18);
    expect(range).not.toBeNull();
    expect(selectDomRangeInWindow(range, false)).toBe('digital-twin framework');
    expect(selectDomRangeInWindow(range, true)).toBe('');

    const container = { getBoundingClientRect: () => ({ left: 100, top: 200, width: 600, height: 800 }) } as unknown as HTMLElement;
    const rects = extractDomRangeViewportRects(range, container, 2);
    expect(rects).toEqual([{ itemIndex: 2, x: 10, y: 20, width: 80, height: 14 }]);
  });

  it('guards disconnected nodes, collapsed single-node ranges, and active form inputs', () => {
    installFakeDom('INPUT');
    const disconnected = makeSpan('alpha', false);
    const offsets: PdfItemOffset[] = [
      { itemIndex: 0, start: 0, end: 5, width: 30, height: 10, transform: [10, 0, 0, 10, 0, 0] },
    ];

    expect(createDomRangeForCharSpan([disconnected], offsets, 0, 5)).toBeNull();
    expect(createDomRangeForCharSpan([], offsets, 0, 5)).toBeNull();

    const connected = makeSpan('alpha', true);
    expect(createDomRangeForCharSpan([connected], offsets, 5, 5)).toBeNull();
    const validRange = createDomRangeForCharSpan([connected], offsets, 1, 4);
    expect(validRange).not.toBeNull();
    expect(selectDomRangeInWindow(validRange, false)).toBe('');
  });
});

describe('findMatchingPageInPdfDoc', () => {
  it('locates a quote on another page while skipping currentPage and respecting cancellation', async () => {
    const makeContent = (str: string) => ({ items: [{ str, width: 100, height: 12, transform: [12, 0, 0, 12, 10, 700], hasEOL: false }] });
    const fakeDoc = {
      getPage: async (p: number) => ({
        getTextContent: async () =>
          p === 1
            ? makeContent('Introductory abstract overview')
            : makeContent('This study builds a DT-MPC frame-\nwork for converters'),
      }),
    };

    const hit = await findMatchingPageInPdfDoc(fakeDoc, 2, 1, 'DT-MPC framework for converters', () => false);
    expect(hit).toBe(2);

    const canceled = await findMatchingPageInPdfDoc(fakeDoc, 2, 1, 'DT-MPC framework for converters', () => true);
    expect(canceled).toBeNull();

    const miss = await findMatchingPageInPdfDoc(fakeDoc, 2, 1, 'nonexistent passage anywhere', () => false);
    expect(miss).toBeNull();
  });
});
