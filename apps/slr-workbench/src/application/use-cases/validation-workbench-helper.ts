import type { CanonicalRecord } from '@/domain/identification/types';
import { computeEffectiveScreeningStatus, isStage2IncludedFinal } from '@/domain/screening/effective-status';
import type {
  ExclusionCode, HumanDecision, ScreeningDecision, StageResult,
} from '@/domain/screening/types';
import {
  computeBenchmarkRecall, computeBinaryAgreement, computeRepeatRunCriteriaStats,
} from '@/domain/validation/agreement-stats';
import type { PopulationCandidate } from '@/domain/validation/sampling';
import type {
  BinaryAgreementReport, BinaryDecisionPair, RepeatRunCriterionStat,
} from '@/domain/validation/types';
import type { SamplePopulationCountsDto } from './validation-dto';

export type DecisionSummaryMap = Map<
  string,
  { readonly decision: ScreeningDecision; readonly primaryCode: ExclusionCode | null }
>;

export interface StageStatusMaps {
  readonly stage1AiByRecordId: DecisionSummaryMap;
  readonly stage2AiByRecordId: DecisionSummaryMap;
  readonly stage1EffectiveByRecordId: DecisionSummaryMap;
  readonly stage2EffectiveByRecordId: DecisionSummaryMap;
  readonly candidates: PopulationCandidate[];
  readonly stage4EligibleRecordIds: ReadonlySet<string>;
  readonly populationCounts: SamplePopulationCountsDto;
}

function registerStageSummaries(
  recordId: string,
  eff: ReturnType<typeof computeEffectiveScreeningStatus>,
  aiMap: DecisionSummaryMap,
  effMap: DecisionSummaryMap
): ScreeningDecision | null {
  const aiDec = eff.latestStageResult?.decision ?? null;
  if (aiDec && eff.latestStageResult) {
    aiMap.set(recordId, {
      decision: aiDec,
      primaryCode: eff.latestStageResult.primaryCode,
    });
  }
  if (eff.effectiveDecision) {
    effMap.set(recordId, {
      decision: eff.effectiveDecision,
      primaryCode: eff.effectivePrimaryCode,
    });
  }
  return aiDec;
}

export function indexByRecord<T extends { readonly recordId: string }>(
  items: readonly T[]
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    let arr = map.get(item.recordId);
    if (!arr) {
      arr = [];
      map.set(item.recordId, arr);
    }
    arr.push(item);
  }
  return map;
}

export function buildStageStatusMaps(params: {
  readonly records: readonly CanonicalRecord[];
  readonly stage1Results: readonly StageResult[];
  readonly stage2Results: readonly StageResult[];
  readonly stage1Human: readonly HumanDecision[];
  readonly stage2Human: readonly HumanDecision[];
}): StageStatusMaps {
  const stage1AiByRecordId: DecisionSummaryMap = new Map();
  const stage2AiByRecordId: DecisionSummaryMap = new Map();
  const stage1EffectiveByRecordId: DecisionSummaryMap = new Map();
  const stage2EffectiveByRecordId: DecisionSummaryMap = new Map();
  const stage4EligibleRecordIds = new Set<string>();
  const candidates: PopulationCandidate[] = [];

  const s1Res = indexByRecord(params.stage1Results);
  const s2Res = indexByRecord(params.stage2Results);
  const s1Hum = indexByRecord(params.stage1Human);
  const s2Hum = indexByRecord(params.stage2Human);

  let canonicalRecords = 0;
  let stage1Exclusions = 0;
  let stage2Exclusions = 0;
  let stage1Included = 0;
  let stage2Included = 0;
  let stage1Screened = 0;
  let stage1HumanReviewed = 0;
  const EMPTY_ARR: never[] = [];

  for (const rec of params.records) {
    const eff1 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: s1Res.get(rec.id) ?? EMPTY_ARR,
      humanDecisions: s1Hum.get(rec.id) ?? EMPTY_ARR,
    });
    const eff2 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: s2Res.get(rec.id) ?? EMPTY_ARR,
      humanDecisions: s2Hum.get(rec.id) ?? EMPTY_ARR,
    });
    const s1Ai = registerStageSummaries(
      rec.id,
      eff1,
      stage1AiByRecordId,
      stage1EffectiveByRecordId
    );
    const s2Ai = registerStageSummaries(
      rec.id,
      eff2,
      stage2AiByRecordId,
      stage2EffectiveByRecordId
    );

    const isCanonical = rec.canonicalIntoId === null;
    if (isCanonical) {
      canonicalRecords += 1;
      if (s1Ai === 'EXCLUDE') stage1Exclusions += 1;
      if (s2Ai === 'EXCLUDE') stage2Exclusions += 1;
      if (eff1.effectiveDecision === 'INCLUDE') stage1Included += 1;
      if (eff2.effectiveDecision === 'INCLUDE') stage2Included += 1;
      if (s1Ai !== null) stage1Screened += 1;
      if (eff1.latestHumanDecision !== null) stage1HumanReviewed += 1;
      if (!rec.primaryStudyRecordId && eff1.effectiveDecision === 'INCLUDE' && isStage2IncludedFinal(eff2)) {
        stage4EligibleRecordIds.add(rec.id);
      }
    }

    candidates.push({
      recordId: rec.id,
      isCanonical,
      stage1AiDecision: s1Ai,
      stage1EffectiveDecision: eff1.effectiveDecision,
      stage2AiDecision: s2Ai,
      stage2EffectiveDecision: eff2.effectiveDecision,
      hasStage1HumanStandard: eff1.latestHumanDecision !== null,
      hasStage2HumanStandard: eff2.latestHumanDecision !== null,
    });
  }

  return {
    stage1AiByRecordId,
    stage2AiByRecordId,
    stage1EffectiveByRecordId,
    stage2EffectiveByRecordId,
    candidates,
    stage4EligibleRecordIds,
    populationCounts: {
      canonicalRecords,
      stage1Exclusions,
      stage2Exclusions,
      stage1Included,
      stage2Included,
      stage1Screened,
      stage1HumanReviewed,
    },
  };
}

export function computeAiVsHumanAgreement(
  aiByRecordId: DecisionSummaryMap,
  humanDecisions: readonly HumanDecision[]
): BinaryAgreementReport {
  const latestHuman = new Map<string, ScreeningDecision>();
  for (const h of humanDecisions) {
    if (h.decision && h.mode !== 'INTRA_RATER') {
      latestHuman.set(h.recordId, h.decision);
    }
  }
  const pairs: BinaryDecisionPair[] = [];
  for (const [recordId, humanDec] of latestHuman.entries()) {
    const ai = aiByRecordId.get(recordId);
    if (ai) {
      pairs.push({ recordId, referenceDecision: humanDec, testDecision: ai.decision });
    }
  }
  return computeBinaryAgreement(pairs);
}

export function computeIntraRaterAgreement(
  humanDecisions: readonly HumanDecision[]
): BinaryAgreementReport {
  const stdMap = new Map<string, ScreeningDecision>();
  const intraMap = new Map<string, ScreeningDecision>();
  for (const h of humanDecisions) {
    if (!h.decision) continue;
    if (h.mode === 'INTRA_RATER') intraMap.set(h.recordId, h.decision);
    else stdMap.set(h.recordId, h.decision);
  }
  const pairs: BinaryDecisionPair[] = [];
  for (const [recordId, intraDec] of intraMap.entries()) {
    const stdDec = stdMap.get(recordId);
    if (stdDec) {
      pairs.push({ recordId, referenceDecision: stdDec, testDecision: intraDec });
    }
  }
  return computeBinaryAgreement(pairs);
}

export function computeRepeatRunAgreement(
  primaryResults: readonly StageResult[],
  repeatResults: readonly StageResult[]
): {
  readonly agreement: BinaryAgreementReport;
  readonly criteriaStats: readonly RepeatRunCriterionStat[];
} {
  const latestPrimary = new Map<string, StageResult>();
  for (const r of primaryResults) {
    if (r.decision) latestPrimary.set(r.recordId, r);
  }

  const latestRepeat = new Map<string, StageResult>();
  for (const r of repeatResults) {
    if (r.decision) latestRepeat.set(r.recordId, r);
  }

  const binaryPairs: BinaryDecisionPair[] = [];
  const criteriaPairs: Array<{
    readonly recordId: string;
    readonly primaryDecision: 'INCLUDE' | 'EXCLUDE';
    readonly repeatDecision: 'INCLUDE' | 'EXCLUDE';
    readonly primaryCodes: readonly string[];
    readonly repeatCodes: readonly string[];
  }> = [];

  for (const [recordId, rep] of latestRepeat.entries()) {
    const pri = latestPrimary.get(recordId);
    if (!pri?.decision || !rep.decision) continue;

    binaryPairs.push({
      recordId,
      referenceDecision: pri.decision,
      testDecision: rep.decision,
    });

    if (
      (pri.decision === 'INCLUDE' || pri.decision === 'EXCLUDE') &&
      (rep.decision === 'INCLUDE' || rep.decision === 'EXCLUDE')
    ) {
      criteriaPairs.push({
        recordId,
        primaryDecision: pri.decision,
        repeatDecision: rep.decision,
        primaryCodes: pri.allCodes ?? (pri.primaryCode ? [pri.primaryCode] : []),
        repeatCodes: rep.allCodes ?? (rep.primaryCode ? [rep.primaryCode] : []),
      });
    }
  }

  return {
    agreement: computeBinaryAgreement(binaryPairs),
    criteriaStats: computeRepeatRunCriteriaStats(criteriaPairs),
  };
}

export {
  buildSelectedSampleDetails,
  buildV1ComparisonForStage,
} from './validation-sample-helper';

export { computeBenchmarkRecall };
