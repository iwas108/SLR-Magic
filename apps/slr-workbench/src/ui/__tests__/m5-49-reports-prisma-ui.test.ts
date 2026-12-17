import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { renderPrisma2020Svg } from '@/domain/reporting/prisma-svg';
import { ExclusionBreakdownPanel } from '@/ui/screens/reports/ExclusionBreakdownPanel';
import { PrismaFlowPanel } from '@/ui/screens/reports/PrismaFlowPanel';

function buildFixtureMetrics(withCompanion: boolean) {
  const dbIds = Array.from({ length: 41 }, (_, i) => `db-${i + 1}`);
  const omIds = ['MSZBEKKY', 'GNJBP4CP', ...Array.from({ length: 15 }, (_, i) => `om-${i + 3}`)];
  return computePrisma2020Flow({
    projectName: 'UI Fixture',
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
    studyGroupingMap: withCompanion ? new Map([['GNJBP4CP', 'MSZBEKKY']]) : undefined,
    codedRecordIds: new Set(dbIds),
  });
}

describe('M5.49 Reports UI panels (PrismaFlowPanel & ExclusionBreakdownPanel)', () => {
  it('renders separate other-methods studies, reports, and additional reports when a D23 companion exists', () => {
    const metrics = buildFixtureMetrics(true);
    const svg = renderPrisma2020Svg(metrics);
    const flowHtml = renderToStaticMarkup(React.createElement(PrismaFlowPanel, { metrics, svg }));
    const breakdownHtml = renderToStaticMarkup(React.createElement(ExclusionBreakdownPanel, { metrics }));

    expect(svg).not.toContain('PRISMA 2020 Flow Diagram');
    expect(svg).not.toContain('UI Fixture');
    expect(flowHtml).toContain('PRISMA 2020 Flow Diagram');
    expect(flowHtml).toContain('data-testid="prisma-panel-subtitle"');
    expect(flowHtml).toContain('UI Fixture');
    expect(flowHtml).toContain('PRISMA 2020 Reconciliation: Consistent');
    expect(flowHtml).toContain('Studies included: n = 16');
    expect(flowHtml).toContain('Reports of included studies: n = 17');

    expect(flowHtml).toContain('prisma-post-inclusion-note');
    expect(breakdownHtml).toContain('stage2-arm-other-methods');
    expect(breakdownHtml).toContain('Studies included (Other methods):');
    expect(breakdownHtml).toContain('n = 16');
    expect(breakdownHtml).toContain('n = 17');
    expect(breakdownHtml).toContain('• Additional report:');
    expect(breakdownHtml).toContain('n = 1');
  });

  it('omits Additional report lines when there are no companions', () => {
    const metrics = buildFixtureMetrics(false);
    const breakdownHtml = renderToStaticMarkup(React.createElement(ExclusionBreakdownPanel, { metrics }));
    expect(breakdownHtml).toContain('Studies included (Other methods):');
    expect(breakdownHtml).not.toContain('Additional report');
  });

  it('renders new reconciliation diffs in the discrepancy alert banner', () => {
    const base = buildFixtureMetrics(true);
    const mismatched = {
      ...base,
      reconciliation: {
        ...base.reconciliation,
        isConsistent: false,
        status: 'Discrepancy: included studies and reports counts do not reconcile',
        includedStudiesSumDiff: -1,
        databaseIncludedReportsDiff: 0,
        otherIncludedReportsDiff: -1,
      },
    };
    const svg = renderPrisma2020Svg(mismatched);
    const flowHtml = renderToStaticMarkup(React.createElement(PrismaFlowPanel, { metrics: mismatched, svg }));

    expect(flowHtml).toContain('role="alert"');
    expect(flowHtml).toContain('Discrepancy: included studies and reports counts do not reconcile');
    expect(flowHtml).toContain('Included studies sum diff: -1');
    expect(flowHtml).toContain('DB included reports diff: 0');
    expect(flowHtml).toContain('Other included reports diff: -1');
  });
});
