export interface PrismaExclusionReasonCount {
  readonly code: string;
  readonly label: string;
  readonly count: number;
}

export interface PrismaDatabaseArmSummary {
  readonly arm: string; readonly databaseName: string; readonly hitsReported: number; readonly rowsImported: number;
}

export interface PrismaOtherMethodsSourceSummary {
  readonly name: string; readonly count: number; readonly armBreakdown?: string; readonly hitsReported?: number;
}

export type RmnDimensionKey =
  | 'LATENCY'
  | 'MEMORY'
  | 'ENERGY'
  | 'THERMAL'
  | 'NETWORK'
  | 'COMPUTE_UTIL';

export interface RmnTriplet {
  readonly R: number;
  readonly M: number;
  readonly N: number;
}

export type RmnDimensionCounts = Readonly<Record<RmnDimensionKey, RmnTriplet>>;

export interface Prisma2020FlowMetrics {
  readonly projectName?: string;
  readonly searchDateSummary?: string;
  // Identification - Databases and registers
  readonly databasesSearchedCount: number;
  readonly databaseHitsReported: number;
  readonly databaseTotalIdentified?: number;
  readonly databaseRecordsAfterPreRemoval?: number;
  readonly databaseRecordsIdentified: number;
  readonly databaseDuplicatesRemoved: number;
  readonly databaseRecordsScreened: number;
  readonly databaseBreakdown?: ReadonlyArray<{ readonly name: string; readonly count: number }>;
  readonly databaseAutomationRemoved?: number;
  readonly databaseAutomationBreakdown?: ReadonlyArray<{ readonly name: string; readonly count: number; readonly armBreakdown?: string }>;
  readonly databaseOtherRemoved?: number;

  // Identification - Other methods (Snowballing, manual, etc.)
  readonly otherMethodsRecordsIdentified: number;
  readonly otherMethodsDuplicatesRemoved: number;
  readonly otherMethodsUniqueRecords?: number;
  readonly otherMethodsBreakdown?: ReadonlyArray<PrismaOtherMethodsSourceSummary>;
  readonly otherMethodsAutomationRemoved?: number;
  readonly otherMethodsAutomationReason?: string;
  readonly otherMethodsOtherRemoved?: number;
  readonly otherMethodsReportsSought: number;
  readonly otherMethodsReportsNotRetrieved: number;
  readonly otherMethodsReportsAssessed: number;
  readonly otherMethodsReportsExcluded: number;
  readonly otherMethodsStudiesIncluded: number;
  readonly otherMethodsReportsOfIncludedStudies?: number; readonly otherMethodsAdditionalReports?: number;
  readonly otherStage1Screened?: number;
  readonly otherStage1Included?: number;
  readonly otherStage1Excluded: number;
  readonly otherStage1AwaitingHumanDecision?: number;
  readonly otherStage1NotYetScreened?: number;
  readonly otherStage1ModelOnly?: number;
  readonly otherStage1HumanReviewed?: number;
  readonly otherStage1HumanOverridden?: number;
  readonly otherStage1ExclusionReasons: ReadonlyArray<PrismaExclusionReasonCount>;
  readonly otherStage2ModelOnly?: number;
  readonly otherStage2HumanReviewed?: number;
  readonly otherStage2HumanOverridden?: number;

  // Screening - Title & Abstract (Stage 1)
  readonly stage1Screened: number;
  readonly stage1Excluded: number;
  readonly stage1Included?: number;
  readonly stage1AwaitingHumanDecision?: number;
  readonly stage1NotYetScreened?: number;
  readonly stage1ModelOnly?: number;
  readonly stage1HumanReviewed?: number;
  readonly stage1HumanOverridden?: number;
  readonly stage1ExclusionReasons: ReadonlyArray<PrismaExclusionReasonCount>;

  // Retrieval - Full Text
  readonly fulltextReportsSought: number;
  readonly fulltextReportsNotRetrieved: number;
  readonly fulltextNotRetrievedReasons: ReadonlyArray<{
    readonly reason: string;
    readonly count: number;
  }>;

  // Eligibility - Full Text & Quality (Stage 2 & Stage 3)
  readonly fulltextReportsAssessed: number;
  readonly fulltextReportsExcluded: number;
  readonly stage2ModelOnly?: number;
  readonly stage2HumanReviewed?: number;
  readonly stage2HumanOverridden?: number;
  readonly stage2ExclusionReasons: ReadonlyArray<PrismaExclusionReasonCount>;
  readonly stage2AnyCodeExclusionReasons?: ReadonlyArray<PrismaExclusionReasonCount>;
  readonly otherMethodsStage2AnyCodeExclusionReasons?: ReadonlyArray<PrismaExclusionReasonCount>;
  readonly stage3QualityAppraisalExcluded: number;

  // Included - Final Synthesis
  readonly databaseStudiesIncluded?: number; readonly databaseReportsOfIncludedStudies?: number; readonly databaseAdditionalReports?: number;
  readonly totalStudiesIncluded: number;
  readonly totalReportsOfIncludedStudies: number;
  readonly additionalReportsOfIncludedStudies?: number;
  readonly studiesCodedInStage4: number;

  // Synthesis metrics
  readonly rmnLatencyCounts?: RmnTriplet;
  readonly rmnDimensionCounts?: RmnDimensionCounts;

  // In-progress awaiting counts
  readonly awaitingStage1Screening: number;
  readonly awaitingRetrieval: number;
  readonly awaitingStage2Assessment: number;
  readonly totalAwaiting: number;

  // QA Band counts (D3: Quality appraisal reported separately; never excludes)
  readonly qaBandCounts: {
    readonly high: number; readonly moderate: number; readonly low: number; readonly unassessed: number;
  };

  readonly otherMethodsNotRetrievedReasons?: ReadonlyArray<{
    readonly reason: string;
    readonly count: number;
  }>;
  readonly otherMethodsExclusionReasons?: ReadonlyArray<PrismaExclusionReasonCount>;

  readonly hasNoFrozenProtocolVersion?: boolean;
  readonly hasMultipleProtocolVersions?: boolean;
  readonly uncountedProtocolRuns?: ReadonlyArray<{
    readonly semver: string;
    readonly runCount: number;
  }>;
  readonly stageSources?: {
    readonly stage1?: string;
    readonly stage2?: string;
    readonly stage3?: string;
    readonly stage4?: string;
  };

  // Invariant reconciliation checks
  readonly reconciliation: {
    readonly isConsistent: boolean; readonly status: string; readonly totalAwaiting: number;
    readonly databaseScreeningDiff: number; readonly retrievalDiff: number; readonly eligibilityDiff: number;
    readonly notRetrievedReasonsDiff?: number; readonly otherNotRetrievedReasonsDiff?: number;
    readonly otherIdentificationDiff?: number; readonly otherScreeningDiff?: number;
    readonly otherRetrievalDiff?: number; readonly otherEligibilityDiff?: number; readonly includedTotalDiff?: number;
    readonly includedStudiesSumDiff?: number; readonly databaseIncludedReportsDiff?: number; readonly otherIncludedReportsDiff?: number;
  };
}

export * from './methods-log-types';

export function isPrismaReconciled(metrics: Prisma2020FlowMetrics): boolean {
  return metrics.reconciliation.isConsistent && (metrics.totalAwaiting ?? 0) === 0; // invariant-ok: total awaiting records count defaults to 0
}

export function formatPrismaCount(n: number): string {
  return `n = ${n}`;
}

export interface ComputePrismaFlowInput {
  readonly projectName?: string;
  readonly searchDateSummary?: string;
  readonly databaseSearches: ReadonlyArray<{
    readonly sourceDb?: string;
    readonly hitsReported: number;
    readonly rowsImported: number;
  }>;
  readonly databaseRecordsIdentified: number;
  readonly databaseDuplicatesRemoved: number;
  readonly databaseBreakdown?: ReadonlyArray<{ readonly name: string; readonly count: number }>;
  readonly databaseAutomationRemoved?: number;
  readonly databaseAutomationBreakdown?: ReadonlyArray<{ readonly name: string; readonly count: number; readonly armBreakdown?: string }>;
  readonly databaseOtherRemoved?: number;
  readonly otherMethodsRecordsIdentified: number;
  readonly otherMethodsDuplicatesRemoved: number;
  readonly otherMethodsUniqueRecords?: number;
  readonly otherMethodsBreakdown?: ReadonlyArray<PrismaOtherMethodsSourceSummary>;
  readonly otherMethodsAutomationRemoved?: number;
  readonly otherMethodsAutomationReason?: string;
  readonly otherMethodsOtherRemoved?: number;
  readonly stage1Decisions: ReadonlyArray<{
    readonly recordId: string;
    readonly decision?: 'INCLUDE' | 'EXCLUDE' | null;
    readonly primaryReason?: string | null;
    readonly isOtherMethods?: boolean;
    readonly needsHuman?: boolean;
    readonly source?: 'HUMAN' | 'AI' | 'UNSCREENED';
    readonly isModelOverridden?: boolean;
    readonly outcomeStatus?: 'ASSESSED' | 'NOT_ASSESSED';
    readonly errorCode?: string | null;
  }>;
  readonly retrievalEvents: ReadonlyArray<{
    readonly recordId: string;
    readonly retrieved: boolean;
    readonly reason?: string | null;
    readonly isOtherMethods?: boolean;
    readonly pending?: boolean;
  }>;
  readonly stage2Decisions: ReadonlyArray<{
    readonly recordId: string;
    readonly decision?: 'INCLUDE' | 'EXCLUDE' | null;
    readonly primaryReason?: string | null;
    readonly allReasons?: ReadonlyArray<string> | null;
    readonly isOtherMethods?: boolean;
    readonly needsHuman?: boolean;
    readonly source?: 'HUMAN' | 'AI' | 'UNSCREENED';
    readonly isModelOverridden?: boolean;
    readonly outcomeStatus?: 'ASSESSED' | 'NOT_ASSESSED';
    readonly errorCode?: string | null;
  }>;
  readonly stage3Decisions: ReadonlyArray<{
    readonly recordId: string;
    readonly decision?: 'INCLUDE' | 'EXCLUDE' | null;
    readonly qaBand?: string | null;
    readonly isOtherMethods?: boolean;
    readonly outcomeStatus?: 'ASSESSED' | 'NOT_ASSESSED';
  }>;
  readonly finalIncludedRecordIds: ReadonlySet<string>;
  readonly studyGroupingMap?: ReadonlyMap<string, string>;
  readonly codedRecordIds: ReadonlySet<string>;
  readonly rmnLatencyCounts?: RmnTriplet;
  readonly rmnDimensionCounts?: RmnDimensionCounts;
  readonly protocolCriteria?: ReadonlyArray<{ readonly code: string; readonly title: string; readonly stage?: string }>;
  readonly awaitingCounts?: {
    readonly stage1Screening?: number; readonly retrieval?: number;
    readonly stage2Assessment?: number; readonly otherAwaiting?: number; readonly totalAwaiting?: number;
  };
  readonly hasMultipleProtocolVersions?: boolean;
  readonly hasNoFrozenProtocolVersion?: boolean;
  readonly uncountedProtocolRuns?: ReadonlyArray<{ readonly semver: string; readonly runCount: number }>;
  readonly stageSources?: { readonly stage1?: string; readonly stage2?: string; readonly stage3?: string; readonly stage4?: string };
}

export interface ExportCountEntry {
  readonly count: number;
  readonly unit: 'rows' | 'reports' | 'files' | 'file' | 'primary studies';
  readonly secondaryLabel?: string;
  readonly available: boolean;
}

export interface ReportExportCountsDto {
  readonly protocolVersionId: string | null;
  readonly items: Readonly<Record<string, ExportCountEntry>>;
  readonly supersededD38Samples: ReadonlyArray<{
    readonly id: string;
    readonly seed: string;
    readonly supersededByDecision: string | null;
  }>;
}
