import { describe, expect, it } from 'vitest';
import {
  resolveHighlightRangeOnPage,
  findViewportRectsForRange,
  createPdfViewportConverter,
} from '@/domain/fulltext/pdf-viewport-rects';
import {
  joinPdfTextItems,
  type PdfTextItem,
} from '@/domain/fulltext/pdf-geometry-join';
import {
  getCriterionHighlightStyle,
  DEFAULT_HIGHLIGHT_STYLE,
  CRITERION_HIGHLIGHT_STYLES,
} from '@/ui/theme/quote-colors';
import {
  extractPdfTextItems,
  findSearchMatches,
} from '@/ui/components/pdf-viewer-geometry';
import type { TextContent } from 'pdfjs-dist/types/src/display/api';

describe('M5.16 Part B — PDF Viewer & Quote Matcher Integration', () => {
  const sampleItems: PdfTextItem[] = [
    {
      str: 'Digital',
      width: 40,
      height: 10,
      transform: [10, 0, 0, 10, 50, 700],
    },
    {
      str: 'twin',
      width: 30,
      height: 10,
      transform: [10, 0, 0, 10, 95, 700],
    },
    {
      str: 'architectures',
      width: 80,
      height: 10,
      transform: [10, 0, 0, 10, 130, 700],
    },
    {
      str: 'enable',
      width: 40,
      height: 10,
      transform: [10, 0, 0, 10, 215, 700],
    },
    {
      str: 'real-time',
      width: 55,
      height: 10,
      transform: [10, 0, 0, 10, 260, 700],
    },
    {
      str: 'optimization.',
      width: 75,
      height: 10,
      transform: [10, 0, 0, 10, 320, 700],
      hasEOL: true,
    },
  ];

  const pageConverter = createPdfViewportConverter({
    width: 612,
    height: 792,
    scale: 1.0,
    rotation: 0,
  });
  const viewportConverter = pageConverter.convertToViewportPoint;

  it('resolves exact quote range and projects viewport rectangles without DB changes', () => {
    const joined = joinPdfTextItems(sampleItems);
    expect(joined.text.trim()).toBe(
      'Digital twin architectures enable real-time optimization.'
    );

    const range = resolveHighlightRangeOnPage(joined.text, {
      quote: 'twin architectures',
    });
    expect(range).not.toBeNull();
    expect(range?.matchStart).toBe(8);
    expect(range?.matchEnd).toBe(26);

    const rects = findViewportRectsForRange(
      joined.itemOffsets,
      range!.matchStart,
      range!.matchEnd,
      viewportConverter
    );

    expect(rects.length).toBeGreaterThan(0);
    for (const rect of rects) {
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.height).toBeGreaterThan(0);
      expect(rect.x).toBeGreaterThan(0);
      expect(rect.y).toBeGreaterThan(0);
    }
  });

  it('negative fallback: unmappable quote returns null range and zero viewport rects', () => {
    const joined = joinPdfTextItems(sampleItems);
    const unmappable = resolveHighlightRangeOnPage(joined.text, {
      quote: 'completely nonexistent text in document that cannot be mapped',
    });
    expect(unmappable).toBeNull();

    // With null range, 0 rects must be produced (never a misplaced box)
    const rects = unmappable
      ? findViewportRectsForRange(
          joined.itemOffsets,
          unmappable.matchStart,
          unmappable.matchEnd,
          viewportConverter
        )
      : [];
    expect(rects).toHaveLength(0);
  });

  it('extractPdfTextItems parses pdfjs TextContent correctly', () => {
    const mockContent: TextContent = {
      items: [
        {
          str: 'First',
          dir: 'ltr',
          width: 30,
          height: 12,
          transform: [1, 0, 0, 1, 10, 20],
          fontName: 'F1',
          hasEOL: false,
        },
        {
          str: 'Second',
          dir: 'ltr',
          width: 40,
          height: 12,
          transform: [1, 0, 0, 1, 45, 20],
          fontName: 'F1',
          hasEOL: true,
        },
      ],
      styles: {},
      lang: 'en',
    };

    const parsed = extractPdfTextItems(mockContent);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.str).toBe('First');
    expect(parsed[1]?.str).toBe('Second');
    expect(parsed[1]?.hasEOL).toBe(true);
  });

  it('findSearchMatches locates case-insensitive occurrences across page text', () => {
    const joined = joinPdfTextItems(sampleItems);
    const matches = findSearchMatches(
      'TWIN',
      joined.text,
      joined.itemOffsets,
      viewportConverter
    );

    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(matches[0]?.x).toBeGreaterThan(0);

    const empty = findSearchMatches(
      '   ',
      joined.text,
      joined.itemOffsets,
      viewportConverter
    );
    expect(empty).toHaveLength(0);
  });

  it('maps criterion colors for EC-1..EC-9, QA, CODING, and DEFAULT', () => {
    expect(getCriterionHighlightStyle('EC-1').code).toBe('EC-1');
    expect(getCriterionHighlightStyle('EC1').code).toBe('EC-1');
    expect(getCriterionHighlightStyle('EC-2').code).toBe('EC-2');
    expect(getCriterionHighlightStyle('EC-3').code).toBe('EC-3');
    expect(getCriterionHighlightStyle('EC-4').code).toBe('EC-4');
    expect(getCriterionHighlightStyle('EC-5').code).toBe('EC-5');
    expect(getCriterionHighlightStyle('EC-6').code).toBe('EC-6');
    expect(getCriterionHighlightStyle('EC-7').code).toBe('EC-7');
    expect(getCriterionHighlightStyle('EC-8').code).toBe('EC-8');
    expect(getCriterionHighlightStyle('EC-9').code).toBe('EC-9');
    expect(getCriterionHighlightStyle('QA-1').code).toBe('QA');
    expect(getCriterionHighlightStyle('CODING').code).toBe('CODING');
    expect(getCriterionHighlightStyle('EV-01').code).toBe('CODING');
    expect(getCriterionHighlightStyle(null).code).toBe('DEFAULT');
    expect(getCriterionHighlightStyle('').code).toBe('DEFAULT');
  });

  it('assigns distinct colors for Stage 2 criteria EC-5, EC-6, and EC-7 with protocol labels', () => {
    const s5 = getCriterionHighlightStyle('EC-5', 'EC-5 · Low Latency Execution');
    const s6 = getCriterionHighlightStyle('EC-6', 'EC-6 · Physical Hardware In-The-Loop');
    const s7 = getCriterionHighlightStyle('EC-7', 'EC-7 · Dedicated Testbed Experimentation');

    expect(s5.code).toBe('EC-5');
    expect(s6.code).toBe('EC-6');
    expect(s7.code).toBe('EC-7');

    expect(s5.label).toBe('EC-5 · Low Latency Execution');
    expect(s6.label).toBe('EC-6 · Physical Hardware In-The-Loop');
    expect(s7.label).toBe('EC-7 · Dedicated Testbed Experimentation');

    const colors = new Set([s5.borderLight, s6.borderLight, s7.borderLight]);
    expect(colors.size).toBe(3);

    const bgColors = new Set([s5.bgLight, s6.bgLight, s7.bgLight]);
    expect(bgColors.size).toBe(3);
  });

  it('supports all 9 criteria EC-1 through EC-9 with distinct palette colors', () => {
    const styles = Array.from({ length: 9 }, (_, i) => getCriterionHighlightStyle(`EC-${i + 1}`));
    const distinctBorders = new Set(styles.map((s) => s.borderLight));
    expect(distinctBorders.size).toBe(9);
  });

  it('theme tokens define accessible light and dark contrast colors', () => {
    for (const [code, style] of Object.entries(CRITERION_HIGHLIGHT_STYLES)) {
      expect(style.code).toBe(code);
      expect(style.bgLight).toContain('rgba');
      expect(style.bgDark).toContain('rgba');
      expect(style.borderLight.startsWith('#')).toBe(true);
      expect(style.borderDark.startsWith('#')).toBe(true);
      expect(style.textLight.startsWith('#')).toBe(true);
      expect(style.textDark.startsWith('#')).toBe(true);
    }
    expect(DEFAULT_HIGHLIGHT_STYLE.code).toBe('DEFAULT');
  });

  it('falls back to default style for criterion codes beyond the palette size like EC-10 or EC-12', () => {
    const s10 = getCriterionHighlightStyle('EC-10');
    expect(s10.code).toBe('EC-10');
    expect(s10.borderLight).toBe(DEFAULT_HIGHLIGHT_STYLE.borderLight);
    expect(s10.bgLight).toBe(DEFAULT_HIGHLIGHT_STYLE.bgLight);

    const s12 = getCriterionHighlightStyle('EC-12', 'EC-12 · Extended Criterion');
    expect(s12.code).toBe('EC-12');
    expect(s12.label).toBe('EC-12 · Extended Criterion');
    expect(s12.borderLight).toBe(DEFAULT_HIGHLIGHT_STYLE.borderLight);

    // Ensure EC-10 did NOT incorrectly match EC-1
    const s1 = getCriterionHighlightStyle('EC-1');
    expect(s10.borderLight).not.toBe(s1.borderLight);
  });
});
