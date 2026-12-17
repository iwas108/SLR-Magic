import { describe, expect, it } from 'vitest';
import {
  createPdfViewportConverter,
  findViewportRectsForRange,
  projectItemOffsetToViewportRect,
  resolveHighlightRangesOnPage,
} from '../fulltext/pdf-viewport-rects';
import type { PdfItemOffset } from '../fulltext/pdf-geometry-join';
import {
  buildSrcWordIndex,
  resolveGlobalWordRangeOffsets,
  resolveWordWindowOffsetsInPage,
} from '../screening/quote-compact-matcher';
import { matchQuoteInFullText } from '../screening/quote-verifier';

describe('resolveHighlightRangesOnPage & sub-item viewport slicing', () => {
  it('handles empty, range-only, single-line, multi-segment ellipsis, and fallback ranges', () => {
    const pageText =
      'To overcome this bottleneck, this article introduces a digital-twin-based MPC (DT-MPC) frame-\nwork for control and reduces training latency across topologies.';

    expect(resolveHighlightRangesOnPage('', { quote: 'anything' })).toEqual([]);
    expect(resolveHighlightRangesOnPage(pageText, { quote: 'completely absent phrase here' })).toEqual([]);
    expect(resolveHighlightRangesOnPage(pageText, { matchStart: 0, matchEnd: 12 })).toEqual([
      { matchStart: 0, matchEnd: 12 },
    ]);

    const hyphenQuote =
      'To overcome this bottleneck, this article introduces a digital-twin-based MPC framework for control';
    const single = resolveHighlightRangesOnPage(pageText, { quote: hyphenQuote });
    expect(single).toHaveLength(1);
    expect(pageText.slice(single[0]!.matchStart, single[0]!.matchEnd)).toContain('frame-\nwork');

    const multi = resolveHighlightRangesOnPage(pageText, {
      quote: 'this article introduces a digital-twin-based MPC ... reduces training latency across topologies',
    });
    expect(multi).toHaveLength(2);
    expect(pageText.slice(multi[0]!.matchStart, multi[0]!.matchEnd)).toContain('introduces');
    expect(pageText.slice(multi[1]!.matchStart, multi[1]!.matchEnd)).toContain('reduces');

    // Explicit overall bounds inside normQuote where sub-segment lookup fails and falls back to [overall]
    const fallbackStart = pageText.indexOf('reduces training latency');
    const fallbackEnd = fallbackStart + 'reduces training latency'.length;
    const fallback = resolveHighlightRangesOnPage(pageText, {
      quote: 'unmatched leading phrase ... reduces training latency',
      matchStart: fallbackStart,
      matchEnd: fallbackEnd,
    });
    expect(fallback).toEqual([{ matchStart: fallbackStart, matchEnd: fallbackEnd }]);
  });

  it('slices sub-item character ranges proportionally and supports default 2-arg projection', () => {
    const conv = createPdfViewportConverter({ width: 612, height: 792, scale: 1 });
    const item: PdfItemOffset = {
      itemIndex: 0,
      start: 0,
      end: 17,
      width: 170,
      height: 12,
      transform: [12, 0, 0, 12, 50, 700],
    };

    const fullRect = projectItemOffsetToViewportRect(item, conv.convertToViewportPoint);
    expect(fullRect.x).toBeCloseTo(50, 4);
    expect(fullRect.width).toBeCloseTo(170, 4);

    const sliced = findViewportRectsForRange([item], 6, 11, conv.convertToViewportPoint);
    expect(sliced).toHaveLength(1);
    expect(sliced[0]!.x).toBeCloseTo(50 + 170 * (6 / 17), 3);
    expect(sliced[0]!.width).toBeCloseTo(170 * (5 / 17), 3);

    const emptyWidthItem: PdfItemOffset = { ...item, itemIndex: 1, start: 18, end: 18, width: 0 };
    expect(findViewportRectsForRange([emptyWidthItem], 17, 19, conv.convertToViewportPoint)).toHaveLength(1);
  });
});

describe('quote-compact-matcher word offset bounds & resolvers', () => {
  it('validates invalid window bounds and compact length mismatches', () => {
    expect(resolveWordWindowOffsetsInPage('hello world', ['hello', 'world'], 0, 0)).toBeNull();
    expect(resolveWordWindowOffsetsInPage('hello world', ['hello', 'world'], -1, 1)).toBeNull();
    expect(resolveWordWindowOffsetsInPage('hello world', ['hello', 'world'], 1, 5)).toBeNull();
    expect(resolveWordWindowOffsetsInPage('hello world', [''], 0, 1)).toBeNull();
    expect(resolveWordWindowOffsetsInPage('hi', ['longerword'], 0, 1)).toBeNull();

    const valid = resolveWordWindowOffsetsInPage('alpha frame-\nwork gamma', ['alpha', 'framework', 'gamma'], 1, 1);
    expect(valid).not.toBeNull();
    expect('alpha frame-\nwork gamma'.slice(valid!.start, valid!.end)).toBe('frame-\nwork');
  });

  it('builds word index and resolves global offsets with pages and without pages', () => {
    const noPageIdx = buildSrcWordIndex([], 'alpha beta gamma');
    expect(noPageIdx.srcWords).toEqual(['alpha', 'beta', 'gamma']);
    const resolvedNoPage = resolveGlobalWordRangeOffsets({
      pageMetaByNum: noPageIdx.pageMetaByNum,
      pageNum: null,
      cleanSource: 'alpha beta gamma',
      srcWords: noPageIdx.srcWords,
      globalWordStart: 1,
      wordCount: 2,
    });
    expect(resolvedNoPage).toEqual({ start: 6, end: 16 });
    expect(
      resolveGlobalWordRangeOffsets({
        pageMetaByNum: noPageIdx.pageMetaByNum,
        pageNum: null,
        cleanSource: 'alpha beta gamma',
        srcWords: noPageIdx.srcWords,
        globalWordStart: 9,
        wordCount: 1,
      })
    ).toEqual({ start: null, end: null });

    const pagedIdx = buildSrcWordIndex([{ pageNumber: 1, text: 'alpha beta' }], 'alpha beta');
    expect(
      resolveGlobalWordRangeOffsets({
        pageMetaByNum: pagedIdx.pageMetaByNum,
        pageNum: 99,
        cleanSource: 'alpha beta',
        srcWords: pagedIdx.srcWords,
        globalWordStart: 0,
        wordCount: 1,
      })
    ).toEqual({ start: null, end: null });
    expect(
      resolveGlobalWordRangeOffsets({
        pageMetaByNum: pagedIdx.pageMetaByNum,
        pageNum: 1,
        cleanSource: 'alpha beta',
        srcWords: pagedIdx.srcWords,
        globalWordStart: 5,
        wordCount: 1,
      })
    ).toEqual({ start: null, end: null });
  });
});

describe('quote-verifier offset population across match types', () => {
  it('populates matchStart/matchEnd for hyphenated EXACT without [Page] markers, FUZZY, ELLIPSIS, and LaTeX', () => {
    const hyphenSource = 'We present a modular frame-\nwork with high-\nfidelity simulation models.';
    const exactNoPages = matchQuoteInFullText({
      quote: 'We present a modular framework with high-fidelity simulation models.',
      sourceText: hyphenSource,
    });
    expect(exactNoPages.quoteVerified).toBe(true);
    expect(exactNoPages.matchType).toBe('EXACT');
    expect(exactNoPages.matchStart).toBeTypeOf('number');
    expect(hyphenSource.slice(exactNoPages.matchStart!, exactNoPages.matchEnd!)).toContain('frame-\nwork');

    const fuzzyPage =
      '[Page 2] Neural surrogates accurately predicted 95 switching waveforms across six candidate converter topologies rapidly.';
    const fuzzyRes = matchQuoteInFullText({
      quote: 'Neural surrogates predicted 95 switching waveforms across six candidate converter topologies rapidly.',
      sourceText: fuzzyPage,
    });
    expect(fuzzyRes.matchType).toBe('FUZZY');
    expect(fuzzyRes.matchStart).toBeTypeOf('number');
    expect(fuzzyRes.matchEnd).toBeGreaterThan(fuzzyRes.matchStart!);

    const ellipsisPage =
      '[Page 1] The physics solver runs forward steps ... while the simplex search optimizer tunes duty ratios efficiently.';
    const ellipsisRes = matchQuoteInFullText({
      quote: 'The physics solver runs forward steps ... optimizer tunes duty ratios efficiently',
      sourceText: ellipsisPage,
    });
    expect(ellipsisRes.matchType).toBe('ELLIPSIS');
    expect(ellipsisRes.matchStart).toBeTypeOf('number');
    expect(ellipsisRes.matchEnd).toBeGreaterThan(ellipsisRes.matchStart!);

    // LaTeX normalized when source itself contains LaTeX (reuse === false)
    const latexSource = '[Page 1] Experimental measurement yielded $\\alpha \\times \\beta \\mathrm{score}$ parameter values across cohorts.';
    const latexRes = matchQuoteInFullText({
      quote: 'Experimental measurement yielded score parameter values across cohorts.',
      sourceText: latexSource,
    });
    expect(latexRes.quoteVerified).toBe(true);
    expect(latexRes.matchType).toBe('NORMALISED');
    expect(latexRes.matchStart).toBeNull();
    expect(latexRes.matchEnd).toBeNull();
  });

  it('verifies and slices exact offsets when \\u00AD, \\uFB01, and \\u0D75 appear before and inside compact and gap-tolerant spans', () => {
    const compactPrefix = 'Pre\u00ADamble con\uFB01guration e\u0D75ect: ';
    const compactSpan = 'mi cro\u00ADgrid rec ti\uFB01er coe\u0D75i cient te lemetry re mains';
    const compactPage = `${compactPrefix}${compactSpan} unchanged here.`;
    const compactRes = matchQuoteInFullText({
      quote: 'microgrid rectifier coefficient telemetry remains',
      sourceText: `[Page 1] ${compactPage}`,
      pages: [{ pageNumber: 1, text: compactPage }],
    });
    expect(compactRes.quoteVerified).toBe(true);
    expect(compactRes.matchType).toBe('NORMALISED');
    expect(compactRes.page).toBe(1);
    expect(compactPage.slice(compactRes.matchStart!, compactRes.matchEnd!)).toBe(compactSpan);

    const gapPrefix = '[Page 1] Pre\u00ADamble con\uFB01guration e\u0D75ect: ';
    const gapClause1 = 'the micro\u00ADgrid recti\uFB01er achieves low coe\u0D75icient ripple';
    const gapInterruption = '\nFigure 1: Experimental digital twin hardware-in-the-loop testbed schematic diagram\n';
    const gapClause2 = 'and maintains e\u0D75ective con\uFB01dence under\u00ADload perturbations';
    const gapSource = `${gapPrefix}${gapClause1}${gapInterruption}${gapClause2}.`;
    const gapRes = matchQuoteInFullText({
      quote:
        'the microgrid rectifier achieves low coefficient ripple, and maintains effective confidence underload perturbations',
      sourceText: gapSource,
    });
    expect(gapRes.quoteVerified).toBe(true);
    expect(gapRes.matchType).toBe('NORMALISED');
    expect(gapSource.slice(gapRes.matchStart!, gapRes.matchEnd!)).toBe(
      `${gapClause1}${gapInterruption}${gapClause2}`
    );
  });
});
