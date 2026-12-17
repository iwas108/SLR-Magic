import type { ComputePrismaFlowInput, Prisma2020FlowMetrics } from './types';
import { resolveRmnDimensionCounts } from './prisma-stage-counts';
import {
  computePrismaArmsAndIncluded,
  computePrismaQaBandCounts,
  computePrismaReconciliation,
} from './prisma-flow-arms';

export type { ComputePrismaFlowInput };

export function computePrisma2020Flow(input: ComputePrismaFlowInput): Prisma2020FlowMetrics {
  const arms = computePrismaArmsAndIncluded(input);
  const qaBandCounts = computePrismaQaBandCounts(
    input.stage3Decisions,
    input.studyGroupingMap,
    arms.includedSummary.totalStudiesIncluded
  );
  const rec = computePrismaReconciliation(input, arms);

  const explicitDbNames = input.databaseSearches.map((s) => s.sourceDb).filter(Boolean);
  const distinctDatabases = explicitDbNames.length > 0 ? new Set(explicitDbNames).size : input.databaseSearches.length;
  const rmnDimensionCounts = resolveRmnDimensionCounts(input.rmnDimensionCounts, input.rmnLatencyCounts);

  return {
    projectName: input.projectName,
    searchDateSummary: input.searchDateSummary,
    databasesSearchedCount: distinctDatabases,
    databaseHitsReported: arms.dbHitsReported,
    databaseTotalIdentified: arms.dbHitsReported > 0 ? arms.dbHitsReported : arms.dbIdentified,
    databaseRecordsAfterPreRemoval: arms.dbIdentified,
    databaseRecordsIdentified: arms.dbIdentified,
    databaseDuplicatesRemoved: arms.dbDupes,
    databaseRecordsScreened: arms.dbScreened,
    databaseBreakdown: input.databaseBreakdown,
    databaseAutomationRemoved: input.databaseAutomationRemoved,
    databaseAutomationBreakdown: input.databaseAutomationBreakdown,
    databaseOtherRemoved: input.databaseOtherRemoved,

    otherMethodsRecordsIdentified: arms.otherIdentified,
    otherMethodsDuplicatesRemoved: arms.otherDupes,
    otherMethodsUniqueRecords: rec.otherIdentCheck.uniqueRecords,
    otherMethodsBreakdown: input.otherMethodsBreakdown,
    otherMethodsAutomationRemoved: input.otherMethodsAutomationRemoved,
    otherMethodsAutomationReason: input.otherMethodsAutomationReason,
    otherMethodsOtherRemoved: input.otherMethodsOtherRemoved,
    otherMethodsReportsSought: arms.otherSought,
    otherMethodsReportsNotRetrieved: arms.otherNotRet,
    otherMethodsNotRetrievedReasons: arms.otherNotRetReasons,
    otherMethodsReportsAssessed: arms.otherS2.assessed,
    otherMethodsReportsExcluded: arms.otherS2.excluded,
    otherMethodsExclusionReasons: arms.otherS2.primaryReasons,
    otherMethodsStage2AnyCodeExclusionReasons: arms.otherS2.anyCodeReasons,
    otherStage2ModelOnly: arms.otherS2.modelOnly,
    otherStage2HumanReviewed: arms.otherS2.humanReviewed,
    otherStage2HumanOverridden: arms.otherS2.humanOverridden,
    otherMethodsStudiesIncluded: arms.includedSummary.otherMethodsStudiesIncluded,
    otherMethodsReportsOfIncludedStudies: arms.includedSummary.otherMethodsReportsOfIncludedStudies,
    otherMethodsAdditionalReports: arms.includedSummary.otherMethodsAdditionalReports,
    otherStage1Screened: rec.otherStage1Screened,
    otherStage1Included: arms.otherS1.included,
    otherStage1Excluded: arms.otherS1.excluded,
    otherStage1AwaitingHumanDecision: arms.otherS1.awaitingHumanDecision,
    otherStage1NotYetScreened: arms.otherS1.notYetScreened,
    otherStage1ModelOnly: arms.otherS1.modelOnly,
    otherStage1HumanReviewed: arms.otherS1.humanReviewed,
    otherStage1HumanOverridden: arms.otherS1.humanOverridden,
    otherStage1ExclusionReasons: arms.otherS1.reasons,
    hasNoFrozenProtocolVersion: input.hasNoFrozenProtocolVersion,
    hasMultipleProtocolVersions: input.hasMultipleProtocolVersions,
    uncountedProtocolRuns: input.uncountedProtocolRuns,
    stageSources: input.stageSources,

    stage1Screened: arms.dbS1.stage1Screened,
    stage1Excluded: arms.dbS1.stage1Excluded,
    stage1Included: arms.dbS1.stage1Included,
    stage1AwaitingHumanDecision: arms.dbS1.stage1AwaitingHuman,
    stage1NotYetScreened: arms.dbS1.stage1NotYetScreened,
    stage1ModelOnly: arms.dbS1.stage1ModelOnly,
    stage1HumanReviewed: arms.dbS1.stage1HumanReviewed,
    stage1HumanOverridden: arms.dbS1.stage1HumanOverridden,
    stage1ExclusionReasons: arms.dbS1.reasons,

    fulltextReportsSought: arms.sought,
    fulltextReportsNotRetrieved: arms.notRetrievedCount,
    fulltextNotRetrievedReasons: arms.notRetBreakdown,

    fulltextReportsAssessed: arms.dbS2.assessed,
    fulltextReportsExcluded: arms.dbS2.excluded,
    stage2ModelOnly: arms.dbS2.modelOnly,
    stage2HumanReviewed: arms.dbS2.humanReviewed,
    stage2HumanOverridden: arms.dbS2.humanOverridden,
    stage2ExclusionReasons: arms.dbS2.primaryReasons,
    stage2AnyCodeExclusionReasons: arms.dbS2.anyCodeReasons,
    stage3QualityAppraisalExcluded: 0, // D3: Quality appraisal does not exclude

    databaseStudiesIncluded: arms.includedSummary.databaseStudiesIncluded,
    databaseReportsOfIncludedStudies: arms.includedSummary.databaseReportsOfIncludedStudies,
    databaseAdditionalReports: arms.includedSummary.databaseAdditionalReports,
    totalStudiesIncluded: arms.includedSummary.totalStudiesIncluded,
    totalReportsOfIncludedStudies: arms.includedSummary.totalReportsOfIncludedStudies,
    additionalReportsOfIncludedStudies: arms.includedSummary.additionalReportsOfIncludedStudies,
    studiesCodedInStage4: input.codedRecordIds.size,

    awaitingStage1Screening: arms.awaitingS1,
    awaitingRetrieval: arms.awaitingRetrieval,
    awaitingStage2Assessment: arms.awaitingS2,
    totalAwaiting: rec.totalAwaiting,

    qaBandCounts,
    rmnLatencyCounts: rmnDimensionCounts.LATENCY,
    rmnDimensionCounts,
    reconciliation: rec.reconciliation,
  };
}
