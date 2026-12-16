import type {
  BinaryAgreementReport,
  BinaryDecisionPair,
  ConfidenceInterval95,
  RepeatRunCriterionStat,
} from './types';
import { createMulberry32Prng, hashSeedToUint32 } from './sampling';

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function computeWilsonCi95(
  successes: number,
  total: number
): ConfidenceInterval95 {
  if (total <= 0) {
    return { lower: 0, upper: 0 };
  }
  const k = Math.max(0, Math.min(total, successes));
  const z = 1.959963984540054;
  const z2 = z * z;
  const p = k / total;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const varianceTerm = (p * (1 - p) + z2 / (4 * total)) / total;
  const halfWidth = (z * Math.sqrt(Math.max(0, varianceTerm))) / denom;
  return {
    lower: Math.max(0, round4(center - halfWidth)),
    upper: Math.min(1, round4(center + halfWidth)),
  };
}

export function computeClopperPearsonExactUpper95(
  k: number,
  n: number
): number {
  if (n <= 0) return 0;
  if (k >= n) return 1;
  if (k <= 0) return round4(1 - Math.pow(0.05, 1 / n));

  let low = 0;
  let high = 1;
  for (let iter = 0; iter < 60; iter += 1) {
    const mid = (low + high) / 2;
    let term = Math.pow(1 - mid, n);
    let sum = term;
    for (let j = 1; j <= k; j += 1) {
      term = term * ((n - j + 1) / j) * (mid / (1 - mid));
      sum += term;
    }
    if (sum > 0.05) low = mid;
    else high = mid;
  }
  return round4((low + high) / 2);
}

export function computeKappaBootstrapCi95(
  pairs: readonly BinaryDecisionPair[],
  iterations = 1000,
  seed = 'slr-kappa-bootstrap'
): ConfidenceInterval95 | null {
  if (pairs.length === 0) return null;
  const rng = createMulberry32Prng(hashSeedToUint32(seed));
  const n = pairs.length;
  const kappas: number[] = [];

  for (let b = 0; b < iterations; b += 1) {
    let tp = 0;
    let fp = 0;
    let tn = 0;
    let fn = 0;
    for (let i = 0; i < n; i += 1) {
      const idx = Math.floor(rng() * n);
      const pair = pairs[idx]!;
      if (pair.referenceDecision === 'INCLUDE') {
        if (pair.testDecision === 'INCLUDE') tp += 1;
        else fn += 1;
      } else {
        if (pair.testDecision === 'INCLUDE') fp += 1;
        else tn += 1;
      }
    }
    const agreed = tp + tn;
    const po = agreed / n;
    const pRefInc = (tp + fn) / n;
    const pRefExc = (fp + tn) / n;
    const pTestInc = (tp + fp) / n;
    const pTestExc = (fn + tn) / n;
    const pe = pRefInc * pTestInc + pRefExc * pTestExc;
    const denom = 1 - pe;
    if (denom <= 1e-12) {
      kappas.push(1);
    } else {
      kappas.push(round4((po - pe) / denom));
    }
  }

  kappas.sort((a, b) => a - b);
  const lowerIdx = Math.floor(iterations * 0.025);
  const upperIdx = Math.floor(iterations * 0.975);
  const lowerVal = kappas[lowerIdx] as number;
  const upperVal = kappas[upperIdx] as number;
  return {
    lower: round4(Math.max(-1, Math.min(1, lowerVal))),
    upper: round4(Math.max(-1, Math.min(1, upperVal))),
  };
}

export function computeRepeatRunCriteriaStats(
  pairs: ReadonlyArray<{
    readonly recordId: string;
    readonly primaryDecision: 'INCLUDE' | 'EXCLUDE';
    readonly repeatDecision: 'INCLUDE' | 'EXCLUDE';
    readonly primaryCodes: readonly string[];
    readonly repeatCodes: readonly string[];
  }>,
  computeBinaryAgreementFn: (pairs: readonly BinaryDecisionPair[]) => BinaryAgreementReport
): readonly RepeatRunCriterionStat[] {
  const criteria = ['EC-1', 'EC-2', 'EC-3'] as const;
  return criteria.map((c) => {
    const critPairs: BinaryDecisionPair[] = pairs.map((p) => ({
      recordId: p.recordId,
      referenceDecision: p.primaryCodes.includes(c) ? 'EXCLUDE' : 'INCLUDE',
      testDecision: p.repeatCodes.includes(c) ? 'EXCLUDE' : 'INCLUDE',
    }));
    return {
      criterion: c,
      agreement: computeBinaryAgreementFn(critPairs),
    };
  });
}
