import { describe, expect, it } from 'vitest';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import { buildJourneyFlowGraph } from '../journey/flow-builder';

describe('M5.53 Record Journey PRISMA flow builder', () => {
  it('builds Sankey flow graph reconciling 1:1 with PRISMA 2020 metrics across all arms', () => {
    const metrics = {
      databasesSearchedCount: 3,
      databaseHitsReported: 1200,
      databaseRecordsIdentified: 1000,
      databaseDuplicatesRemoved: 200,
      databaseAutomationRemoved: 50,
      databaseOtherRemoved: 10,
      stage1Screened: 800,
      stage1Excluded: 700,
      stage1ExclusionReasons: [],
      awaitingStage1Screening: 0,
      fulltextReportsSought: 100,
      fulltextReportsNotRetrieved: 20,
      fulltextNotRetrievedReasons: [],
      awaitingRetrieval: 0,
      fulltextReportsAssessed: 80,
      fulltextReportsExcluded: 60,
      stage2ExclusionReasons: [],
      awaitingStage2Assessment: 0,
      databaseStudiesIncluded: 20,
      databaseReportsOfIncludedStudies: 21,
      otherMethodsRecordsIdentified: 50,
      otherMethodsDuplicatesRemoved: 10,
      otherMethodsAutomationRemoved: 5,
      otherMethodsOtherRemoved: 2,
      otherMethodsReportsSought: 30,
      otherMethodsReportsNotRetrieved: 0,
      otherMethodsReportsAssessed: 30,
      otherMethodsReportsExcluded: 25,
      otherMethodsStudiesIncluded: 5,
      otherMethodsReportsOfIncludedStudies: 5,
      totalStudiesIncluded: 25,
      totalReportsOfIncludedStudies: 26,
      studiesCodedInStage4: 23,
      qaBandCounts: { high: 15, moderate: 8, low: 2, unassessed: 0 },
      reconciliation: { status: 'Consistent' },
    } as unknown as Prisma2020FlowMetrics;

    const allFlow = buildJourneyFlowGraph({
      arm: 'ALL',
      metrics,
      postImportMergedCount: 12,
      withheldStage4Count: 1,
      pendingStage4Count: 1,
    });
    expect(allFlow.totalIngested).toBe(1050);
    expect(allFlow.nodes.find((n) => n.id === 'db_screened')?.count).toBe(metrics.stage1Screened);
    expect(allFlow.nodes.find((n) => n.id === 'total_included')?.count).toBe(metrics.totalStudiesIncluded);
    expect(allFlow.nodes.some((n) => n.id === 's4_withheld')).toBe(true);
    expect(allFlow.nodes.some((n) => n.id === 's4_pending')).toBe(true);
    expect(allFlow.links.find((l) => l.id === 'lk-db-pre')?.count).toBe(260);
    expect(allFlow.links.some((l) => l.to === 's4_withheld' && l.from === 's3_appraised')).toBe(true);
    expect(allFlow.links.some((l) => l.to === 's4_pending' && l.from === 's3_appraised')).toBe(true);

    const dbFlow = buildJourneyFlowGraph({
      arm: 'DATABASES',
      metrics,
      postImportMergedCount: 0,
      withheldStage4Count: 0,
      pendingStage4Count: 0,
    });
    expect(dbFlow.nodes.some((n) => n.id === 'other_identified')).toBe(false);
    expect(dbFlow.nodes.find((n) => n.id === 'total_included')?.count).toBe(20);

    const otherFlow = buildJourneyFlowGraph({
      arm: 'OTHER_METHODS',
      metrics,
      postImportMergedCount: 0,
      withheldStage4Count: 0,
      pendingStage4Count: 1,
      s3AppraisedCount: 4,
      codedStage4Count: 4,
    });
    expect(otherFlow.nodes.some((n) => n.id === 'db_identified')).toBe(false);
    expect(otherFlow.nodes.find((n) => n.id === 'total_included')?.count).toBe(5);
    expect(otherFlow.nodes.find((n) => n.id === 's3_appraised')?.count).toBe(4);
    expect(otherFlow.nodes.find((n) => n.id === 's4_coded')?.count).toBe(4);
  });

  it('covers optional PRISMA metric fallbacks', () => {
    const bareMetrics = {
      databaseRecordsIdentified: 10,
      databaseDuplicatesRemoved: 2,
      stage1Screened: 8,
      stage1Excluded: 5,
      fulltextReportsSought: 3,
      fulltextReportsNotRetrieved: 1,
      fulltextReportsAssessed: 2,
      fulltextReportsExcluded: 1,
      otherMethodsRecordsIdentified: 2,
      otherMethodsDuplicatesRemoved: 0,
      otherMethodsReportsSought: 2,
      otherMethodsReportsAssessed: 2,
      otherMethodsStudiesIncluded: 1,
      totalStudiesIncluded: 2,
      studiesCodedInStage4: 1,
      qaBandCounts: { high: 1, moderate: 0, low: 0, unassessed: 1 },
      reconciliation: { status: 'Consistent' },
    } as unknown as Prisma2020FlowMetrics;

    const bareFlow = buildJourneyFlowGraph({
      arm: 'ALL',
      metrics: bareMetrics,
      postImportMergedCount: 0,
      withheldStage4Count: 0,
      pendingStage4Count: 0,
    });
    expect(bareFlow.preImportAutomationRemoved).toBe(0);
    expect(bareFlow.nodes.find((n) => n.id === 'db_included')?.count).toBe(1);

    const zeroS3Flow = buildJourneyFlowGraph({
      arm: 'ALL',
      metrics: { ...bareMetrics, qaBandCounts: { high: 0, moderate: 0, low: 0, unassessed: 2 } },
      postImportMergedCount: 0,
      withheldStage4Count: 0,
      pendingStage4Count: 1,
    });
    expect(zeroS3Flow.links.some((l) => l.from === 'total_included' && l.to === 's4_pending')).toBe(true);
  });
});
