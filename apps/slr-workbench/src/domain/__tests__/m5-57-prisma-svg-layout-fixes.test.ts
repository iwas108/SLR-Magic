import { describe, expect, it } from 'vitest';
import { generatePrismaCountsJson } from '../reporting/additional-exports';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import { buildIncludedBoxLines } from '../reporting/prisma-study-grouping';
import { renderPrisma2020Svg } from '../reporting/prisma-svg';
import type { Prisma2020FlowMetrics } from '../reporting/types';

interface SvgBoxBounds {
  readonly title: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface SvgLineBounds {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly hasArrowEnd: boolean;
}

function parseBoxesFromSvg(svg: string): SvgBoxBounds[] {
  const boxes: SvgBoxBounds[] = [];
  const boxRe = /<a\b[^>]*data-box-title="([^"]+)"[^>]*>[\s\S]*?<rect\s+x="([\d.]+)"\s+y="([\d.]+)"\s+width="([\d.]+)"\s+height="([\d.]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = boxRe.exec(svg)) !== null) {
    boxes.push({
      title: match[1]!,
      x: Number(match[2]),
      y: Number(match[3]),
      width: Number(match[4]),
      height: Number(match[5]),
    });
  }
  return boxes;
}

function parseLinesFromSvg(svg: string): SvgLineBounds[] {
  const lines: SvgLineBounds[] = [];
  const lineRe = /<line\s+x1="([\d.]+)"\s+y1="([\d.]+)"\s+x2="([\d.]+)"\s+y2="([\d.]+)"([^>]*)\/>/g;
  let match: RegExpExecArray | null;
  while ((match = lineRe.exec(svg)) !== null) {
    lines.push({
      x1: Number(match[1]),
      y1: Number(match[2]),
      x2: Number(match[3]),
      y2: Number(match[4]),
      hasArrowEnd: (match[5] ?? '').includes('marker-end="url(#arrow)"'),
    });
  }
  return lines;
}

function makeM557Metrics(): Prisma2020FlowMetrics {
  const dbIds = Array.from({ length: 41 }, (_, i) => `db-${i + 1}`);
  const omIds = ['MSZBEKKY', 'GNJBP4CP', ...Array.from({ length: 15 }, (_, i) => `om-${i + 3}`)];

  return computePrisma2020Flow({
    projectName: 'M5.57 PRISMA Layout Review',
    searchDateSummary: 'searches 13–14 Oct 2026; Google Scholar 7 Nov 2026',
    databaseSearches: [{ sourceDb: 'Scopus', hitsReported: 41, rowsImported: 41 }],
    databaseRecordsIdentified: 41,
    databaseDuplicatesRemoved: 0,
    otherMethodsRecordsIdentified: 17,
    otherMethodsDuplicatesRemoved: 0,
    stage1Decisions: [
      ...dbIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const })),
      ...omIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const, isOtherMethods: true })),
    ],
    retrievalEvents: [
      ...dbIds.map((recordId) => ({ recordId, retrieved: true })),
      ...omIds.map((recordId) => ({ recordId, retrieved: true, isOtherMethods: true })),
    ],
    stage2Decisions: [
      ...dbIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const })),
      ...omIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const, isOtherMethods: true })),
    ],
    stage3Decisions: [],
    finalIncludedRecordIds: new Set([...dbIds, ...omIds]),
    studyGroupingMap: new Map([['GNJBP4CP', 'MSZBEKKY']]),
    codedRecordIds: new Set(dbIds),
  });
}

describe('M5.57 PRISMA SVG layout fixes', () => {
  it('omits Reconciliation text from exported SVG across Consistent, Incomplete, and Discrepancy states while preserving prisma_counts.json', () => {
    const consistent = makeM557Metrics();
    expect(consistent.reconciliation.isConsistent).toBe(true);
    expect(consistent.reconciliation.status).toBe('Consistent');

    const consistentSvg = renderPrisma2020Svg(consistent);
    expect(consistentSvg).not.toMatch(/reconciliation/i);
    expect(consistentSvg).not.toContain('All stage arithmetic reconciled');

    const incompleteSvg = renderPrisma2020Svg({
      ...consistent,
      totalAwaiting: 3,
      reconciliation: { ...consistent.reconciliation, isConsistent: false, status: 'Incomplete (3 awaiting)', totalAwaiting: 3 },
    });
    expect(incompleteSvg).not.toMatch(/reconciliation/i);

    const discrepancySvg = renderPrisma2020Svg({
      ...consistent,
      reconciliation: { ...consistent.reconciliation, isConsistent: false, status: 'Discrepancy detected in stage counts' },
    });
    expect(discrepancySvg).not.toMatch(/reconciliation/i);
    expect(discrepancySvg).not.toContain('Discrepancy detected in stage counts');

    const countsJson = JSON.parse(generatePrismaCountsJson(consistent));
    expect(countsJson.reconciliation.isConsistent).toBe(true);
    expect(countsJson.reconciliation.status).toBe('Consistent');
  });

  it('connects both per-arm included boxes into the Total studies included in review box and never connects eligibility directly to Total', () => {
    const metrics = makeM557Metrics();
    const svg = renderPrisma2020Svg(metrics);

    expect(svg).toContain('Studies included (databases)');
    expect(svg).toContain('Studies included: n = 41');
    expect(svg).toContain('Reports of included studies: n = 41');
    expect(svg).toContain('Studies included (other methods)');
    expect(svg).toContain('Studies included: n = 16');
    expect(svg).toContain('Reports of included studies: n = 17');
    expect(svg).toContain('• Additional report: n = 1');
    expect(svg).toContain('Total studies included in review');
    expect(svg).toContain('Studies included in review: n = 57');
    expect(svg).toContain('Reports of included studies: n = 58');
    expect(svg).toContain('• Additional report of included studies: n = 1');

    const boxes = parseBoxesFromSvg(svg);
    const lines = parseLinesFromSvg(svg);

    const eligBoxes = boxes.filter((b) => b.title === 'Reports assessed for eligibility');
    expect(eligBoxes).toHaveLength(2);
    const dbEligBox = eligBoxes.find((b) => b.x < 400)!;
    const omEligBox = eligBoxes.find((b) => b.x >= 700)!;

    const dbArmBox = boxes.find((b) => b.title === 'Studies included (databases)')!;
    const omArmBox = boxes.find((b) => b.title === 'Studies included (other methods)')!;
    const totalBox = boxes.find((b) => b.title === 'Total studies included in review')!;

    expect(dbArmBox).toBeDefined();
    expect(omArmBox).toBeDefined();
    expect(totalBox).toBeDefined();

    // Row 4 eligibility boxes point into their respective Row 5 arm boxes, never directly into Total
    const arrowsToDbArm = lines.filter(
      (l) => l.hasArrowEnd && l.x2 === dbArmBox.x + dbArmBox.width / 2 && l.y2 === dbArmBox.y
    );
    const arrowsToOmArm = lines.filter(
      (l) => l.hasArrowEnd && l.x2 === omArmBox.x + omArmBox.width / 2 && l.y2 === omArmBox.y
    );
    expect(arrowsToDbArm).toHaveLength(1);
    expect(arrowsToDbArm[0]!.y1).toBe(dbEligBox.y + dbEligBox.height);
    expect(arrowsToOmArm).toHaveLength(1);
    expect(arrowsToOmArm[0]!.y1).toBe(omEligBox.y + omEligBox.height);

    const totalMidY = totalBox.y + totalBox.height / 2;
    const arrowsIntoTotal = lines.filter(
      (l) =>
        l.hasArrowEnd &&
        l.x2 >= totalBox.x &&
        l.x2 <= totalBox.x + totalBox.width &&
        l.y2 >= totalBox.y &&
        l.y2 <= totalBox.y + totalBox.height
    );
    expect(arrowsIntoTotal).toHaveLength(2);

    // Left incoming arrow from Studies included (databases)
    const dbStem = lines.find(
      (l) => !l.hasArrowEnd && l.x1 === 180 && l.x2 === 180 && l.y1 === dbArmBox.y + dbArmBox.height
    );
    const dbHorizontalArrow = arrowsIntoTotal.find((l) => l.x1 === 180 && l.x2 === totalBox.x && l.y2 === totalMidY);
    expect(dbStem).toBeDefined();
    expect(dbHorizontalArrow).toBeDefined();

    // Right incoming arrow from Studies included (other methods)
    const omStem = lines.find(
      (l) => !l.hasArrowEnd && l.x1 === 860 && l.x2 === 860 && l.y1 === omArmBox.y + omArmBox.height
    );
    const omHorizontalArrow = arrowsIntoTotal.find(
      (l) => l.x1 === 860 && l.x2 === totalBox.x + totalBox.width && l.y2 === totalMidY
    );
    expect(omStem).toBeDefined();
    expect(omHorizontalArrow).toBeDefined();
  });

  it('formats singular and plural database-arm additional report lines in buildIncludedBoxLines', () => {
    const base = makeM557Metrics();
    const singular = buildIncludedBoxLines({
      ...base,
      databaseStudiesIncluded: 40,
      databaseReportsOfIncludedStudies: 41,
      databaseAdditionalReports: 1,
    });
    expect(singular.dbIncLines).toContain('• Additional report: n = 1');

    const plural = buildIncludedBoxLines({
      ...base,
      databaseStudiesIncluded: 39,
      databaseReportsOfIncludedStudies: 41,
      databaseAdditionalReports: 2,
    });
    expect(plural.dbIncLines).toContain('• Additional reports: n = 2');
  });

  it('omits in-figure title and subtitle from exported SVG and shifts headers/Row 1 up without an empty top band (M5.57a)', () => {
    const metrics = makeM557Metrics();
    const svg = renderPrisma2020Svg(metrics);

    expect(svg).not.toContain('PRISMA 2020 Flow Diagram');
    expect(svg).not.toContain('M5.57 PRISMA Layout Review');
    expect(svg).not.toContain('searches 13–14 Oct 2026; Google Scholar 7 Nov 2026');

    expect(svg).toContain('<rect x="40" y="16" width="620" height="28"');
    expect(svg).toContain('<rect x="700" y="16" width="320" height="28"');

    const boxes = parseBoxesFromSvg(svg);
    const dbIdentBox = boxes.find((b) => b.title === 'Records identified from databases')!;
    expect(dbIdentBox).toBeDefined();
    expect(dbIdentBox.y).toBe(66);
  });
});
