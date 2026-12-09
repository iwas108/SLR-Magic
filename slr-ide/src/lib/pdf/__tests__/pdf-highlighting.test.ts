import { describe, expect, it } from 'vitest';
import { matchQuoteInFullText } from '../quote-verifier';
import { joinPdfTextItems } from '../pdf-geometry-join';
import {
  createPdfViewportConverter,
  findViewportRectsForRange,
  resolveHighlightRangesOnPage,
} from '../pdf-viewport-rects';
import {
  buildHighlightSpansFromRecord,
  buildStageDominantPaperHighlights,
  extractPageHintFromText,
} from '../paper-highlight-adapter';
import { getCriterionHighlightStyle } from '../quote-colors';

describe('quote-verifier', () => {
  it('matches exact and line-wrap hyphenated quotes', () => {
    const source =
      '[Page 1] Digital twins enable predictive maintenance in edge-\\nconstrained industrial environments. [Page 2] Latency stays under 10 ms.';
    const exact = matchQuoteInFullText({
      quote: 'Latency stays under 10 ms.',
      sourceText: source,
    });
    expect(exact.quoteVerified).toBe(true);
    expect(exact.matchType).toBe('EXACT');
    expect(exact.page).toBe(2);

    const wrapped = matchQuoteInFullText({
      quote: 'predictive maintenance in edge-constrained industrial environments',
      sourceText: '[Page 1] Digital twins enable predictive maintenance in edge-\nconstrained industrial environments.',
    });
    expect(wrapped.quoteVerified).toBe(true);
    expect(wrapped.page).toBe(1);
  });

  it('matches LaTeX-formatted quotes and ellipsis-split quotes', () => {
    const latexRes = matchQuoteInFullText({
      quote: 'The throughput reaches 120 ops/s on Cortex-M4 nodes.',
      sourceText: '[Page 3] The throughput reaches $120\\text{ ops/s}$ on Cortex-M4 nodes.',
    });
    expect(latexRes.quoteVerified).toBe(true);
    expect(latexRes.page).toBe(3);

    const ellipsisRes = matchQuoteInFullText({
      quote: 'Edge inference runs locally ... reducing backhaul bandwidth by 40 percent.',
      sourceText:
        '[Page 2] Edge inference runs locally on the gateway without cloud roundtrips, reducing backhaul bandwidth by 40 percent.',
    });
    expect(ellipsisRes.quoteVerified).toBe(true);
    expect(ellipsisRes.matchType).toBe('ELLIPSIS');
    expect(ellipsisRes.page).toBe(2);
  });

  it('returns UNVERIFIED when quote is absent', () => {
    const res = matchQuoteInFullText({
      quote: 'Quantum annealing achieves zero packet loss on satellite links.',
      sourceText: '[Page 1] This paper evaluates MQTT over LoRaWAN.',
    });
    expect(res.quoteVerified).toBe(false);
    expect(res.matchType).toBe('UNVERIFIED');
  });
});

describe('pdf-geometry-join & pdf-viewport-rects', () => {
  it('joins text items, excludes middle text for ellipsis ranges, and projects rotated viewport rects', () => {
    const items = [
      { str: 'Digital twins', width: 60, height: 10, transform: [10, 0, 0, 10, 50, 700] },
      { str: 'enable local', width: 55, height: 10, transform: [10, 0, 0, 10, 120, 700] },
      { str: 'anomaly detection', width: 80, height: 10, transform: [10, 0, 0, 10, 185, 700] },
    ];
    const joined = joinPdfTextItems(items);
    expect(joined.text).toBe('Digital twins enable local anomaly detection');

    const ranges = resolveHighlightRangesOnPage(joined.text, {
      quote: 'Digital twins ... anomaly detection',
    });
    expect(ranges.length).toBe(2);
    expect(joined.text.slice(ranges[0]!.matchStart, ranges[0]!.matchEnd)).toBe('Digital twins');
    expect(joined.text.slice(ranges[1]!.matchStart, ranges[1]!.matchEnd)).toBe('anomaly detection');

    const conv0 = createPdfViewportConverter({ width: 600, height: 800, scale: 1.5, rotation: 0 });
    const rects = findViewportRectsForRange(
      joined.itemOffsets,
      ranges[0]!.matchStart,
      ranges[0]!.matchEnd,
      conv0.convertToViewportPoint
    );
    expect(rects.length).toBe(1);
    expect(rects[0]!.x).toBeCloseTo(75);
    expect(rects[0]!.width).toBeCloseTo(90);

    const conv90 = createPdfViewportConverter({ width: 600, height: 800, scale: 1, rotation: 90 });
    expect(conv90.width).toBe(800);
    expect(conv90.height).toBe(600);
    expect(conv90.convertToViewportPoint(10, 20)).toEqual([20, 10]);
  });
});

describe('paper-highlight-adapter & quote-colors', () => {
  it('extracts QA exact_quote and RQ evidence from SLR-Magic archive JSON formats and enforces stage dominance', () => {
    expect(extractPageHintFromText('Reported on [Page 4]')).toBe(4);
    expect(extractPageHintFromText('See Table 2 (p. 7-8)')).toBe(7);
    expect(extractPageHintFromText('No page listed')).toBe(1);

    const spans = buildHighlightSpansFromRecord({
      rationale: 'Excluded because "only cloud simulation without physical hardware deployment" was evaluated.',
      exclusionCode: 'EC-4',
      qualityAssessment: JSON.stringify({
        qa1_aims: { score: 1, exact_quote: 'We propose a predictive digital twin for CNC spindles.' },
        qa2_hardware: { score: 0, exact_quote: 'N/A' },
      }),
      extractedData: JSON.stringify({
        rq3a_edge_hardware: { value: 'Jetson Orin', evidence: 'Deployed on NVIDIA Jetson Orin Nano [Page 5].' },
        rq5_network_protocols: { value: 'Not reported', evidence: 'Not reported' },
      }),
    });

    expect(spans.map((s) => s.criterionCode)).toEqual(['EC-4', 'QA1', 'RQ3A']);
    expect(spans[2]!.pageNumber).toBe(5);

    const dominant = buildStageDominantPaperHighlights({
      ai_stage: 4,
      manual_stage: 4,
      ai_extracted_data: JSON.stringify({
        rq1a: { value: 'AI', evidence: 'AI evidence quote long enough to keep.' },
      }),
      manual_extracted_data: JSON.stringify({
        rq1a: { value: 'Manual', evidence: 'Manual adjudicated evidence quote long enough to keep.' },
      }),
    });
    expect(dominant).toHaveLength(1);
    expect(dominant[0]!.source).toBe('manual');
    expect(dominant[0]!.quote).toContain('Manual adjudicated');

    const wrappedSpans = buildHighlightSpansFromRecord({
      qualityAssessment: JSON.stringify({
        qa_scores: { qa1_aims: { score: 1, value: 1 } },
        logic_trace: { appraisal_reasoning: { qa1_aims: { exact_quote: 'We explicitly formulate three research hypotheses in Section 1.' } } },
      }),
      extractedData: JSON.stringify({
        extracted_data: { rq2a_architecture: 'Edge Digital Twin' },
        extraction_mapping: { rq2a_architecture: { quote: 'An edge digital twin processes telemetry locally on the controller.' } },
      }),
    });
    expect(wrappedSpans.map((s) => s.criterionCode)).toEqual(['QA1', 'RQ2A']);
    expect(wrappedSpans[1]!.quote).toContain('edge digital twin');
  });

  it('maps EC, QA, RQ, and default criterion highlight styles', () => {
    expect(getCriterionHighlightStyle('EC-1').label).toBe('EC-1');
    expect(getCriterionHighlightStyle('QA3').code).toBe('QA');
    expect(getCriterionHighlightStyle('RQ3A').code).toBe('CODING');
    expect(getCriterionHighlightStyle(null).code).toBe('DEFAULT');
  });
});
