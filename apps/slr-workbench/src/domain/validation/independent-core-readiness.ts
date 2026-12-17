import {
  computeEffectiveScreeningStatus,
  isStage1ExcludedFinal,
  isStage2ExcludedFinal,
  isStage2IncludedFinal,
} from '../screening/effective-status';
import type { HumanDecision, StageResult } from '../screening/types';
import {
  D38_EXCLUDED_RECORD_ID_SUFFIXES,
  matchesExcludedIdSuffix,
} from './independent-core-pool';
import type { IndependentCorePoolReadiness } from './independent-core-types';

export type D38RetrievalReadinessStatus = 'RETRIEVED' | 'NOT_RETRIEVED' | 'AWAITING_RETRIEVAL';

export interface ComputeD38PoolReadinessInput {
  readonly qualifyingArmRecordIds: ReadonlySet<string>;
  readonly stage1ResultsByRecord: ReadonlyMap<string, readonly StageResult[]>;
  readonly stage1HumanByRecord: ReadonlyMap<string, readonly HumanDecision[]>;
  readonly stage2ResultsByRecord: ReadonlyMap<string, readonly StageResult[]>;
  readonly stage2HumanByRecord: ReadonlyMap<string, readonly HumanDecision[]>;
  readonly retrievalStatusByRecord: ReadonlyMap<string, D38RetrievalReadinessStatus>;
  readonly eligibleFileRecordIds: ReadonlySet<string>;
  readonly aiStage4CodedRecordIds: ReadonlySet<string>;
  readonly pilotRecordIds: ReadonlySet<string>;
  readonly supersededSampleMemberIds: ReadonlySet<string>;
  readonly exposedBeforeCutoffIds: ReadonlySet<string>;
  readonly excludedIdSuffixes?: readonly string[];
}

export function computeD38PoolReadiness(input: ComputeD38PoolReadinessInput): {
  readonly eligibleRecordIds: readonly string[];
  readonly readiness: IndependentCorePoolReadiness;
} {
  const emptyResults: readonly StageResult[] = [];
  const emptyHumans: readonly HumanDecision[] = [];
  const suffixes = input.excludedIdSuffixes ?? D38_EXCLUDED_RECORD_ID_SUFFIXES;
  const eligibleRecordIds: string[] = [];

  let awaitingStage1Count = 0;
  let awaitingRetrievalCount = 0;
  let awaitingStage2Count = 0;
  let notAssessedStage2Count = 0;
  let includesWithoutEligiblePdfCount = 0;
  let includesWithoutAiStage4Count = 0;
  let excludedExposedBeforeCutoffCount = 0;
  let excludedSupersededMemberCount = 0;
  let excludedPilotCount = 0;
  let excludedOutOfScopeIdCount = 0;

  for (const recordId of input.qualifyingArmRecordIds) {
    const s1 = computeEffectiveScreeningStatus({
      recordId,
      stageResults: input.stage1ResultsByRecord.get(recordId) ?? emptyResults,
      humanDecisions: input.stage1HumanByRecord.get(recordId) ?? emptyHumans,
    });
    if (s1.effectiveDecision !== 'INCLUDE') {
      if (!isStage1ExcludedFinal(s1)) {
        awaitingStage1Count += 1;
      }
      continue;
    }

    const s2 = computeEffectiveScreeningStatus({
      recordId,
      stageResults: input.stage2ResultsByRecord.get(recordId) ?? emptyResults,
      humanDecisions: input.stage2HumanByRecord.get(recordId) ?? emptyHumans,
    });
    if (isStage2IncludedFinal(s2)) {
      if (input.pilotRecordIds.has(recordId)) {
        excludedPilotCount += 1;
        continue;
      }
      if (input.supersededSampleMemberIds.has(recordId)) {
        excludedSupersededMemberCount += 1;
        continue;
      }
      if (input.exposedBeforeCutoffIds.has(recordId)) {
        excludedExposedBeforeCutoffCount += 1;
        continue;
      }
      if (matchesExcludedIdSuffix(recordId, suffixes)) {
        excludedOutOfScopeIdCount += 1;
        continue;
      }
      eligibleRecordIds.push(recordId);
      if (!input.eligibleFileRecordIds.has(recordId)) {
        includesWithoutEligiblePdfCount += 1;
      }
      if (!input.aiStage4CodedRecordIds.has(recordId)) {
        includesWithoutAiStage4Count += 1;
      }
      continue;
    }

    if (isStage2ExcludedFinal(s2)) {
      continue;
    }
    if (s2.source === 'AI' && s2.outcomeStatus === 'NOT_ASSESSED') {
      notAssessedStage2Count += 1;
      continue;
    }

    const ret = input.retrievalStatusByRecord.get(recordId) ?? 'AWAITING_RETRIEVAL';
    if (ret === 'NOT_RETRIEVED') {
      continue;
    }
    if (ret === 'RETRIEVED') {
      awaitingStage2Count += 1;
    } else {
      awaitingRetrievalCount += 1;
    }
  }

  eligibleRecordIds.sort();
  const totalAwaitingCount =
    awaitingStage1Count +
    awaitingRetrievalCount +
    awaitingStage2Count +
    notAssessedStage2Count;
  const hasAwaitingWork = totalAwaitingCount > 0;

  return {
    eligibleRecordIds,
    readiness: {
      poolScope: 'OTHER_METHODS_ONLY',
      totalOtherMethodsCanonical: input.qualifyingArmRecordIds.size,
      eligiblePoolCount: eligibleRecordIds.length,
      awaitingStage1Count,
      awaitingRetrievalCount,
      awaitingStage2Count,
      notAssessedStage2Count,
      includesWithoutEligiblePdfCount,
      includesWithoutAiStage4Count,
      excludedExposedBeforeCutoffCount,
      excludedSupersededMemberCount,
      excludedPilotCount,
      excludedOutOfScopeIdCount,
      totalAwaitingCount,
      hasAwaitingWork,
      isReadyToFreeze: !hasAwaitingWork && eligibleRecordIds.length > 0,
    },
  };
}
