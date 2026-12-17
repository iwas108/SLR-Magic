import { computePrismaRowHeight } from './prisma-svg-layout';
import { buildIncludedBoxLines } from './prisma-study-grouping';
import {
  buildIdentificationRowLines,
  buildScreeningAndRetrievalLines,
  renderArrow,
  renderBox,
  renderLine,
} from './prisma-svg-boxes';
import type { Prisma2020FlowMetrics } from './types';

export function derivePrismaSubtitle(projectName?: string, searchDateSummary?: string): string {
  const baseRaw = projectName?.trim() || 'Systematic Literature Review';
  const baseName = baseRaw.replace(/\s*\((?:searches|search)[^)]*\)$/i, '').trim();
  if (searchDateSummary) {
    return `${baseName} (${searchDateSummary})`;
  }
  return baseRaw;
}

export function renderPrisma2020Svg(metrics: Prisma2020FlowMetrics): string {
  const m = metrics;
  const { dbLines, removalLines, otherIdentLines } = buildIdentificationRowLines(m);
  const {
    s1ScreenedLines, s1ExclLines, otherSoughtLines,
    soughtLines, notRetLines, assessedLines, s2ExclLines, otherAssessedLines,
  } = buildScreeningAndRetrievalLines(m);
  const { dbIncLines, otherIncLines, incLines } = buildIncludedBoxLines(m);

  const r1 = computePrismaRowHeight([
    { rawLines: dbLines, width: 280 },
    { rawLines: removalLines, width: 280 },
    { rawLines: otherIdentLines, width: 320 },
  ]);
  const r2 = computePrismaRowHeight([
    { rawLines: s1ScreenedLines, width: 280 },
    { rawLines: s1ExclLines, width: 280 },
    { rawLines: otherSoughtLines, width: 320 },
  ]);
  const r3 = computePrismaRowHeight([
    { rawLines: soughtLines, width: 280 },
    { rawLines: notRetLines, width: 280 },
  ]);
  const r4 = computePrismaRowHeight([
    { rawLines: assessedLines, width: 280 },
    { rawLines: s2ExclLines, width: 280 },
    { rawLines: otherAssessedLines, width: 320 },
  ]);
  const r5 = computePrismaRowHeight([
    { rawLines: dbIncLines, width: 280 },
    { rawLines: otherIncLines, width: 320 },
  ]);

  const totalBoxX = 340;
  const totalBoxWidth = 380;
  const r6 = computePrismaRowHeight([{ rawLines: incLines, width: totalBoxWidth }]);

  const rowGap = 36;
  const y1 = 66;
  const y2 = y1 + r1.maxRowHeight + rowGap;
  const y3 = y2 + r2.maxRowHeight + rowGap;
  const y4 = y3 + r3.maxRowHeight + rowGap;
  const y5 = y4 + r4.maxRowHeight + rowGap;
  const y6 = y5 + r5.maxRowHeight + rowGap;
  const totalHeight = y6 + r6.maxRowHeight + 20;

  const phaseIdentY = y1 + r1.maxRowHeight / 2;
  const phaseScreenY = (y2 + y4 + r4.maxRowHeight) / 2;
  const phaseIncY = (y5 + y6 + r6.maxRowHeight) / 2;
  const totalMidY = y6 + r6.maxRowHeight / 2;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1060 ${totalHeight}" width="100%" height="100%">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#1f2937" />
    </marker>
  </defs>

  <!-- Section Column Headers -->
  <rect x="40" y="16" width="620" height="28" fill="#f3f4f6" stroke="#9ca3af" stroke-width="1" rx="2" />
  <text x="350" y="35" text-anchor="middle" font-size="12" font-weight="600" fill="#1f2937" font-family="system-ui, -apple-system, sans-serif">Identification of studies via databases and registers</text>

  <rect x="700" y="16" width="320" height="28" fill="#f3f4f6" stroke="#9ca3af" stroke-width="1" rx="2" />
  <text x="860" y="35" text-anchor="middle" font-size="12" font-weight="600" fill="#1f2937" font-family="system-ui, -apple-system, sans-serif">Identification of studies via other methods</text>

  <!-- Phase Column Guides on Left -->
  <text x="24" y="${phaseIdentY}" transform="rotate(-90 24 ${phaseIdentY})" text-anchor="middle" font-size="13" font-weight="700" fill="#4b5563" letter-spacing="1">IDENTIFICATION</text>
  <text x="24" y="${phaseScreenY}" transform="rotate(-90 24 ${phaseScreenY})" text-anchor="middle" font-size="13" font-weight="700" fill="#4b5563" letter-spacing="1">SCREENING</text>
  <text x="24" y="${phaseIncY}" transform="rotate(-90 24 ${phaseIncY})" text-anchor="middle" font-size="13" font-weight="700" fill="#4b5563" letter-spacing="1">INCLUDED</text>

  <!-- 1. IDENTIFICATION -->
  ${renderBox({ boxId: 'db_identified', x: 40, y: y1, width: 280, height: r1.maxRowHeight, title: 'Records identified from databases', lines: r1.wrappedPerBox[0]!, rawLines: dbLines, href: '/?screen=journey&bucket=db_identified' })}
  ${renderBox({ boxId: 'db_removed_pre', x: 380, y: y1, width: 280, height: r1.maxRowHeight, title: 'Records removed before screening', lines: r1.wrappedPerBox[1]!, rawLines: removalLines, href: '/?screen=journey&bucket=db_removed_pre' })}
  ${renderArrow(320, y1 + r1.maxRowHeight / 2, 380, y1 + r1.maxRowHeight / 2)}
  ${renderBox({ boxId: 'other_identified', x: 700, y: y1, width: 320, height: r1.maxRowHeight, title: 'Records identified via other methods', lines: r1.wrappedPerBox[2]!, rawLines: otherIdentLines, href: '/?screen=journey&bucket=other_identified' })}

  <!-- 2. SCREENING (Stage 1) -->
  ${renderBox({ boxId: 'db_screened', x: 40, y: y2, width: 280, height: r2.maxRowHeight, title: 'Records screened (Stage 1)', lines: r2.wrappedPerBox[0]!, rawLines: s1ScreenedLines, href: '/?screen=journey&bucket=db_screened' })}
  ${renderArrow(180, y1 + r1.maxRowHeight, 180, y2)}
  ${renderBox({ boxId: 'db_excluded_s1', x: 380, y: y2, width: 280, height: r2.maxRowHeight, title: 'Records excluded (Stage 1)', lines: r2.wrappedPerBox[1]!, rawLines: s1ExclLines, href: '/?screen=journey&bucket=db_excluded_s1' })}
  ${renderArrow(320, y2 + r2.maxRowHeight / 2, 380, y2 + r2.maxRowHeight / 2)}
  ${renderBox({ boxId: 'other_sought', x: 700, y: y2, width: 320, height: r2.maxRowHeight, title: 'Reports sought for retrieval', lines: r2.wrappedPerBox[2]!, rawLines: otherSoughtLines, href: '/?screen=journey&bucket=other_sought' })}
  ${renderArrow(860, y1 + r1.maxRowHeight, 860, y2)}

  <!-- 3. RETRIEVAL -->
  ${renderBox({ boxId: 'db_sought', x: 40, y: y3, width: 280, height: r3.maxRowHeight, title: 'Reports sought for retrieval', lines: r3.wrappedPerBox[0]!, rawLines: soughtLines, href: '/?screen=journey&bucket=db_sought' })}
  ${renderArrow(180, y2 + r2.maxRowHeight, 180, y3)}
  ${renderBox({ boxId: 'db_not_retrieved', x: 380, y: y3, width: 280, height: r3.maxRowHeight, title: 'Reports not retrieved', lines: r3.wrappedPerBox[1]!, rawLines: notRetLines, href: '/?screen=journey&bucket=db_not_retrieved' })}
  ${renderArrow(320, y3 + r3.maxRowHeight / 2, 380, y3 + r3.maxRowHeight / 2)}

  <!-- 4. ELIGIBILITY (Stage 2) -->
  ${renderBox({ boxId: 'db_assessed', x: 40, y: y4, width: 280, height: r4.maxRowHeight, title: 'Reports assessed for eligibility', lines: r4.wrappedPerBox[0]!, rawLines: assessedLines, href: '/?screen=journey&bucket=db_assessed' })}
  ${renderArrow(180, y3 + r3.maxRowHeight, 180, y4)}
  ${renderBox({ boxId: 'db_excluded_s2', x: 380, y: y4, width: 280, height: r4.maxRowHeight, title: 'Reports excluded', lines: r4.wrappedPerBox[1]!, rawLines: s2ExclLines, href: '/?screen=journey&bucket=db_excluded_s2' })}
  ${renderArrow(320, y4 + r4.maxRowHeight / 2, 380, y4 + r4.maxRowHeight / 2)}
  ${renderBox({ boxId: 'other_assessed', x: 700, y: y4, width: 320, height: r4.maxRowHeight, title: 'Reports assessed for eligibility', lines: r4.wrappedPerBox[2]!, rawLines: otherAssessedLines, href: '/?screen=journey&bucket=other_assessed' })}
  ${renderArrow(860, y2 + r2.maxRowHeight, 860, y4)}

  <!-- 5. INCLUDED (per arm) -->
  ${renderBox({ boxId: 'db_included', x: 40, y: y5, width: 280, height: r5.maxRowHeight, title: 'Studies included (databases)', lines: r5.wrappedPerBox[0]!, rawLines: dbIncLines, fill: '#f0fdf4', href: '/?screen=journey&bucket=db_included' })}
  ${renderArrow(180, y4 + r4.maxRowHeight, 180, y5)}
  ${renderBox({ boxId: 'other_included', x: 700, y: y5, width: 320, height: r5.maxRowHeight, title: 'Studies included (other methods)', lines: r5.wrappedPerBox[1]!, rawLines: otherIncLines, fill: '#f0fdf4', href: '/?screen=journey&bucket=other_included' })}
  ${renderArrow(860, y4 + r4.maxRowHeight, 860, y5)}

  <!-- 6. TOTAL INCLUDED (combined from both arms) -->
  ${renderBox({ boxId: 'total_included', x: totalBoxX, y: y6, width: totalBoxWidth, height: r6.maxRowHeight, title: 'Total studies included in review', lines: r6.wrappedPerBox[0]!, rawLines: incLines, fill: '#f0fdf4', href: '/?screen=journey&bucket=total_included' })}
  ${renderLine(180, y5 + r5.maxRowHeight, 180, totalMidY + 0.75)}
  ${renderArrow(180, totalMidY, totalBoxX, totalMidY)}
  ${renderLine(860, y5 + r5.maxRowHeight, 860, totalMidY + 0.75)}
  ${renderArrow(860, totalMidY, totalBoxX + totalBoxWidth, totalMidY)}
</svg>`;
}
