import { describe, expect, it } from 'vitest';
import {
  generateValidationResultsCsv,
  type ValidationResultsExportInput,
} from '../reporting/validation-results-export';

describe('domain/reporting/validation-results-export (branches)', () => {
  it('handles Stage 2 selected exclusion audit and fallbacks properly', () => {
    const wb: ValidationResultsExportInput = {
      samples: [
        {
          id: 's-2',
          projectId: 'p-1',
          stage: 'STAGE_2',
          sampleType: 'STAGE2_EXCLUSION_AUDIT',
          targetSize: 30,
          populationSize: 500,
          seed: 'seed-s2',
          createdAt: '2026-10-20T11:00:00Z',
        },
      ],
      selectedSample: {
        id: 's-2',
        projectId: 'p-1',
        stage: 'STAGE_2',
        sampleType: 'STAGE2_EXCLUSION_AUDIT',
        targetSize: 30,
        populationSize: 500,
        seed: 'seed-s2',
        createdAt: '2026-10-20T11:00:00Z',
      },
      exclusionAuditReport: {
        sampleId: 's-2',
        seed: 'seed-s2',
        targetSize: 30,
        completedCount: 30,
        pendingCount: 0,
        isComplete: true,
        falseNegativeCount: 0,
        trueNegativeCount: 30,
        estimatedFnRate: 0,
        estimatedFnRateCi95: { lower: 0, upper: 0.095 },
        exactUpper95: 0.095,
        falseNegativeRecordIds: [],
      },
    };

    const csv = generateValidationResultsCsv(wb);
    expect(csv).toContain('Stage 2 Exclusion Audit');
    expect(csv).toContain('0.0950');
  });

  it('handles audit sample without report, null kappa CI, and missing disagreement counts', () => {
    const dummyMatrix = { tp: 10, fp: 2, fn: 1, tn: 20, total: 33 };
    const wb: ValidationResultsExportInput = {
      samples: [
        {
          id: 's-1',
          projectId: 'p-1',
          stage: 'STAGE_1',
          sampleType: 'STAGE1_EXCLUSION_AUDIT',
          targetSize: 100,
          populationSize: 1000,
          seed: 'seed-s1',
          createdAt: '2026-10-20T10:00:00Z',
        },
        {
          id: 's-2',
          projectId: 'p-1',
          stage: 'STAGE_2',
          sampleType: 'STAGE2_EXCLUSION_AUDIT',
          targetSize: 30,
          populationSize: 500,
          seed: 'seed-s2',
          createdAt: '2026-10-20T11:00:00Z',
        },
      ],
      selectedSample: null,
      exclusionAuditReport: null,
      benchmarkRecall: {
        totalBenchmarks: 46,
        databaseBenchmarksCount: undefined,
        citationChasingRecoveredCount: undefined,
        stage1Included: 40,
        stage1Excluded: 0,
        stage1Unscreened: 0,
        stage1Recall: 1.0,
        stage1RecallCi95: { lower: 0.9, upper: 1.0 },
        stage1PassTarget: true,
        falseNegativeRecordIds: [],
        items: [],
      },
      repeatRunStage1: {
        matrix: dummyMatrix,
        percentAgreement: 93.9,
        percentAgreementCi95: { lower: 80, upper: 98 },
        cohensKappa: null,
        cohensKappaCi95: undefined,
        pabak: 0.88,
        gwetsAc1: 0.86,
        sensitivityRecall: 0.91,
        sensitivityRecallCi95: { lower: 0.7, upper: 0.98 },
        specificity: 0.95,
        precisionPpv: 0.88,
        npv: 0.96,
        f1Score: 0.89,
      },
      v1ComparisonStage2: {
        stage: 'STAGE_2',
        agreement: {
          matrix: dummyMatrix,
          percentAgreement: 88,
          percentAgreementCi95: { lower: 72, upper: 95 },
          cohensKappa: 0.73,
          pabak: 0.78,
          gwetsAc1: 0.76,
          sensitivityRecall: 0.85,
          sensitivityRecallCi95: { lower: 0.65, upper: 0.95 },
          specificity: 0.9,
          precisionPpv: 0.8,
          npv: 0.93,
          f1Score: 0.82,
        },
        disagreementCounts: undefined as unknown as Record<'PROMPT_ERROR' | 'INTENDED_D1_D5' | 'V1_ERROR' | 'UNCLASSIFIED', number>,
        items: [
          {
            recordId: 'r-agree',
            title: 'Agreement paper',
            stage: 'STAGE_2',
            v1Decision: 'INCLUDE',
            v1ExclusionCode: null,
            v2Decision: 'INCLUDE',
            v2PrimaryCode: null,
            isAgreement: true,
            disagreementLabel: null,
            notes: '',
          },
          {
            recordId: 'r-disagree',
            title: 'Disagreement paper',
            stage: 'STAGE_2',
            v1Decision: 'EXCLUDE',
            v1ExclusionCode: 'EC-2',
            v2Decision: 'INCLUDE',
            v2PrimaryCode: null,
            isAgreement: false,
            disagreementLabel: null,
            notes: '',
          },
        ],
      },
    };

    const csv = generateValidationResultsCsv(wb);
    expect(csv).toContain('Stage 1 Exclusion Audit');
    expect(csv).toContain('Stage 2 Exclusion Audit');
    expect(csv).toContain('(labeled prompt error / intended change)');
    expect(csv).toContain('Database-indexed benchmarks (46 of 46)');
    expect(csv).toContain('Non-database benchmarks (0 of 46)');
  });
});
