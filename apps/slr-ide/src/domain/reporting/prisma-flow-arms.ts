import type { ComputePrismaFlowInput } from './types';
import { computeOtherMethodsIdentificationDiff } from './prisma-helpers';
import {
  computeNotRetrievedReasonsDiff,
  hasPrismaReconciliationDiscrepancy,
  isAwaitingRetrievalEvent,
  isNotRetrievedEvent,
  mapNotRetrievedReasons,
} from './prisma-not-retrieved';
import { summarizeDatabaseStage1, summarizeOtherStage1, summarizeStage2Arm } from './prisma-stage-counts';
import { computePerArmIncludedSummary } from './prisma-study-grouping';

export function computePrismaArmsAndIncluded(input: ComputePrismaFlowInput) {
  const dbHitsReported = input.databaseSearches.reduce((sum, s) => sum + s.hitsReported, 0);
  const dbIdentified = input.databaseRecordsIdentified;
  const dbDupes = input.databaseDuplicatesRemoved;
  const dbScreened = Math.max(0, dbIdentified - dbDupes);

  const dbS1 = summarizeDatabaseStage1(input.stage1Decisions.filter((d) => !d.isOtherMethods), input.protocolCriteria);
  const awaitingS1 = input.awaitingCounts?.stage1Screening ?? (dbS1.stage1AwaitingHuman + dbS1.stage1NotYetScreened);

  const sought = dbS1.includes.length;
  const dbRetrieval = input.retrievalEvents.filter((r) => !r.isOtherMethods);
  const dbNotRetrievedEvents = dbRetrieval.filter(isNotRetrievedEvent);
  const notRetrievedCount = dbNotRetrievedEvents.length;
  const notRetBreakdown = mapNotRetrievedReasons(dbNotRetrievedEvents);
  const awaitingRetrieval = input.awaitingCounts?.retrieval ?? dbRetrieval.filter(isAwaitingRetrievalEvent).length;

  const dbS2 = summarizeStage2Arm(input.stage2Decisions.filter((d) => !d.isOtherMethods), input.protocolCriteria);
  const awaitingS2 = input.awaitingCounts?.stage2Assessment ?? dbS2.awaitingS2;
  const dbIncludedRecordIds = dbS2.includes.map((d) => d.recordId);

  const otherIdentified = input.otherMethodsRecordsIdentified;
  const otherDupes = input.otherMethodsDuplicatesRemoved;
  const otherS1 = summarizeOtherStage1(input.stage1Decisions.filter((d) => d.isOtherMethods), input.protocolCriteria);
  const otherSought = otherS1.included;

  const otherRetrieval = input.retrievalEvents.filter((r) => r.isOtherMethods);
  const otherNotRetEvents = otherRetrieval.filter(isNotRetrievedEvent);
  const otherNotRet = otherNotRetEvents.length;
  const otherNotRetReasons = mapNotRetrievedReasons(otherNotRetEvents);

  const otherS2 = summarizeStage2Arm(input.stage2Decisions.filter((d) => d.isOtherMethods), input.protocolCriteria);
  const otherIncludedRecordIds = otherS2.includes.map((d) => d.recordId);

  const includedSummary = computePerArmIncludedSummary({
    dbIncludedRecordIds,
    otherIncludedRecordIds,
    finalIncludedRecordIds: input.finalIncludedRecordIds,
    studyGroupingMap: input.studyGroupingMap,
  });

  return {
    dbHitsReported, dbIdentified, dbDupes, dbScreened, dbS1, awaitingS1,
    sought, notRetrievedCount, notRetBreakdown, awaitingRetrieval,
    dbS2, awaitingS2, dbIncludedRecordIds,
    otherIdentified, otherDupes, otherS1, otherSought,
    otherRetrieval, otherNotRet, otherNotRetReasons, otherS2, otherIncludedRecordIds,
    includedSummary,
  };
}

export function computePrismaQaBandCounts(
  stage3Decisions: ComputePrismaFlowInput['stage3Decisions'],
  studyGroupingMap: ComputePrismaFlowInput['studyGroupingMap'],
  totalStudiesIncluded: number
) {
  let high = 0;
  let moderate = 0;
  let low = 0;
  for (const s3 of stage3Decisions) {
    if (s3.outcomeStatus === 'NOT_ASSESSED' || studyGroupingMap?.has(s3.recordId)) continue;
    if (s3.qaBand === 'HIGH') high++;
    else if (s3.qaBand === 'MODERATE') moderate++;
    else if (s3.qaBand === 'LOW') low++;
  }
  const unassessed = Math.max(0, totalStudiesIncluded - (high + moderate + low));
  return { high, moderate, low, unassessed };
}

export function computePrismaReconciliation(
  input: ComputePrismaFlowInput,
  arms: ReturnType<typeof computePrismaArmsAndIncluded>
) {
  const otherAwaitingS1 = arms.otherS1.awaitingS1;
  const otherAwaitingRet = arms.otherRetrieval.filter(isAwaitingRetrievalEvent).length;
  const otherAwaitingS2 = arms.otherS2.awaitingS2;
  const otherAwaiting = input.awaitingCounts?.otherAwaiting ?? otherAwaitingS1 + otherAwaitingRet + otherAwaitingS2;
  const totalAwaiting = input.awaitingCounts?.totalAwaiting ?? arms.awaitingS1 + arms.awaitingRetrieval + arms.awaitingS2 + otherAwaiting;

  const screenDiff = arms.dbScreened - (arms.dbS1.stage1Included + arms.dbS1.stage1Excluded + arms.awaitingS1);
  const retDiff = arms.sought - (arms.dbS2.assessed + arms.notRetrievedCount + arms.awaitingRetrieval + arms.awaitingS2);
  const eligDiff = arms.dbS2.assessed - (arms.dbIncludedRecordIds.length + arms.dbS2.excluded);
  const notRetrievedReasonsDiff = computeNotRetrievedReasonsDiff(arms.notRetrievedCount, arms.notRetBreakdown);

  const otherAutoRemoved = input.otherMethodsAutomationRemoved ?? 0; // invariant-ok: optional PRISMA field
  const otherOtherRemoved = input.otherMethodsOtherRemoved ?? 0; // invariant-ok: optional PRISMA field
  const otherIdentCheck = computeOtherMethodsIdentificationDiff({
    identified: arms.otherIdentified,
    automationRemoved: otherAutoRemoved,
    otherRemoved: otherOtherRemoved,
    duplicatesRemoved: arms.otherDupes,
    breakdown: input.otherMethodsBreakdown,
    actualUniqueRecords: input.otherMethodsUniqueRecords,
  });
  const otherIdentificationDiff = otherIdentCheck.diff;
  const otherStage1Screened = arms.otherS1.screened;
  const otherScreenDiff = otherIdentCheck.expectedUnique - (otherStage1Screened + otherAwaitingS1);
  const otherRetDiff = arms.otherSought - (arms.otherS2.assessed + arms.otherNotRet + otherAwaitingRet + otherAwaitingS2);
  const otherNotRetrievedReasonsDiff = computeNotRetrievedReasonsDiff(arms.otherNotRet, arms.otherNotRetReasons);
  const otherEligDiff = arms.otherS2.assessed - (arms.otherIncludedRecordIds.length + arms.otherS2.excluded);

  const reconciliationDiffs = {
    databaseScreeningDiff: screenDiff,
    retrievalDiff: retDiff,
    eligibilityDiff: eligDiff,
    notRetrievedReasonsDiff,
    otherIdentificationDiff,
    otherScreeningDiff: otherScreenDiff,
    otherRetrievalDiff: otherRetDiff,
    otherNotRetrievedReasonsDiff,
    otherEligibilityDiff: otherEligDiff,
    includedTotalDiff: arms.includedSummary.includedTotalDiff,
    includedStudiesSumDiff: arms.includedSummary.includedStudiesSumDiff,
    databaseIncludedReportsDiff: arms.includedSummary.databaseIncludedReportsDiff,
    otherIncludedReportsDiff: arms.includedSummary.otherIncludedReportsDiff,
  };
  const hasDiscrepancy = hasPrismaReconciliationDiscrepancy(reconciliationDiffs);

  let status: string;
  let isConsistent = false;
  if (hasDiscrepancy) {
    status = otherIdentificationDiff !== 0
      ? `Discrepancy: other-methods identification arithmetic does not close (diff = ${otherIdentificationDiff})`
      : arms.includedSummary.includedStudiesSumDiff !== 0 ||
          arms.includedSummary.databaseIncludedReportsDiff !== 0 ||
          arms.includedSummary.otherIncludedReportsDiff !== 0
        ? 'Discrepancy: included studies and reports counts do not reconcile'
        : 'Discrepancy detected in stage counts';
  } else if (input.hasMultipleProtocolVersions) {
    status = 'Discrepancy: runs refer to multiple protocol versions';
  } else if (totalAwaiting > 0) {
    status = `Incomplete (${totalAwaiting} awaiting)${input.hasNoFrozenProtocolVersion ? ' · No frozen protocol version' : ''}`;
  } else {
    status = input.hasNoFrozenProtocolVersion ? 'Consistent (No frozen protocol version)' : 'Consistent';
    isConsistent = true;
  }

  return {
    totalAwaiting,
    otherIdentCheck,
    otherStage1Screened,
    reconciliation: { isConsistent, status, totalAwaiting, ...reconciliationDiffs },
  };
}
