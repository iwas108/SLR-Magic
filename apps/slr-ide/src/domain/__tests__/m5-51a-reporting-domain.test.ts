import { describe, expect, it } from 'vitest';
import { deriveSearchDateSummary } from '@/domain/reporting/prisma-helpers';
import {
  resolveRmnDimensionCounts,
  summarizeDatabaseStage1,
  summarizeOtherStage1,
  summarizeStage2Arm,
} from '@/domain/reporting/prisma-stage-counts';
import { buildIncludedBoxLines } from '@/domain/reporting/prisma-study-grouping';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import { buildReportsValidationSummary } from '@/domain/reporting/validation-summary';
import type { BinaryAgreementReport, IndependentCoreCheckState } from '@/domain/validation/types';

function makeAgreement(overrides?: Partial<BinaryAgreementReport>): BinaryAgreementReport {
  return {
    matrix: { tp: 8, fp: 1, tn: 9, fn: 0, total: 18 },
    percentAgreement: 0.9444, percentAgreementCi95: { lower: 0.7424, upper: 0.9901 },
    cohensKappa: 0.8889, cohensKappaCi95: { lower: 0.65, upper: 1.0 },
    pabak: 0.8889, gwetsAc1: 0.8889,
    sensitivityRecall: 1, sensitivityRecallCi95: { lower: 0.6756, upper: 1 },
    specificity: 0.9, precisionPpv: 0.8889, npv: 1, f1Score: 0.9412,
    ...overrides,
  };
}

function makeCheckState(overrides: Record<string, unknown>): IndependentCoreCheckState {
  return {
    sample: null, defaultSeed: 'd38', pilotExcludedCount: 0, pilotExcludedRecords: [],
    manualExcludedRecords: [], excludedQueries: [], eligibleCandidates: [], members: [],
    activeCount: 0, withdrawnCount: 0, preDrawBlindLockActive: false,
    isBlindComplete: false, completedBlindCount: 0, report: null, ...overrides,
  } as unknown as IndependentCoreCheckState;
}

describe('M5.51a domain helpers: prisma-stage-counts, dates, included box, validation-summary', () => {
  it('summarizes Database and Other-methods Stage 1 and Stage 2 arms with model/human/override counts', () => {
    const criteria = [
      { code: 'EC-1', title: 'Not AI inference' },
      { code: 'EC-6', title: 'No runtime metric' },
    ];

    const dbS1 = summarizeDatabaseStage1(
      [
        { recordId: 'd1', decision: 'INCLUDE', source: 'AI', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: false },
        { recordId: 'd2', decision: 'EXCLUDE', primaryReason: 'EC-1', source: 'HUMAN', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: true },
        { recordId: 'd3', decision: 'INCLUDE', source: 'AI', needsHuman: true, outcomeStatus: 'ASSESSED', isModelOverridden: false },
        { recordId: 'd4', decision: null, source: 'UNSCREENED', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: false },
        { recordId: 'd5', decision: null, source: 'AI', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: false },
        { recordId: 'd6', decision: 'EXCLUDE', source: 'AI', needsHuman: true, outcomeStatus: 'NOT_ASSESSED', isModelOverridden: false },
        { recordId: 'd7', decision: 'EXCLUDE', source: 'AI', needsHuman: true, outcomeStatus: 'ASSESSED', isModelOverridden: false },
      ],
      criteria
    );
    expect(dbS1.stage1Included).toBe(1);
    expect(dbS1.stage1Excluded).toBe(1);
    expect(dbS1.stage1AwaitingHuman).toBe(3);
    expect(dbS1.stage1NotYetScreened).toBe(2);
    expect(dbS1.stage1ModelOnly).toBe(2);
    expect(dbS1.stage1HumanReviewed).toBe(1);
    expect(dbS1.stage1HumanOverridden).toBe(1);

    const otherS1 = summarizeOtherStage1(
      [
        { recordId: 'o1', decision: 'INCLUDE', source: 'AI', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: false },
        { recordId: 'o2', decision: 'EXCLUDE', primaryReason: 'EC-1', source: 'HUMAN', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: true },
        { recordId: 'o3', decision: null, source: 'UNSCREENED', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: false },
        { recordId: 'o4', decision: null, source: 'AI', needsHuman: true, outcomeStatus: 'NOT_ASSESSED', isModelOverridden: false },
        { recordId: 'o5', decision: null, source: 'AI', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: false },
      ],
      criteria
    );
    expect(otherS1.screened).toBe(2);
    expect(otherS1.included).toBe(1);
    expect(otherS1.excluded).toBe(1);
    expect(otherS1.awaitingS1).toBe(3);
    expect(otherS1.awaitingHumanDecision).toBe(1);
    expect(otherS1.notYetScreened).toBe(2);
    expect(otherS1.modelOnly).toBe(1);
    expect(otherS1.humanReviewed).toBe(1);
    expect(otherS1.humanOverridden).toBe(1);

    const s2 = summarizeStage2Arm(
      [
        { recordId: 's1', decision: 'INCLUDE', source: 'AI', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: false },
        { recordId: 's2', decision: 'EXCLUDE', primaryReason: 'EC-6', allReasons: ['EC-6', 'EC-1'], source: 'HUMAN', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: true },
        { recordId: 's3', decision: 'EXCLUDE', primaryReason: 'EC-6', source: 'AI', needsHuman: true, outcomeStatus: 'ASSESSED', isModelOverridden: false },
        { recordId: 's4', decision: null, source: 'AI', needsHuman: true, outcomeStatus: 'NOT_ASSESSED', isModelOverridden: false },
      ],
      criteria
    );
    expect(s2.assessed).toBe(2);
    expect(s2.excluded).toBe(1);
    expect(s2.awaitingS2).toBe(2);
    expect(s2.modelOnly).toBe(1);
    expect(s2.humanReviewed).toBe(1);
    expect(s2.humanOverridden).toBe(1);
    expect(s2.anyCodeReasons.length).toBe(2);

    const fallbackRmn = resolveRmnDimensionCounts(undefined, { R: 3, M: 1, N: 0 });
    expect(fallbackRmn.LATENCY).toEqual({ R: 3, M: 1, N: 0 });
    expect(fallbackRmn.ENERGY).toEqual({ R: 0, M: 0, N: 0 });
    expect(resolveRmnDimensionCounts(undefined, undefined).LATENCY).toEqual({ R: 0, M: 0, N: 0 });
    expect(resolveRmnDimensionCounts(fallbackRmn, undefined)).toBe(fallbackRmn);
  });

  it('orders searchDateSummary chronologically and omits QA/Stage4/Combined from PRISMA included box', () => {
    const summary = deriveSearchDateSummary([
      { sourceDb: 'Citation chasing', prismaColumn: 'OTHER_METHODS', searchDate: '2026-11-29' },
      { sourceDb: 'Citation chasing', prismaColumn: 'OTHER_METHODS', searchDate: '2026-11-27' },
      { sourceDb: 'Google Scholar', prismaColumn: 'OTHER_METHODS', searchDate: '2026-11-07' },
      { sourceDb: 'Scopus', prismaColumn: 'DATABASES', searchDate: '2026-10-14' },
      { sourceDb: 'IEEE Xplore', prismaColumn: 'DATABASES', searchDate: '2026-10-13' },
    ]);
    expect(summary).toBe('searches 13–14 Oct 2026; Google Scholar 7 Nov 2026; Citation chasing 27–29 Nov 2026');

    const lines = buildIncludedBoxLines({
      totalStudiesIncluded: 57,
      totalReportsOfIncludedStudies: 58,
      additionalReportsOfIncludedStudies: 1,
      otherMethodsStudiesIncluded: 16,
      otherMethodsReportsOfIncludedStudies: 17,
      otherMethodsAdditionalReports: 1,
    } as Prisma2020FlowMetrics);

    expect(lines.incLines).toEqual([
      'Studies included in review: n = 57',
      'Reports of included studies: n = 58',
      '• Additional report of included studies: n = 1',
    ]);
    expect(lines.otherIncLines).toEqual([
      'Studies included: n = 16',
      'Reports of included studies: n = 17',
      '• Additional report: n = 1',
    ]);
    expect(lines.incLines.join('\n')).not.toContain('QA appraisal');
    expect(lines.incLines.join('\n')).not.toContain('Studies coded');
    expect(lines.otherIncLines.join('\n')).not.toContain('Combined included total');
  });

  it('builds validation summary across all branches (empty, blind-locked, pending, complete, superseded)', () => {
    const empty = buildReportsValidationSummary({ samples: [] });
    expect(empty.benchmarkRecall).toBeNull();
    expect(empty.stage1Agreement.repeatRun).toBeNull();
    expect(empty.stage1Agreement.aiVsHuman).toBeNull();
    expect(empty.stage2Agreement.aiVsHuman).toBeNull();
    expect(empty.stage2Agreement.v1Pilot).toBeNull();
    expect(empty.stage1ExclusionAudit).toBeNull();
    expect(empty.stage4Pilot).toBeNull();
    expect(empty.d38IndependentCore).toBeNull();
    expect(empty.d23CompanionLinks).toEqual({ count: 0, links: [] });

    const preDrawLocked = buildReportsValidationSummary({
      samples: [],
      independentCoreCheck: makeCheckState({
        supersededSamples: [{ id: 's-old', seed: 'old', createdAt: '2026-11-01', supersededAt: '2026-11-02', activeCount: 0 }],
        poolScope: 'OTHER_METHODS_ONLY', preDrawBlindLockActive: true,
      }),
    });
    expect(preDrawLocked.d38IndependentCore?.status).toBe('BLIND_LOCKED');
    expect(preDrawLocked.d38IndependentCore?.supersededExcludedNote).toBe('1 superseded sample excluded from D38 statistics');

    const notDrawn = buildReportsValidationSummary({ samples: [], independentCoreCheck: makeCheckState({ preDrawBlindLockActive: false }) });
    expect(notDrawn.d38IndependentCore?.status).toBe('NOT_DRAWN');

    const baseSample = {
      id: 'd38-1', projectId: 'p1', sampleType: 'STAGE4_INDEPENDENT_CORE', seed: 'd38',
      targetSize: 15, poolScope: 'OTHER_METHODS_ONLY', createdAt: '2026-11-28',
    } as unknown as NonNullable<IndependentCoreCheckState['sample']>;

    const activeSampleLocked = buildReportsValidationSummary({
      samples: [], independentCoreCheck: makeCheckState({ sample: baseSample, activeCount: 15, isBlindComplete: false }),
    });
    expect(activeSampleLocked.d38IndependentCore?.status).toBe('BLIND_LOCKED');

    const activeSampleLockedFallback = buildReportsValidationSummary({
      samples: [], independentCoreCheck: makeCheckState({ sample: { ...baseSample, poolScope: undefined }, poolScope: undefined, activeCount: 15, isBlindComplete: false }),
    });
    expect(activeSampleLockedFallback.d38IndependentCore?.poolScope).toBeNull();

    const pendingPairing = buildReportsValidationSummary({
      samples: [], independentCoreCheck: makeCheckState({ sample: { ...baseSample, poolScope: undefined }, activeCount: 15, isBlindComplete: true }),
    });
    expect(pendingPairing.d38IndependentCore?.status).toBe('PENDING_PAIRING');

    const completeWithNumbers = buildReportsValidationSummary({
      samples: [],
      benchmarkRecall: {
        totalBenchmarks: 46, databaseBenchmarksCount: 40, citationChasingRecoveredCount: 6,
        stage1Included: 46, stage1Excluded: 0, stage1Unscreened: 0,
        stage1Recall: 1, stage1RecallCi95: { lower: 0.92, upper: 1 }, stage1PassTarget: true,
        falseNegativeRecordIds: [], items: [],
      },
      repeatRunStage1: makeAgreement(),
      independentCoreCheck: makeCheckState({
        sample: { ...baseSample, poolScope: undefined },
        activeCount: 1,
        isBlindComplete: true,
        report: { totalSamplePapers: 1, pairedPapers: 1, pendingBlindPapers: 0, metrics: [], disagreements: [] },
      }),
    });
    expect(completeWithNumbers.benchmarkRecall?.stage1Included).toBe(46);
    expect(completeWithNumbers.benchmarkRecall?.totalBenchmarks).toBe(46);
    expect(completeWithNumbers.benchmarkRecall?.databaseTotal).toBe(40);
    expect(completeWithNumbers.benchmarkRecall?.databaseRecalled).toBe(40);
    expect(completeWithNumbers.benchmarkRecall?.nonDatabaseTarget).toBe(6);
    expect(completeWithNumbers.benchmarkRecall?.citationChasingRecovered).toBe(6);
    expect(completeWithNumbers.stage1Agreement.repeatRun?.seed).toBeNull();

    const complete = buildReportsValidationSummary({
      samples: [],
      benchmarkRecall: {
        totalBenchmarks: 46,
        databaseBenchmarksCount: undefined,
        citationChasingRecoveredCount: undefined,
        stage1Included: 40,
        stage1Excluded: 0,
        stage1Unscreened: 6,
        stage1Recall: 1,
        stage1RecallCi95: { lower: 0.912, upper: 1 },
        stage1PassTarget: true,
        falseNegativeRecordIds: [],
        items: [],
      },
      repeatRunStage1: makeAgreement({ cohensKappaCi95: undefined }),
      repeatRunSeed: 'r1',
      aiVsHumanStage1: makeAgreement({ matrix: { tp: 0, fp: 0, tn: 0, fn: 0, total: 0 } }),
      aiVsHumanStage2: makeAgreement(),
      v1ComparisonStage2: {
        stage: 'STAGE_2', agreement: makeAgreement(),
        disagreementCounts: { PROMPT_ERROR: 0, INTENDED_D1_D5: 1, V1_ERROR: 0, UNCLASSIFIED: 0 },
        items: [
          { recordId: 'r1', title: 'T1', stage: 'STAGE_2', v1Decision: 'INCLUDE', v1ExclusionCode: null, v2Decision: 'INCLUDE', v2PrimaryCode: null, isAgreement: true, disagreementLabel: null, notes: '' },
          { recordId: 'r2', title: 'T2', stage: 'STAGE_2', v1Decision: 'INCLUDE', v1ExclusionCode: null, v2Decision: 'EXCLUDE', v2PrimaryCode: 'EC-6', isAgreement: false, disagreementLabel: 'INTENDED_D1_D5', notes: '' },
        ],
      },
      stage1ExclusionAuditReport: {
        sampleId: 'aud1', seed: 's1-aud', targetSize: 100, completedCount: 100, pendingCount: 0,
        isComplete: true, falseNegativeCount: 0, trueNegativeCount: 100, estimatedFnRate: 0,
        estimatedFnRateCi95: { lower: 0, upper: 0.037 }, exactUpper95: 0.0295, falseNegativeRecordIds: [],
      },
      codingCheckReport: {
        sampleSeed: undefined, totalPapers: 5, totalFieldInstances: 50, totalCorrections: 2,
        percentFieldsCorrected: 4.0, fieldInstanceAgreement: 0.96, overallAgreement: 0.96, items: [],
      },
      independentCoreCheck: makeCheckState({
        sample: baseSample,
        supersededSamples: [
          { id: 'old-1', seed: 'old1', createdAt: '2026-11-01', supersededAt: '2026-11-02', activeCount: 0 },
          { id: 'old-2', seed: 'old2', createdAt: '2026-11-02', supersededAt: '2026-11-03', activeCount: 0 },
        ],
        activeCount: 11,
        isBlindComplete: true,
        report: {
          totalSamplePapers: 11,
          pairedPapers: 11,
          pendingBlindPapers: 0,
          metrics: [
            { metricId: 'rmn', metricLabel: 'RMN', category: 'RMN_OVERALL', n: 66, agreedCount: 64, agreementRate: 64 / 66, cohensKappa: null, disagreementsCount: 2, status: 'NEEDS_REVIEW' },
            { metricId: 'lat', metricLabel: 'Latency', category: 'RMN_DIMENSION', n: 11, agreedCount: 11, agreementRate: 1, cohensKappa: null, disagreementsCount: 0, status: 'VERIFIED' },
            { metricId: 'mem', metricLabel: 'Memory', category: 'RMN_DIMENSION', n: 44, agreedCount: 43, agreementRate: 43 / 44, cohensKappa: null, disagreementsCount: 1, status: 'NEEDS_REVIEW' },
          ],
          disagreements: [],
        },
      }),
      d23CompanionLinks: [{
        companionRecordId: 'rec-GNJBP4CP', companionShortId: 'GNJBP4CP', companionTitle: 'Companion',
        primaryStudyRecordId: 'rec-MSZBEKKY', primaryShortId: 'MSZBEKKY', primaryTitle: 'Primary',
      }],
    });

    expect(complete.benchmarkRecall?.stage1Included).toBe(40);
    expect(complete.benchmarkRecall?.totalBenchmarks).toBe(46);
    expect(complete.stage1Agreement.repeatRun?.cohensKappaCi95).toBeNull();
    expect(complete.stage1Agreement.aiVsHuman).toBeNull();
    expect(complete.stage2Agreement.v1Pilot?.disagreementsCount).toBe(1);
    expect(complete.stage1ExclusionAudit?.upperBoundMethod).toBe('Clopper-Pearson 95% one-sided upper bound');
    expect(complete.stage4Pilot?.label).toBe('AI-assisted consistency (not κ)');
    expect(complete.d38IndependentCore?.atomicAgreedCount).toBe(54);
    expect(complete.d38IndependentCore?.atomicTotalChecks).toBe(55);
    expect(complete.d38IndependentCore?.rmnPooledAgreed).toBe(64);
    expect(complete.d38IndependentCore?.rmnPooledTotal).toBe(66);
    expect(complete.d38IndependentCore?.supersededExcludedNote).toBe('2 superseded samples excluded from D38 statistics');
    expect(complete.d23CompanionLinks.count).toBe(1);

    const zeroAtomic = buildReportsValidationSummary({
      samples: [],
      independentCoreCheck: makeCheckState({
        sample: baseSample, activeCount: 1, isBlindComplete: true,
        report: { totalSamplePapers: 1, pairedPapers: 1, pendingBlindPapers: 0, metrics: [], disagreements: [] },
      }),
    });
    expect(zeroAtomic.d38IndependentCore?.atomicAgreementRate).toBeNull();
    expect(zeroAtomic.d38IndependentCore?.rmnPooledRate).toBeNull();
  });
});
