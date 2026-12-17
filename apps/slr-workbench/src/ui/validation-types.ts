import type { ExclusionCode, ScreeningDecision } from '@/domain/screening/types';
import type {
  BenchmarkRecallReport,
  BinaryAgreementReport,
  CodingCheckReport,
  ExclusionAuditReport,
  RepeatRunCriterionStat,
  SampleRecord,
  V1ComparisonReport,
} from '@/domain/validation/types';
import type {
  Stage3BandAgreementItem,
  Stage3ItemAgreementItem,
  Stage3RecordAgreementDetail,
} from '@/domain/screening/stage3-agreement';
import type { IndependentCoreCheckState } from '@/domain/validation/independent-core-check';

export interface UiStage2PilotEligibility {
  readonly isDrawn: boolean;
  readonly sampleId: string | null;
  readonly seed: string | null;
  readonly targetSize: number | null;
  readonly populationSize: number | null;
  readonly includedWithPdfCount: number;
  readonly includedTotalCount: number;
  readonly missingIncludes: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly doi: string | null;
  }>;
  readonly excludedWithPdfCount: number;
  readonly excludedTotalCount: number;
  readonly exclusionStrata: ReadonlyArray<{
    readonly code: string;
    readonly availableCount: number;
    readonly withPdfCount: number;
    readonly drawnCount?: number;
  }>;
  readonly strata?: ReadonlyArray<{
    readonly arm: string;
    readonly populationCount: number;
    readonly selectedCount: number;
  }>;
  readonly overrideReason: string | null;
  readonly canDrawWithoutOverride: boolean;
}



export interface UiSampleMemberReviewItem {
  readonly sampleOrder: number;
  readonly recordId: string;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly venue: string;
  readonly doi: string | null;
  readonly abstract: string;
  readonly authorKeywords: string;
  readonly indexTerms: string;
  readonly blindDecision: ScreeningDecision | null;
  readonly blindPrimaryCode: ExclusionCode | null;
  readonly blindAllCodes: readonly ExclusionCode[];
  readonly blindRationale: string;
  readonly aiDecisionRevealed: ScreeningDecision | null;
  readonly aiPrimaryCodeRevealed: ExclusionCode | null;
  readonly isPromoted?: boolean;
}

export interface UiSamplePopulationCounts {
  readonly stage1Exclusions: number;
  readonly stage2Exclusions?: number;
  readonly canonicalRecords: number;
  readonly stage1Included: number;
  readonly stage2Included: number;
  readonly stage1Screened: number;
  readonly stage1HumanReviewed: number;
}

export interface UiValidationWorkbench {
  readonly samples: readonly SampleRecord[];
  readonly selectedSample: SampleRecord | null;
  readonly selectedSampleItems: readonly UiSampleMemberReviewItem[];
  readonly exclusionAuditReport: ExclusionAuditReport | null;
  readonly sampleAgreementReport: BinaryAgreementReport | null;
  readonly benchmarkRecall: BenchmarkRecallReport;
  readonly aiVsHumanStage1: BinaryAgreementReport;
  readonly aiVsHumanStage2: BinaryAgreementReport;
  readonly intraRaterStage1: BinaryAgreementReport;
  readonly repeatRunStage1: BinaryAgreementReport;
  readonly repeatRunCriteriaStage1: readonly RepeatRunCriterionStat[];
  readonly v1ComparisonStage1: V1ComparisonReport;
  readonly v1ComparisonStage2: V1ComparisonReport;
  readonly populationCounts: UiSamplePopulationCounts;
  readonly codingCheckReport: CodingCheckReport | null;
  readonly independentCoreCheck?: IndependentCoreCheckState | null;
  readonly stage2PilotEligibility?: UiStage2PilotEligibility | null;
  readonly repeatRunSeed?: string | null;
  readonly duplicatePromotionsCount?: number;
  readonly availableRuns?: ReadonlyArray<{
    readonly id: string;
    readonly stage: string;
    readonly modelId: string;
    readonly runKind: string | null;
    readonly createdAt: string;
  }>;
  readonly stage3PilotAgreement?: {
    readonly items: readonly Stage3ItemAgreementItem[];
    readonly bandItem: Stage3BandAgreementItem;
    readonly recordDetails: readonly Stage3RecordAgreementDetail[];
    readonly csv?: string;
    readonly protocolSemver?: string;
    readonly runIds?: readonly string[];
    readonly unblindedRecordsCount?: number;
  } | null;
  readonly stage3_4PilotInfo?: {
    readonly sample: SampleRecord;
    readonly recordIds: readonly string[];
    readonly isLocked: boolean;
  } | null;
  readonly stage3_4PilotProgress?: {
    readonly stage3: { readonly humanScoredCount: number; readonly aiRunCount: number; readonly total: number };
    readonly stage4: { readonly humanScoredCount: number; readonly aiRunCount: number; readonly total: number };
  } | null;
}
