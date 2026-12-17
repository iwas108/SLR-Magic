import { describe, expect, it } from 'vitest';
import {
  buildConfusionMatrix,
  computeBenchmarkRecall,
  computeBinaryAgreement,
  computeClopperPearsonExactUpper95,
  computeExclusionAuditReport,
  computeV1ComparisonReport,
  computeWilsonCi95,
} from '../validation/agreement-stats';

describe('domain/validation/agreement-stats', () => {
  it('computes exact one-sided 95% Clopper-Pearson upper bound matching protocol requirements', () => {
    // Review Point 2 table:
    // 0/20 -> 13.91 %
    // 1/20 -> 21.61 %
    // 0/100 -> 2.95 %
    // 1/100 -> 4.66 %
    // 2/100 -> 6.16 %
    // 3/100 -> 7.57 % (Review Point 17)
    expect((computeClopperPearsonExactUpper95(0, 20) * 100).toFixed(2)).toBe('13.91');
    expect((computeClopperPearsonExactUpper95(1, 20) * 100).toFixed(2)).toBe('21.61');
    expect((computeClopperPearsonExactUpper95(0, 100) * 100).toFixed(2)).toBe('2.95');
    expect((computeClopperPearsonExactUpper95(1, 100) * 100).toFixed(2)).toBe('4.66');
    expect((computeClopperPearsonExactUpper95(2, 100) * 100).toFixed(2)).toBe('6.16');
    expect((computeClopperPearsonExactUpper95(3, 100) * 100).toFixed(2)).toBe('7.57');

    // Edge cases
    expect(computeClopperPearsonExactUpper95(0, 0)).toBe(0);
    expect(computeClopperPearsonExactUpper95(20, 20)).toBe(1);
    expect(computeClopperPearsonExactUpper95(25, 20)).toBe(1);
  });

  it('computes Wilson 95% CI including edge cases', () => {
    expect(computeWilsonCi95(0, 0)).toEqual({ lower: 0, upper: 0 });
    const allPass = computeWilsonCi95(40, 40);
    expect(allPass.upper).toBe(1);
    expect(allPass.lower).toBeCloseTo(0.9124, 3);

    const nonePass = computeWilsonCi95(0, 20);
    expect(nonePass.lower).toBe(0);
    expect(nonePass.upper).toBeCloseTo(0.1611, 3);
  });

  it('computes confusion matrix and binary agreement metrics for empty and standard pairs', () => {
    const empty = computeBinaryAgreement([]);
    expect(empty.matrix.total).toBe(0);
    expect(empty.percentAgreement).toBe(0);
    expect(empty.cohensKappa).toBe(0);

    const pairs = [
      ...Array.from({ length: 8 }, (_, i) => ({
        recordId: `tp-${i}`,
        referenceDecision: 'INCLUDE' as const,
        testDecision: 'INCLUDE' as const,
      })),
      ...Array.from({ length: 2 }, (_, i) => ({
        recordId: `fp-${i}`,
        referenceDecision: 'EXCLUDE' as const,
        testDecision: 'INCLUDE' as const,
      })),
      ...Array.from({ length: 8 }, (_, i) => ({
        recordId: `tn-${i}`,
        referenceDecision: 'EXCLUDE' as const,
        testDecision: 'EXCLUDE' as const,
      })),
      ...Array.from({ length: 2 }, (_, i) => ({
        recordId: `fn-${i}`,
        referenceDecision: 'INCLUDE' as const,
        testDecision: 'EXCLUDE' as const,
      })),
    ];

    const matrix = buildConfusionMatrix(pairs);
    expect(matrix).toEqual({ tp: 8, fp: 2, tn: 8, fn: 2, total: 20 });

    const report = computeBinaryAgreement(pairs);
    expect(report.percentAgreement).toBe(0.8);
    expect(report.cohensKappa).toBe(0.6);
    expect(report.pabak).toBe(0.6);
    expect(report.gwetsAc1).toBe(0.6);
    expect(report.sensitivityRecall).toBe(0.8);
    expect(report.specificity).toBe(0.8);
    expect(report.precisionPpv).toBe(0.8);
    expect(report.npv).toBe(0.8);
    expect(report.f1Score).toBe(0.8);
  });

  it('handles degenerate single-category agreement where Pe = 1 or denominators are 0', () => {
    const allExclude = [
      {
        recordId: 'r1',
        referenceDecision: 'EXCLUDE' as const,
        testDecision: 'EXCLUDE' as const,
      },
      {
        recordId: 'r2',
        referenceDecision: 'EXCLUDE' as const,
        testDecision: 'EXCLUDE' as const,
      },
    ];
    const rAllExclude = computeBinaryAgreement(allExclude);
    expect(rAllExclude.percentAgreement).toBe(1);
    expect(rAllExclude.cohensKappa).toBeNull();
    expect(rAllExclude.gwetsAc1).toBe(1);
    expect(rAllExclude.sensitivityRecall).toBe(0);
    expect(rAllExclude.precisionPpv).toBe(0);
    expect(rAllExclude.f1Score).toBe(0);

    const allInclude = [
      {
        recordId: 'r1',
        referenceDecision: 'INCLUDE' as const,
        testDecision: 'INCLUDE' as const,
      },
    ];
    const rAllInclude = computeBinaryAgreement(allInclude);
    expect(rAllInclude.specificity).toBe(0);
    expect(rAllInclude.npv).toBe(0);

    const opposite = [
      {
        recordId: 'r1',
        referenceDecision: 'INCLUDE' as const,
        testDecision: 'EXCLUDE' as const,
      },
      {
        recordId: 'r2',
        referenceDecision: 'EXCLUDE' as const,
        testDecision: 'INCLUDE' as const,
      },
    ];
    const rOpposite = computeBinaryAgreement(opposite);
    expect(rOpposite.percentAgreement).toBe(0);
    expect(rOpposite.cohensKappa).toBe(-1);
    expect(rOpposite.gwetsAc1).toBe(-1);
  });

  it('computes benchmark recall across Stage 1 and Stage 2', () => {
    const emptyBench = computeBenchmarkRecall({
      benchmarkRecords: [],
      stage1DecisionsByRecordId: new Map(),
      stage2DecisionsByRecordId: new Map(),
    });
    expect(emptyBench.stage1Recall).toBe(0);
    expect(emptyBench.stage1PassTarget).toBe(false);

    const bench = computeBenchmarkRecall({
      benchmarkRecords: [
        { id: 'b1', title: 'Bench 1' }, { id: 'b2', title: 'Bench 2' },
        { id: 'b3', title: 'Bench 3', isCitationChasing: true },
      ],
      stage1DecisionsByRecordId: new Map([
        ['b1', 'INCLUDE'],
        ['b2', 'EXCLUDE'],
      ]),
      stage2DecisionsByRecordId: new Map([['b1', 'EXCLUDE']]),
    });
    expect(bench.totalBenchmarks).toBe(3);
    expect(bench.citationChasingRecoveredCount).toBe(1);
    expect(bench.databaseBenchmarksCount).toBe(2);
    expect(bench.stage1Included).toBe(1);
    expect(bench.stage1Excluded).toBe(1);
    expect(bench.stage1Unscreened).toBe(1);
    expect(bench.stage1Recall).toBe(0.5);
    expect(bench.stage1PassTarget).toBe(false);
    expect(bench.falseNegativeRecordIds).toEqual(['b1', 'b2']);

    const perfectBench = computeBenchmarkRecall({
      benchmarkRecords: [{ id: 'b1', title: 'Bench 1' }],
      stage1DecisionsByRecordId: new Map([['b1', 'INCLUDE']]),
      stage2DecisionsByRecordId: new Map([['b1', 'INCLUDE']]),
    });
    expect(perfectBench.stage1PassTarget).toBe(true);
    expect(perfectBench.items[0]?.effectiveIncluded).toBe(true);
  });

  it('computes Stage 1 exclusion audit report', () => {
    const sample = {
      id: 's1',
      projectId: 'p1',
      sampleType: 'STAGE1_EXCLUSION_AUDIT' as const,
      stage: 'STAGE_1' as const,
      seed: 'seed-1',
      targetSize: 2,
      populationSize: 10,
      createdAt: '2026-10-17T00:00:00.000Z',
    };
    const members = [
      {
        id: 'm1',
        projectId: 'p1',
        sampleId: 's1',
        recordId: 'r1',
        sampleOrder: 1,
        createdAt: '2026-10-17T00:00:00.000Z',
      },
      {
        id: 'm2',
        projectId: 'p1',
        sampleId: 's1',
        recordId: 'r2',
        sampleOrder: 2,
        createdAt: '2026-10-17T00:00:00.000Z',
      },
    ];

    const partial = computeExclusionAuditReport({
      sample,
      members,
      blindDecisionsByRecordId: new Map([['r1', 'EXCLUDE']]),
    });
    expect(partial.completedCount).toBe(1);
    expect(partial.pendingCount).toBe(1);
    expect(partial.isComplete).toBe(false);
    expect(partial.estimatedFnRate).toBe(0);

    const completeWithFn = computeExclusionAuditReport({
      sample,
      members,
      blindDecisionsByRecordId: new Map([
        ['r1', 'EXCLUDE'],
        ['r2', 'INCLUDE'],
      ]),
    });
    expect(completeWithFn.isComplete).toBe(true);
    expect(completeWithFn.falseNegativeCount).toBe(1);
    expect(completeWithFn.trueNegativeCount).toBe(1);
    expect(completeWithFn.estimatedFnRate).toBe(0.5);
    expect(completeWithFn.falseNegativeRecordIds).toEqual(['r2']);

    const unstarted = computeExclusionAuditReport({
      sample,
      members,
      blindDecisionsByRecordId: new Map(),
    });
    expect(unstarted.estimatedFnRate).toBe(0);
  });

  it('computes v1 comparison report and disagreement tallies', () => {
    const report = computeV1ComparisonReport({
      stage: 'STAGE_2',
      referenceItems: [
        {
          recordId: 'r1',
          title: 'Paper 1',
          v1Decision: 'INCLUDE',
          v1ExclusionCode: null,
          disagreementLabel: null,
          notes: '',
        },
        {
          recordId: 'r2',
          title: 'Paper 2',
          v1Decision: 'EXCLUDE',
          v1ExclusionCode: 'EC-4',
          disagreementLabel: 'INTENDED_D1_D5',
          notes: 'Observer-based twin included under D1',
        },
        {
          recordId: 'r3',
          title: 'Paper 3',
          v1Decision: 'INCLUDE',
          v1ExclusionCode: null,
          disagreementLabel: null,
          notes: '',
        },
        {
          recordId: 'r4-unscreened',
          title: 'Paper 4',
          v1Decision: 'INCLUDE',
          v1ExclusionCode: null,
          disagreementLabel: null,
          notes: '',
        },
      ],
      v2DecisionsByRecordId: new Map([
        ['r1', { decision: 'INCLUDE', primaryCode: 'NONE' }],
        ['r2', { decision: 'INCLUDE', primaryCode: 'NONE' }],
        ['r3', { decision: 'EXCLUDE', primaryCode: 'EC-5' }],
      ]),
    });

    expect(report.items).toHaveLength(3);
    expect(report.agreement.matrix).toEqual({
      tp: 1,
      fp: 1,
      tn: 0,
      fn: 1,
      total: 3,
    });
    expect(report.disagreementCounts).toEqual({
      PROMPT_ERROR: 0,
      INTENDED_D1_D5: 1,
      V1_ERROR: 0,
      UNCLASSIFIED: 1,
    });
  });
});
