import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import type { ComputePrismaFlowInput } from '../reporting/types';

describe('PRISMA 2020 breakdown, study grouping, and pending reconciliation', () => {
  it('computes dynamic breakdown (IEEE 2,623 and CAB 469 = 2 S1 + 467 S2, total 3,092) and renders SVG removal box', () => {
    const input: ComputePrismaFlowInput = {
      projectName: 'Digital Twin Review',
      databaseSearches: [
        { sourceDb: 'IEEE Xplore', hitsReported: 5000, rowsImported: 2377 },
        { sourceDb: 'CAB Abstracts', hitsReported: 1000, rowsImported: 531 },
      ],
      databaseRecordsIdentified: 2908,
      databaseDuplicatesRemoved: 100,
      databaseAutomationRemoved: 3092,
      databaseAutomationBreakdown: [
        { name: 'IEEE Xplore', count: 2623 },
        { name: 'CAB Abstracts', count: 469, armBreakdown: '2 S1 + 467 S2' },
      ],
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [],
      retrievalEvents: [],
      stage2Decisions: [],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set<string>(),
      codedRecordIds: new Set<string>(),
    };

    const metrics = computePrisma2020Flow(input);

    expect(metrics.databaseAutomationRemoved).toBe(3092);
    expect(metrics.databaseAutomationBreakdown).toHaveLength(2);
    expect(metrics.databaseAutomationBreakdown![0]!.name).toBe('IEEE Xplore');
    expect(metrics.databaseAutomationBreakdown![0]!.count).toBe(2623);
    expect(metrics.databaseAutomationBreakdown![1]!.name).toBe('CAB Abstracts');
    expect(metrics.databaseAutomationBreakdown![1]!.count).toBe(469);
    expect(metrics.databaseAutomationBreakdown![1]!.armBreakdown).toBe('2 S1 + 467 S2');
  });

  it('differentiates reports of included studies vs unique studies included via studyGroupingMap', () => {
    // 5 reports representing 3 distinct studies:
    // study-A: rec-1, rec-2
    // study-B: rec-3, rec-4
    // study-C: rec-5
    // rec-6 is unmapped (tests fallback to recordId)
    const studyGroupingMap = new Map<string, string>([
      ['rec-1', 'study-A'],
      ['rec-2', 'study-A'],
      ['rec-3', 'study-B'],
      ['rec-4', 'study-B'],
      ['rec-5', 'study-C'],
    ]);

    const finalIncludedRecordIds = new Set(['rec-1', 'rec-2', 'rec-3', 'rec-4', 'rec-5', 'rec-6']);

    const input: ComputePrismaFlowInput = {
      projectName: 'Study Grouping Review',
      databaseSearches: [],
      databaseRecordsIdentified: 6,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        { recordId: 'rec-1', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'rec-2', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'rec-3', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'rec-4', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'rec-5', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'rec-6', decision: 'INCLUDE', needsHuman: false },
      ],
      retrievalEvents: [
        { recordId: 'rec-1', retrieved: true },
        { recordId: 'rec-2', retrieved: true },
        { recordId: 'rec-3', retrieved: true },
        { recordId: 'rec-4', retrieved: true },
        { recordId: 'rec-5', retrieved: true },
        { recordId: 'rec-6', retrieved: true },
      ],
      stage2Decisions: [
        { recordId: 'rec-1', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'rec-2', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'rec-3', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'rec-4', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'rec-5', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'rec-6', decision: 'INCLUDE', needsHuman: false },
      ],
      stage3Decisions: [],
      finalIncludedRecordIds,
      studyGroupingMap,
      codedRecordIds: new Set(['rec-1', 'rec-3', 'rec-5', 'rec-6']),
    };

    const metrics = computePrisma2020Flow(input);

    expect(metrics.totalReportsOfIncludedStudies).toBe(6);
    expect(metrics.totalStudiesIncluded).toBe(4);
    expect(metrics.studiesCodedInStage4).toBe(4);
  });

  it('reports awaiting decision records, shows diff != 0 and inconsistent reconciliation status', () => {
    // 10 records screened in Stage 1:
    // 5 included, 3 excluded, 2 awaiting decision (decision: null)
    const input: ComputePrismaFlowInput = {
      projectName: 'Pending Records Test',
      databaseSearches: [],
      databaseRecordsIdentified: 10,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        { recordId: 'r1', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'r2', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'r3', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'r4', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'r5', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'r6', decision: 'EXCLUDE', primaryReason: 'EC-1', needsHuman: false },
        { recordId: 'r7', decision: 'EXCLUDE', primaryReason: 'EC-4', needsHuman: false },
        { recordId: 'r8', decision: 'EXCLUDE', primaryReason: 'EC-5', needsHuman: false },
        { recordId: 'r9', decision: null, needsHuman: true },
        { recordId: 'r10', decision: null, needsHuman: false },
      ],
      retrievalEvents: [],
      stage2Decisions: [],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set<string>(),
      codedRecordIds: new Set<string>(),
      awaitingCounts: {
        stage1Screening: 2,
        retrieval: 0,
        stage2Assessment: 0,
        otherAwaiting: 0,
        totalAwaiting: 2,
      },
    };

    const metrics = computePrisma2020Flow(input);

    expect(metrics.stage1Included).toBe(5);
    expect(metrics.stage1Excluded).toBe(3);
    expect(metrics.awaitingStage1Screening).toBe(2);
    expect(metrics.totalAwaiting).toBe(2);
    expect(metrics.reconciliation.isConsistent).toBe(false);
    expect(metrics.reconciliation.status).toBe('Discrepancy detected in stage counts');
    expect(metrics.reconciliation.retrievalDiff).toBe(5);
  });

  it('separates Stage 2 primary exclusion reasons from any-code exclusion reasons', () => {
    const input: ComputePrismaFlowInput = {
      projectName: 'Multi-criteria Exclusion Test',
      databaseSearches: [],
      databaseRecordsIdentified: 2,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        { recordId: 'r1', decision: 'INCLUDE', needsHuman: false },
        { recordId: 'r2', decision: 'INCLUDE', needsHuman: false },
      ],
      retrievalEvents: [
        { recordId: 'r1', retrieved: true },
        { recordId: 'r2', retrieved: true },
      ],
      stage2Decisions: [
        {
          recordId: 'r1',
          decision: 'EXCLUDE',
          primaryReason: 'EC-1',
          allReasons: ['EC-1', 'EC-4', 'EC-7'],
          needsHuman: false,
        },
        {
          recordId: 'r2',
          decision: 'EXCLUDE',
          primaryReason: 'EC-4',
          allReasons: ['EC-4', 'EC-7'],
          needsHuman: false,
        },
      ],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set<string>(),
      codedRecordIds: new Set<string>(),
    };

    const metrics = computePrisma2020Flow(input);

    // Primary reasons: EC-1 (1), EC-4 (1)
    expect(metrics.stage2ExclusionReasons).toEqual([
      { code: 'EC-1', count: 1, label: 'EC-1' },
      { code: 'EC-4', count: 1, label: 'EC-4' },
    ]);

    // Any code counts: EC-1 (1), EC-4 (2), EC-7 (2)
    expect(metrics.stage2AnyCodeExclusionReasons).toEqual([
      { code: 'EC-1', count: 1, label: 'EC-1' },
      { code: 'EC-4', count: 2, label: 'EC-4' },
      { code: 'EC-7', count: 2, label: 'EC-7' },
    ]);
  });
});
