import { aggregateAnyCodeExclusionReasons, aggregateExclusionReasons } from './prisma-helpers';
import type {
  ComputePrismaFlowInput,
  PrismaExclusionReasonCount,
  RmnDimensionCounts,
  RmnTriplet,
} from './types';

type Stage1DecisionItem = ComputePrismaFlowInput['stage1Decisions'][number];
type Stage2DecisionItem = ComputePrismaFlowInput['stage2Decisions'][number];
type ProtocolCriteria = ComputePrismaFlowInput['protocolCriteria'];

const ZERO_TRIPLET: RmnTriplet = { R: 0, M: 0, N: 0 };

/**
 * Summarizes Stage 1 screening decisions for the database identification arm.
 */
export function summarizeDatabaseStage1(
  dbS1: ReadonlyArray<Stage1DecisionItem>,
  protocolCriteria: ProtocolCriteria
) {
  const dbS1Includes: Stage1DecisionItem[] = [];
  const dbS1Excludes: Stage1DecisionItem[] = [];
  let stage1Included = 0;
  let stage1Excluded = 0;
  let stage1AwaitingHuman = 0;
  let stage1NotYetScreened = 0;
  let stage1ModelOnly = 0;
  let stage1HumanReviewed = 0;
  let stage1HumanOverridden = 0;

  for (const d of dbS1) {
    const isNotAssessed = d.outcomeStatus === 'NOT_ASSESSED';
    if (!isNotAssessed && d.decision === 'INCLUDE' && (d.source === 'HUMAN' || d.needsHuman !== true)) {
      stage1Included++;
      dbS1Includes.push(d);
    } else if (!isNotAssessed && d.decision === 'EXCLUDE' && (d.source === 'HUMAN' || d.needsHuman !== true)) {
      stage1Excluded++;
      dbS1Excludes.push(d);
    }
    if (d.source !== 'HUMAN' && (d.needsHuman === true || isNotAssessed)) stage1AwaitingHuman++;
    if (!isNotAssessed && (d.source === 'UNSCREENED' || (d.decision === null && !d.needsHuman))) stage1NotYetScreened++;
    if (!isNotAssessed && d.source === 'AI' && !d.needsHuman) stage1ModelOnly++;
    if (d.source === 'HUMAN') stage1HumanReviewed++;
    if (d.isModelOverridden) stage1HumanOverridden++;
  }

  return {
    includes: dbS1Includes,
    excludes: dbS1Excludes,
    stage1Screened: stage1Included + stage1Excluded + stage1AwaitingHuman,
    stage1Included,
    stage1Excluded,
    stage1AwaitingHuman,
    stage1NotYetScreened,
    stage1ModelOnly,
    stage1HumanReviewed,
    stage1HumanOverridden,
    reasons: aggregateExclusionReasons(dbS1Excludes, protocolCriteria),
  };
}

/**
 * Summarizes Stage 1 screening decisions for the other-methods identification arm.
 */
export function summarizeOtherStage1(
  otherS1: ReadonlyArray<Stage1DecisionItem>,
  protocolCriteria: ProtocolCriteria
) {
  const includes = otherS1.filter((d) => d.outcomeStatus !== 'NOT_ASSESSED' && d.decision === 'INCLUDE');
  const excludes = otherS1.filter((d) => d.outcomeStatus !== 'NOT_ASSESSED' && d.decision === 'EXCLUDE');
  const screenedItems = [...includes, ...excludes];

  let awaitingHumanDecision = 0;
  let notYetScreened = 0;
  let humanOverridden = 0;

  for (const d of otherS1) {
    const isNotAssessed = d.outcomeStatus === 'NOT_ASSESSED';
    if (d.source !== 'HUMAN' && (d.needsHuman === true || isNotAssessed)) awaitingHumanDecision++;
    if (!isNotAssessed && (d.source === 'UNSCREENED' || (d.decision === null && !d.needsHuman))) notYetScreened++;
    if (d.isModelOverridden) humanOverridden++;
  }

  return {
    includes,
    excludes,
    screened: screenedItems.length,
    included: includes.length,
    excluded: excludes.length,
    awaitingS1: otherS1.filter((d) => d.outcomeStatus === 'NOT_ASSESSED' || d.decision === null).length,
    awaitingHumanDecision,
    notYetScreened,
    modelOnly: screenedItems.filter((d) => d.source === 'AI').length,
    humanReviewed: screenedItems.filter((d) => d.source === 'HUMAN').length,
    humanOverridden,
    reasons: aggregateExclusionReasons(excludes, protocolCriteria),
  };
}

/**
 * Summarizes Stage 2 full-text eligibility decisions and model/human breakdowns for one arm.
 */
export function summarizeStage2Arm(
  armS2: ReadonlyArray<Stage2DecisionItem>,
  protocolCriteria: ProtocolCriteria
): {
  readonly includes: Stage2DecisionItem[];
  readonly excludes: Stage2DecisionItem[];
  readonly assessed: number;
  readonly excluded: number;
  readonly awaitingS2: number;
  readonly primaryReasons: PrismaExclusionReasonCount[];
  readonly anyCodeReasons: PrismaExclusionReasonCount[];
  readonly modelOnly: number;
  readonly humanReviewed: number;
  readonly humanOverridden: number;
} {
  const isS2Included = (d: Stage2DecisionItem) => d.outcomeStatus !== 'NOT_ASSESSED' && d.decision === 'INCLUDE';
  const isS2Excluded = (d: Stage2DecisionItem) =>
    d.outcomeStatus !== 'NOT_ASSESSED' && d.decision === 'EXCLUDE' && !d.needsHuman;

  const includes = armS2.filter(isS2Included);
  const excludes = armS2.filter(isS2Excluded);
  const assessedItems = [...includes, ...excludes];

  return {
    includes,
    excludes,
    assessed: assessedItems.length,
    excluded: excludes.length,
    awaitingS2: armS2.filter((d) => !isS2Included(d) && !isS2Excluded(d)).length,
    primaryReasons: aggregateExclusionReasons(excludes, protocolCriteria),
    anyCodeReasons: aggregateAnyCodeExclusionReasons(excludes, protocolCriteria),
    modelOnly: assessedItems.filter((d) => d.source === 'AI' && !d.needsHuman).length,
    humanReviewed: assessedItems.filter((d) => d.source === 'HUMAN').length,
    humanOverridden: assessedItems.filter((d) => d.source === 'HUMAN' && d.isModelOverridden === true).length,
  };
}

/**
 * Normalizes 6-dimension R/M/N counts, falling back to legacy rmnLatencyCounts when absent.
 */
export function resolveRmnDimensionCounts(
  rmnDimensionCounts?: RmnDimensionCounts,
  rmnLatencyCounts?: RmnTriplet
): RmnDimensionCounts {
  if (rmnDimensionCounts) return rmnDimensionCounts;
  return {
    LATENCY: rmnLatencyCounts ?? ZERO_TRIPLET,
    MEMORY: ZERO_TRIPLET,
    ENERGY: ZERO_TRIPLET,
    THERMAL: ZERO_TRIPLET,
    NETWORK: ZERO_TRIPLET,
    COMPUTE_UTIL: ZERO_TRIPLET,
  };
}
