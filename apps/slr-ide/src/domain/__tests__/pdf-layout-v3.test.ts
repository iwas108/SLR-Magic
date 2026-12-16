import { describe, expect, it } from 'vitest';
import {
  formatPageTaggedDocumentV3,
  joinPdfTextItemsV3,
  verifyProposalQuotesAgainstPages,
  V3_EXTRACTOR_VERSION,
} from '../fulltext/pdf-layout-v3';
import type { PdfTextItemLike } from '../fulltext/pdf-geometry-join';

describe('pdf-layout-v3', () => {
  it('handles empty items and single-column aligned multi-column tables', () => {
    expect(V3_EXTRACTOR_VERSION).toBe(3);
    expect(joinPdfTextItemsV3([])).toEqual({
      text: '',
      columns: 1,
      tables: [],
      charCount: 0,
    });

    const tableItems: PdfTextItemLike[] = [
      { str: 'Intro paragraph on single column.', width: 450, height: 10, transform: [10, 0, 0, 10, 40, 760] },
      { str: 'Model', width: 40, height: 10, transform: [10, 0, 0, 10, 40, 700] },
      { str: 'RAM', width: 35, height: 10, transform: [10, 0, 0, 10, 200, 700] },
      { str: 'Latency', width: 45, height: 10, transform: [10, 0, 0, 10, 360, 700] },
      { str: 'LSTM', width: 40, height: 10, transform: [10, 0, 0, 10, 40, 680] },
      { str: '202KB', width: 40, height: 10, transform: [10, 0, 0, 10, 200, 680] },
      { str: '14ms', width: 35, height: 10, transform: [10, 0, 0, 10, 360, 680] },
    ];

    const res = joinPdfTextItemsV3(tableItems, { pageWidth: 600 });
    expect(res.columns).toBe(1);
    expect(res.tables).toHaveLength(1);
    expect(res.text).toContain('Model | RAM | Latency');
    expect(res.text).toContain('LSTM | 202KB | 14ms');
  });

  it('reconstructs 2-column reading order (top banner -> left col -> right col -> bottom footer)', () => {
    const twoColItems: PdfTextItemLike[] = [
      { str: 'Title Banner Across Both Columns', width: 420, height: 12, transform: [12, 0, 0, 12, 60, 780] },
      { str: 'Left col line 1', width: 180, height: 10, transform: [10, 0, 0, 10, 40, 720] },
      { str: 'Right col line 1', width: 180, height: 10, transform: [10, 0, 0, 10, 340, 720] },
      { str: 'Left col line 2', width: 180, height: 10, transform: [10, 0, 0, 10, 40, 700] },
      { str: 'Right col line 2', width: 180, height: 10, transform: [10, 0, 0, 10, 340, 700] },
      { str: 'Left col line 3', width: 180, height: 10, transform: [10, 0, 0, 10, 40, 680] },
      { str: 'Right col line 3', width: 180, height: 10, transform: [10, 0, 0, 10, 340, 680] },
      { str: 'Bottom Footer Spanning Both Columns', width: 420, height: 10, transform: [10, 0, 0, 10, 60, 100] },
    ];

    const res = joinPdfTextItemsV3(twoColItems, { pageWidth: 600 });
    expect(res.columns).toBe(2);
    const idxTitle = res.text.indexOf('Title Banner');
    const idxL3 = res.text.indexOf('Left col line 3');
    const idxR1 = res.text.indexOf('Right col line 1');
    const idxFooter = res.text.indexOf('Bottom Footer');
    expect(idxTitle).toBeLessThan(idxL3);
    expect(idxL3).toBeLessThan(idxR1);
    expect(idxR1).toBeLessThan(idxFooter);
  });

  it('formats [Page N] documents and verifies proposal quotes into VERIFIED / PARTIAL / UNVERIFIED', () => {
    const pages = [
      { pageNumber: 2, text: 'Latency was 12 ms on Raspberry Pi 4.' },
      { pageNumber: 1, text: 'We propose an edge digital twin for hydroponic farming.' },
    ];
    const doc = formatPageTaggedDocumentV3(pages);
    expect(doc.startsWith('[Page 1]')).toBe(true);
    expect(doc).toContain('[Page 2]');

    const verified = verifyProposalQuotesAgainstPages({
      pages,
      quotes: [
        { fieldKey: 'domain', pageNumber: 1, quoteText: 'edge digital twin for hydroponic farming' },
        { fieldKey: 'latency', pageNumber: 2, quoteText: 'Latency was 12 ms on Raspberry Pi 4.' },
      ],
    });
    expect(verified.groundingStatus).toBe('VERIFIED');
    expect(verified.verifiedCount).toBe(2);
    expect(verified.exactCount).toBe(2);

    const partial = verifyProposalQuotesAgainstPages({
      pages,
      quotes: [
        { fieldKey: 'domain', pageNumber: 1, quoteText: 'edge digital twin for hydroponic farming' },
        { fieldKey: 'hallucinated', pageNumber: 2, quoteText: 'totally fabricated metric 999 GHz' },
      ],
    });
    expect(partial.groundingStatus).toBe('PARTIAL');
    expect(partial.verifiedCount).toBe(1);

    const unverified = verifyProposalQuotesAgainstPages({
      pages,
      quotes: [
        { fieldKey: 'empty', pageNumber: 1, quoteText: '   ' },
        { fieldKey: 'missing', pageNumber: null, quoteText: 'nonexistent quote' },
      ],
    });
    expect(unverified.groundingStatus).toBe('UNVERIFIED');
    expect(unverified.totalCount).toBe(1);
    expect(unverified.quoteSpans[0]?.pageNumber).toBe(1);
  });
});
