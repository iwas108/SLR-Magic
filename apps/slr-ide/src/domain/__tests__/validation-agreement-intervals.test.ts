import { describe, expect, it } from 'vitest';
import {
  computeClopperPearsonExactUpper95,
  computeKappaBootstrapCi95,
  computeWilsonCi95,
} from '../validation/agreement-intervals';
import { computeRepeatRunCriteriaStats } from '../validation/agreement-stats';

describe('Validation Agreement Intervals & Repeat Run Criteria', () => {
  it('computes Wilson 95% score interval correctly', () => {
    const ci = computeWilsonCi95(90, 100);
    expect(ci.lower).toBeGreaterThan(0.8);
    expect(ci.upper).toBeLessThan(0.96);
  });

  it('computes Clopper-Pearson exact upper 95% bound correctly', () => {
    // 0 false negatives out of 38 audit samples -> upper bound ~7.57%
    const bound = computeClopperPearsonExactUpper95(0, 38);
    expect(bound).toBeCloseTo(0.0757, 3);
  });

  it('computes Cohen kappa bootstrap 95% CI with 1000 resamples and reproducibility from stored seed', () => {
    const pairs = [
      ...Array.from({ length: 15 }, (_, i) => ({
        recordId: `tp-${i}`,
        referenceDecision: 'INCLUDE' as const,
        testDecision: 'INCLUDE' as const,
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        recordId: `fp-${i}`,
        referenceDecision: 'EXCLUDE' as const,
        testDecision: 'INCLUDE' as const,
      })),
      ...Array.from({ length: 15 }, (_, i) => ({
        recordId: `tn-${i}`,
        referenceDecision: 'EXCLUDE' as const,
        testDecision: 'EXCLUDE' as const,
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        recordId: `fn-${i}`,
        referenceDecision: 'INCLUDE' as const,
        testDecision: 'EXCLUDE' as const,
      })),
    ];

    const ci1 = computeKappaBootstrapCi95(pairs, 1000, 'test-seed-42');
    const ci2 = computeKappaBootstrapCi95(pairs, 1000, 'test-seed-42');
    expect(ci1).not.toBeNull();
    expect(ci1).toEqual(ci2); // Reproducible
    expect(ci1!.lower).toBeLessThan(ci1!.upper);
    expect(ci1!.lower).toBeGreaterThan(0.1);
    expect(ci1!.upper).toBeLessThan(0.9);

    // Empty pairs
    expect(computeKappaBootstrapCi95([])).toBeNull();

    // Degenerate all-concordant pairs where 1 - pe <= 1e-12
    const allInc = [
      { recordId: '1', referenceDecision: 'INCLUDE' as const, testDecision: 'INCLUDE' as const },
      { recordId: '2', referenceDecision: 'INCLUDE' as const, testDecision: 'INCLUDE' as const },
    ];
    const ciAllInc = computeKappaBootstrapCi95(allInc, 10, 'seed-deg');
    expect(ciAllInc).toEqual({ lower: 1, upper: 1 });
  });

  it('computes repeat-run per-criterion stats across EC-1, EC-2, and EC-3', () => {
    const pairs = [
      {
        recordId: 'r1',
        primaryDecision: 'EXCLUDE' as const,
        repeatDecision: 'EXCLUDE' as const,
        primaryCodes: ['EC-1'],
        repeatCodes: ['EC-1'],
      },
      {
        recordId: 'r2',
        primaryDecision: 'EXCLUDE' as const,
        repeatDecision: 'EXCLUDE' as const,
        primaryCodes: ['EC-2'],
        repeatCodes: ['EC-2', 'EC-3'],
      },
      {
        recordId: 'r3',
        primaryDecision: 'INCLUDE' as const,
        repeatDecision: 'INCLUDE' as const,
        primaryCodes: [],
        repeatCodes: [],
      },
    ];

    const criteriaStats = computeRepeatRunCriteriaStats(pairs);
    expect(criteriaStats).toHaveLength(3);
    const ec1 = criteriaStats.find((c) => c.criterion === 'EC-1');
    const ec2 = criteriaStats.find((c) => c.criterion === 'EC-2');
    const ec3 = criteriaStats.find((c) => c.criterion === 'EC-3');
    expect(ec1).toBeDefined();
    expect(ec2).toBeDefined();
    expect(ec3).toBeDefined();
    expect(ec1!.agreement.matrix.total).toBe(3);
    expect(ec1!.agreement.percentAgreement).toBe(1);
    expect(ec3!.agreement.matrix.total).toBe(3);
  });
});
