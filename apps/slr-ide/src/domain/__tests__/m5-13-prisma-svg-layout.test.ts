import { describe, expect, it } from 'vitest';
import {
  computePrismaRowHeight,
  estimateTextWidth,
  wrapPrismaLine,
} from '../reporting/prisma-svg-layout';
import { renderPrisma2020Svg } from '../reporting/prisma-svg';
import type { Prisma2020FlowMetrics } from '../reporting/types';

describe('domain/reporting/prisma-svg-layout', () => {
  it('estimates text width reasonably for proportional font', () => {
    expect(estimateTextWidth('abc')).toBeGreaterThan(0);
    expect(estimateTextWidth('WWW')).toBeGreaterThan(estimateTextWidth('iii'));
  });

  it('preserves atomic (n = X) tokens and wraps long lines within maxWidthPx', () => {
    const shortLine = '• Simple label (n = 10)';
    expect(wrapPrismaLine(shortLine, 256)).toEqual([shortLine]);

    const longLine =
      '• EC-6 (No runtime metric on the edge hardware or embedded target platform) (n = 24)';
    const wrapped = wrapPrismaLine(longLine, 250);

    expect(wrapped.length).toBeGreaterThan(1);
    // Every wrapped line must stay within or close to width limit
    for (const l of wrapped) {
      expect(estimateTextWidth(l, 12)).toBeLessThanOrEqual(265);
    }
    // (n = 24) must stay intact as a single token on the last line
    expect(wrapped[wrapped.length - 1]).toContain('(n = 24)');

    // Atomic n = 0 token must never orphan "= 0" onto its own line
    const autoRemovedWrapped = wrapPrismaLine('• Marked ineligible by automation tools: n = 0', 226);
    expect(autoRemovedWrapped[autoRemovedWrapped.length - 1]).toContain('n = 0');
    expect(autoRemovedWrapped.every((l) => !/^\s*=\s*0$/.test(l))).toBe(true);

    // Non-bullet multiline wrap
    const nonBullet = wrapPrismaLine('This is a long plain text sentence without bullets that wraps nicely across multiple lines', 150);
    expect(nonBullet.length).toBeGreaterThan(1);

    // Empty line
    expect(wrapPrismaLine('', 200)).toEqual(['']);

    // Empty box line list
    expect(computePrismaRowHeight([])).toEqual({ maxRowHeight: 70, wrappedPerBox: [] });
  });

  it('aligns box heights in a row to the tallest box and computes wrapped lines', () => {
    const box1 = { rawLines: ['Short line 1', 'Short line 2'], width: 280 };
    const box2 = {
      rawLines: [
        '• EC-1 (Very long exclusion criterion text that wraps across multiple lines in the box) (n = 50)',
        '• EC-2 (Another long criterion description that needs wrapping) (n = 30)',
        '• EC-3 (Third long criterion line that extends content height) (n = 20)',
        '• EC-4 (Fourth criterion line with sufficient length to expand height) (n = 10)',
      ],
      width: 280,
    };
    const row = computePrismaRowHeight([box1, box2]);
    expect(row.wrappedPerBox.length).toBe(2);
    expect(row.wrappedPerBox[1]!.length).toBeGreaterThan(4);
    expect(row.maxRowHeight).toBeGreaterThan(100);
  });

  it('renders SVG with wrapped text and dynamic height accommodating all 8 EC lines', () => {
    const metrics: Prisma2020FlowMetrics = {
      projectName: 'Full SLR Test',
      databasesSearchedCount: 3,
      databaseHitsReported: 5000,
      databaseRecordsIdentified: 4000,
      databaseDuplicatesRemoved: 1453,
      databaseRecordsScreened: 2547,
      databaseAutomationRemoved: 0,
      databaseOtherRemoved: 0,
      stage1Screened: 2547,
      stage1Excluded: 2000,
      stage1ExclusionReasons: [
        { code: 'EC-1', label: 'EC-1 (Publication type, editorial, review, or non-English language)', count: 800 },
        { code: 'EC-2', label: 'EC-2 (Out-of-scope asset, agricultural commodity, or non-crop target domain)', count: 500 },
        { code: 'EC-3', label: 'EC-3 (No model-based digital twin or simulation pipeline)', count: 300 },
        { code: 'EC-4', label: 'EC-4 (Pure simulation without physical edge deployment or testbed)', count: 200 },
        { code: 'EC-5', label: 'EC-5 (No empirical latency or execution profile data reported)', count: 100 },
        { code: 'EC-6', label: 'EC-6 (No runtime metric on edge hardware or microcontroller architecture)', count: 50 },
        { code: 'EC-7', label: 'EC-7 (Dataset or benchmark only without reproducible pipeline)', count: 30 },
        { code: 'EC-8', label: 'EC-8 (Duplicate preprint or superseded conference paper)', count: 20 },
      ],
      awaitingStage1Screening: 0,
      fulltextReportsSought: 547,
      fulltextReportsNotRetrieved: 123,
      fulltextNotRetrievedReasons: [
        { reason: 'NO_ACCESS (Institutional subscription not available for this venue)', count: 70 },
        { reason: 'BROKEN_DOI (Publisher landing page 404 or broken persistent identifier)', count: 30 },
        { reason: 'RETRACTED (Formally retracted by editorial board post-publication)', count: 13 },
        { reason: 'UNLOCATABLE (Document not located in national library archives)', count: 10 },
      ],
      awaitingRetrieval: 0,
      fulltextReportsAssessed: 424,
      fulltextReportsExcluded: 300,
      stage2ExclusionReasons: [
        { code: 'EC-6', label: 'EC-6 (No runtime metric on edge hardware or microcontroller architecture)', count: 250 },
        { code: 'EC-7', label: 'EC-7 (Dataset or benchmark only without reproducible pipeline)', count: 50 },
      ],
      awaitingStage2Assessment: 0,
      stage3QualityAppraisalExcluded: 0,
      totalStudiesIncluded: 124,
      totalReportsOfIncludedStudies: 124,
      studiesCodedInStage4: 80,
      qaBandCounts: { high: 80, moderate: 40, low: 4, unassessed: 0 },
      rmnLatencyCounts: { R: 60, M: 20, N: 0 },
      otherMethodsRecordsIdentified: 10,
      otherMethodsDuplicatesRemoved: 2,
      otherMethodsReportsSought: 8,
      otherMethodsReportsNotRetrieved: 0,
      otherMethodsReportsAssessed: 8,
      otherMethodsReportsExcluded: 0,
      otherMethodsStudiesIncluded: 8,
      otherStage1Excluded: 0,
      otherStage1ExclusionReasons: [],
      totalAwaiting: 0,
      reconciliation: {
        isConsistent: true,
        status: 'Consistent',
        databaseScreeningDiff: 0,
        retrievalDiff: 0,
        eligibilityDiff: 0,
        totalAwaiting: 0,
      },
    };

    const svg = renderPrisma2020Svg(metrics);
    expect(svg).toContain('Identification of studies via databases and registers');
    expect(svg).not.toContain('PRISMA 2020 Flow Diagram');
    expect(svg).not.toContain('Full SLR Test');
    expect(svg).toContain('viewBox="0 0 1060');
    // Bounding height should expand beyond 900 due to all 8 ECs
    const viewBoxMatch = svg.match(/viewBox="0 0 1060 (\d+)"/);
    expect(viewBoxMatch).not.toBeNull();
    const height = parseInt(viewBoxMatch![1]!, 10);
    expect(height).toBeGreaterThan(900);
    // All 8 EC codes and counts should be present in svg
    expect(svg).toContain('EC-1');
    expect(svg).toContain('EC-8');
    expect(svg).toContain('(n = 800)');
    expect(svg).toContain('(n = 20)');
  });

  it('covers databaseAutomationBreakdown and otherStage1Excluded branches in renderPrisma2020Svg', () => {
    const metrics: Prisma2020FlowMetrics = {
      projectName: 'Breakdown Test',
      databasesSearchedCount: 1,
      databaseHitsReported: 100,
      databaseRecordsIdentified: 100,
      databaseDuplicatesRemoved: 10,
      databaseRecordsScreened: 90,
      databaseAutomationRemoved: 5,
      databaseAutomationBreakdown: [
        { name: 'Tool A', count: 3, armBreakdown: 'S1: 2, S2: 1' },
        { name: 'Tool B', count: 2 },
      ],
      databaseOtherRemoved: 1,
      stage1Screened: 90,
      stage1Excluded: 40,
      stage1ExclusionReasons: [{ code: 'EC-1', label: 'EC-1', count: 40 }],
      awaitingStage1Screening: 10,
      fulltextReportsSought: 50,
      fulltextReportsNotRetrieved: 5,
      fulltextNotRetrievedReasons: [{ reason: 'NO_ACCESS', count: 5 }],
      awaitingRetrieval: 5,
      fulltextReportsAssessed: 45,
      fulltextReportsExcluded: 20,
      stage2ExclusionReasons: [{ code: 'EC-6', label: 'EC-6', count: 20 }],
      awaitingStage2Assessment: 0,
      stage3QualityAppraisalExcluded: 0,
      totalStudiesIncluded: 25,
      totalReportsOfIncludedStudies: 25,
      studiesCodedInStage4: 20,
      qaBandCounts: { high: 15, moderate: 10, low: 0, unassessed: 0 },
      rmnLatencyCounts: { R: 20, M: 5, N: 0 },
      otherMethodsRecordsIdentified: 15,
      otherMethodsDuplicatesRemoved: 3,
      otherMethodsReportsSought: 12,
      otherMethodsReportsNotRetrieved: 0,
      otherMethodsReportsAssessed: 8,
      otherMethodsReportsExcluded: 4,
      otherMethodsStudiesIncluded: 8,
      otherStage1Excluded: 4,
      otherStage1ExclusionReasons: [{ code: 'EC-1', label: 'Other EC-1', count: 4 }],
      totalAwaiting: 0,
      reconciliation: {
        isConsistent: true,
        status: 'Consistent',
        databaseScreeningDiff: 0,
        retrievalDiff: 0,
        eligibilityDiff: 0,
        totalAwaiting: 0,
      },
    };

    const svg = renderPrisma2020Svg(metrics);
    expect(svg).toContain('Tool A: 3 = S1: 2, S2: 1');
    expect(svg).toContain('Tool B: 2');
    expect(svg).toContain('Stage 1 excluded: n = 4');
    expect(svg).toContain('Other EC-1 (n = 4)');
  });
});
