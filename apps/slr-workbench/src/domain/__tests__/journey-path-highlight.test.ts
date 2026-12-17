import { describe, expect, it } from 'vitest';
import type { Prisma2020FlowMetrics } from '../reporting/types';
import { buildJourneyFlowGraph } from '../journey/flow-builder';
import { deriveHighlightedJourneyGraph, getSankeyNodeBreakdown } from '../journey/path-highlight';
import type { JourneyRecordRowDto } from '../journey/types';

function makeMetrics(overrides: Partial<Prisma2020FlowMetrics> = {}): Prisma2020FlowMetrics {
  return {
    databasesSearchedCount: 2,
    databaseHitsReported: 100,
    databaseRecordsIdentified: 100,
    databaseDuplicatesRemoved: 10,
    databaseAutomationRemoved: 5,
    databaseOtherRemoved: 2,
    databaseBreakdown: [{ name: 'Scopus', count: 60 }, { name: 'IEEE Xplore', count: 40 }],
    databaseRecordsScreened: 83,
    otherMethodsRecordsIdentified: 10,
    otherMethodsDuplicatesRemoved: 0,
    otherMethodsBreakdown: [{ name: 'Citation chasing', count: 10 }],
    otherMethodsReportsSought: 10,
    otherMethodsReportsNotRetrieved: 0,
    otherMethodsReportsAssessed: 10,
    otherMethodsReportsExcluded: 2,
    otherMethodsStudiesIncluded: 8,
    otherStage1Excluded: 0,
    otherStage1ExclusionReasons: [],
    stage1Screened: 83,
    stage1Excluded: 30,
    stage1ExclusionReasons: [{ code: 'EC-1', label: 'Publication type', count: 30 }],
    fulltextReportsSought: 53,
    fulltextReportsNotRetrieved: 3,
    fulltextNotRetrievedReasons: [{ reason: 'PAYWALLED', count: 3 }],
    fulltextReportsAssessed: 50,
    fulltextReportsExcluded: 20,
    stage2ExclusionReasons: [{ code: 'EC-5', label: 'No physical asset', count: 20 }],
    stage3QualityAppraisalExcluded: 0,
    totalStudiesIncluded: 38,
    totalReportsOfIncludedStudies: 38,
    studiesCodedInStage4: 35,
    awaitingStage1Screening: 0,
    awaitingRetrieval: 0,
    awaitingStage2Assessment: 0,
    totalAwaiting: 0,
    qaBandCounts: { high: 20, moderate: 12, low: 6 },
    reconciliation: { status: 'Consistent', checks: [] },
    ...overrides,
  } as unknown as Prisma2020FlowMetrics;
}

function makeRow(overrides: Partial<JourneyRecordRowDto> = {}): JourneyRecordRowDto {
  return {
    recordId: 'r1',
    shortId: 'R1',
    title: 'Edge Twin Study',
    authors: 'Alpha, A.',
    year: 2026,
    doi: null,
    arm: 'DATABASES',
    sourceDb: 'Scopus',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    isBenchmark: false,
    terminalBucket: 's4_coded',
    terminalLabel: 'Stage 4 coded',
    primaryReason: null,
    decisionActor: 'AI_ONLY',
    qaBand: 'HIGH',
    codingStatus: 'CODED',
    rCount: 3,
    buckets: ['db_identified', 'db_screened', 'db_sought', 'db_assessed', 'db_included', 'total_included', 's3_appraised', 's4_coded'],
    steps: [],
    ...overrides,
  };
}

describe('journey/path-highlight', () => {
  it('highlights traversed nodes and links for a record and handles null/missing nodes', () => {
    const flow = buildJourneyFlowGraph({
      arm: 'ALL',
      metrics: makeMetrics(),
      postImportMergedCount: 0,
      withheldStage4Count: 1,
      pendingStage4Count: 2,
    });

    expect(deriveHighlightedJourneyGraph(null, flow)).toEqual({
      activeNodes: new Set(),
      activeLinks: new Set(),
    });
    expect(deriveHighlightedJourneyGraph(makeRow(), null)).toEqual({
      activeNodes: new Set(),
      activeLinks: new Set(),
    });

    const hl = deriveHighlightedJourneyGraph(
      makeRow({ buckets: ['db_identified', 'db_screened', 'db_excluded_s1', 'post_import_merged'], terminalBucket: 'db_excluded_s1' }),
      flow
    );
    expect(hl.activeNodes.has('db_identified')).toBe(true);
    expect(hl.activeNodes.has('db_excluded_s1')).toBe(true);
    expect(hl.activeNodes.has('post_import_merged')).toBe(false);
    expect(hl.activeLinks.has('lk-db-s1')).toBe(true);
    expect(hl.activeLinks.has('lk-s1-ex')).toBe(true);
    expect(hl.activeLinks.has('lk-s1-ret')).toBe(false);
  });

  it('returns breakdown items across all supported Sankey nodes and handles empty/zero fields', () => {
    const flow = buildJourneyFlowGraph({
      arm: 'ALL',
      metrics: makeMetrics(),
      postImportMergedCount: 0,
      withheldStage4Count: 0,
      pendingStage4Count: 0,
    });

    expect(getSankeyNodeBreakdown('db_identified', null)).toEqual([]);
    expect(getSankeyNodeBreakdown('db_identified', flow).map((i) => i.count)).toEqual([60, 40]);
    expect(getSankeyNodeBreakdown('db_removed_pre', flow).map((i) => i.count)).toEqual([10, 5, 2]);
    expect(getSankeyNodeBreakdown('db_excluded_s1', flow)[0]?.exclusionCode).toBe('EC-1');
    expect(getSankeyNodeBreakdown('db_not_retrieved', flow)[0]?.label).toBe('PAYWALLED');
    expect(getSankeyNodeBreakdown('db_excluded_s2', flow)[0]?.exclusionCode).toBe('EC-5');
    expect(getSankeyNodeBreakdown('other_identified', flow)[0]?.label).toBe('Citation chasing');
    expect(getSankeyNodeBreakdown('s3_appraised', flow).map((i) => i.qaBand)).toEqual(['HIGH', 'MODERATE', 'LOW']);
    expect(getSankeyNodeBreakdown('total_included', flow)).toEqual([]);

    const emptyFlow = buildJourneyFlowGraph({
      arm: 'ALL',
      metrics: makeMetrics({
        databaseBreakdown: undefined,
        otherMethodsBreakdown: undefined,
        databaseDuplicatesRemoved: 0,
        databaseAutomationRemoved: undefined,
        databaseOtherRemoved: undefined,
        qaBandCounts: { high: 0, moderate: 0, low: 0, unassessed: 0 },
      }),
      postImportMergedCount: 0,
      withheldStage4Count: 0,
      pendingStage4Count: 0,
    });
    expect(getSankeyNodeBreakdown('db_identified', emptyFlow)).toEqual([]);
    expect(getSankeyNodeBreakdown('db_removed_pre', emptyFlow)).toEqual([]);
    expect(getSankeyNodeBreakdown('other_identified', emptyFlow)).toEqual([]);
    expect(getSankeyNodeBreakdown('s3_appraised', emptyFlow)).toEqual([]);
  });
});
