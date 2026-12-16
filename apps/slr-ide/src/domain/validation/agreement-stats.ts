import type {
  BinaryAgreementReport,
  BinaryDecisionPair,
  ConfusionMatrix,
  DisagreementLabel,
  ExclusionAuditReport,
  RepeatRunCriterionStat,
  SampleMemberRecord,
  SampleRecord,
  V1ComparisonItem,
  V1ComparisonReport,
} from './types';
import { computeBenchmarkRecall } from './benchmark-recall';
import {
  computeClopperPearsonExactUpper95,
  computeKappaBootstrapCi95,
  computeRepeatRunCriteriaStats as computeCriteriaStatsInternal,
  computeWilsonCi95,
  round4,
} from './agreement-intervals';

export {
  computeBenchmarkRecall,
  computeClopperPearsonExactUpper95,
  computeKappaBootstrapCi95,
  computeWilsonCi95,
  round4,
};

export function buildConfusionMatrix(
  pairs: readonly BinaryDecisionPair[]
): ConfusionMatrix {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const pair of pairs) {
    if (pair.referenceDecision === 'INCLUDE') {
      if (pair.testDecision === 'INCLUDE') tp += 1;
      else fn += 1;
    } else {
      if (pair.testDecision === 'INCLUDE') fp += 1;
      else tn += 1;
    }
  }
  return { tp, fp, tn, fn, total: pairs.length };
}

function computeChanceCorrectedStat(
  po: number,
  pe: number
): number | null {
  const denom = 1 - pe;
  if (denom <= 1e-12) {
    return null;
  }
  return round4((po - pe) / denom);
}

export function computeRepeatRunCriteriaStats(
  pairs: ReadonlyArray<{
    readonly recordId: string;
    readonly primaryDecision: 'INCLUDE' | 'EXCLUDE';
    readonly repeatDecision: 'INCLUDE' | 'EXCLUDE';
    readonly primaryCodes: readonly string[];
    readonly repeatCodes: readonly string[];
  }>
): readonly RepeatRunCriterionStat[] {
  return computeCriteriaStatsInternal(pairs, computeBinaryAgreement);
}

export function computeBinaryAgreement(
  pairs: readonly BinaryDecisionPair[]
): BinaryAgreementReport {
  const matrix = buildConfusionMatrix(pairs);
  if (matrix.total === 0) {
    const emptyCi = { lower: 0, upper: 0 };
    return {
      matrix, percentAgreement: 0, percentAgreementCi95: emptyCi,
      cohensKappa: 0, cohensKappaCi95: emptyCi, pabak: 0, gwetsAc1: 0,
      sensitivityRecall: 0, sensitivityRecallCi95: emptyCi,
      specificity: 0, precisionPpv: 0, npv: 0, f1Score: 0,
    };
  }
  const { tp, fp, tn, fn, total } = matrix;
  const agreed = tp + tn;
  const po = agreed / total;
  const pRefInc = (tp + fn) / total;
  const pRefExc = (fp + tn) / total;
  const pTestInc = (tp + fp) / total;
  const pTestExc = (fn + tn) / total;
  const peKappa = pRefInc * pTestInc + pRefExc * pTestExc;
  const pi1 = (pRefInc + pTestInc) / 2;
  const peAc1 = 2 * pi1 * (1 - pi1);

  const sensitivityRecall = tp + fn > 0 ? round4(tp / (tp + fn)) : 0;
  const specificity = tn + fp > 0 ? round4(tn / (tn + fp)) : 0;
  const precisionPpv = tp + fp > 0 ? round4(tp / (tp + fp)) : 0;
  const npv = tn + fn > 0 ? round4(tn / (tn + fn)) : 0;
  const f1Denom = 2 * tp + fp + fn;
  const f1Score = f1Denom > 0 ? round4((2 * tp) / f1Denom) : 0;

  return {
    matrix,
    percentAgreement: round4(po),
    percentAgreementCi95: computeWilsonCi95(agreed, total),
    cohensKappa: computeChanceCorrectedStat(po, peKappa),
    cohensKappaCi95: computeKappaBootstrapCi95(pairs),
    pabak: round4(2 * po - 1),
    gwetsAc1: computeChanceCorrectedStat(po, peAc1),
    sensitivityRecall,
    sensitivityRecallCi95: computeWilsonCi95(tp, tp + fn),
    specificity,
    precisionPpv,
    npv,
    f1Score,
  };
}

export function computeExclusionAuditReport(input: {
  readonly sample: SampleRecord;
  readonly members: readonly SampleMemberRecord[];
  readonly blindDecisionsByRecordId: ReadonlyMap<string, 'INCLUDE' | 'EXCLUDE'>;
}): ExclusionAuditReport {
  let falseNegativeCount = 0;
  let trueNegativeCount = 0;
  const falseNegativeRecordIds: string[] = [];

  for (const member of input.members) {
    const dec = input.blindDecisionsByRecordId.get(member.recordId);
    if (dec === 'INCLUDE') {
      falseNegativeCount += 1;
      falseNegativeRecordIds.push(member.recordId);
    } else if (dec === 'EXCLUDE') {
      trueNegativeCount += 1;
    }
  }

  const completedCount = falseNegativeCount + trueNegativeCount;
  const pendingCount = Math.max(0, input.members.length - completedCount);
  const estimatedFnRate =
    completedCount > 0 ? round4(falseNegativeCount / completedCount) : 0;

  return {
    sampleId: input.sample.id,
    seed: input.sample.seed,
    targetSize: input.sample.targetSize,
    completedCount,
    pendingCount,
    isComplete: input.members.length > 0 && pendingCount === 0,
    falseNegativeCount,
    trueNegativeCount,
    estimatedFnRate,
    estimatedFnRateCi95: computeWilsonCi95(falseNegativeCount, completedCount),
    exactUpper95: computeClopperPearsonExactUpper95(falseNegativeCount, completedCount),
    falseNegativeRecordIds,
  };
}

export function computeV1ComparisonReport(input: {
  readonly stage: 'STAGE_1' | 'STAGE_2';
  readonly referenceItems: ReadonlyArray<{
    readonly recordId: string;
    readonly title: string;
    readonly v1Decision: 'INCLUDE' | 'EXCLUDE';
    readonly v1ExclusionCode: string | null;
    readonly disagreementLabel: DisagreementLabel | null;
    readonly notes: string;
  }>;
  readonly v2DecisionsByRecordId: ReadonlyMap<
    string,
    { readonly decision: 'INCLUDE' | 'EXCLUDE'; readonly primaryCode: string | null }
  >;
}): V1ComparisonReport {
  const pairs: BinaryDecisionPair[] = [];
  const items: V1ComparisonItem[] = [];
  const disagreementCounts: Record<DisagreementLabel, number> = {
    PROMPT_ERROR: 0,
    INTENDED_D1_D5: 0,
    V1_ERROR: 0,
    UNCLASSIFIED: 0,
  };

  for (const ref of input.referenceItems) {
    const v2 = input.v2DecisionsByRecordId.get(ref.recordId);
    if (!v2) {
      continue;
    }
    const isAgreement = ref.v1Decision === v2.decision;
    pairs.push({
      recordId: ref.recordId,
      referenceDecision: ref.v1Decision,
      testDecision: v2.decision,
    });
    const label: DisagreementLabel | null = !isAgreement
      ? (ref.disagreementLabel ?? 'UNCLASSIFIED')
      : null;
    if (label) {
      disagreementCounts[label] += 1;
    }
    items.push({
      recordId: ref.recordId,
      title: ref.title,
      stage: input.stage,
      v1Decision: ref.v1Decision,
      v1ExclusionCode: ref.v1ExclusionCode,
      v2Decision: v2.decision,
      v2PrimaryCode: v2.primaryCode,
      isAgreement,
      disagreementLabel: label,
      notes: ref.notes,
    });
  }

  return {
    stage: input.stage,
    agreement: computeBinaryAgreement(pairs),
    disagreementCounts,
    items,
  };
}
