import type {
  AuditEventRepositoryPort,
  ClockPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
  ValidationRepositoryPort,
} from '../ports';
import type { FulltextRepositoryPort } from '../ports/fulltext-ports';
import type { CodingRepositoryPort } from '../ports/coding-ports';
import type { HitlDecisionRepositoryPort } from '../ports/hitl-ports';
import type { ExclusionCode, ScreeningDecision } from '@/domain/screening/types';
import type {
  BenchmarkRecallReport,
  BinaryAgreementReport,
  CodingCheckReport,
  DisagreementLabel,
  ExclusionAuditReport,
  RepeatRunCriterionStat,
  SampleRecord,
  SampleStage,
  SampleType,
  Stage2PilotV1ComparisonSummary,
  Stage2RepilotSummary,
  V1ComparisonReport,
} from '@/domain/validation/types';
import type {
  Stage3BandAgreementItem,
  Stage3ItemAgreementItem,
  Stage3RecordAgreementDetail,
} from '@/domain/screening/stage3-agreement';
import type { IndependentCoreCheckDto } from './independent-core-use-cases';

export interface ValidationUseCaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly validation: ValidationRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly coding: CodingRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
  readonly hitlDecisions?: HitlDecisionRepositoryPort;
}

export interface SampleMemberReviewItemDto {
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

export interface SamplePopulationCountsDto {
  readonly stage1Exclusions: number;
  readonly stage2Exclusions?: number;
  readonly canonicalRecords: number;
  readonly stage1Included: number;
  readonly stage2Included: number;
  readonly stage1Screened: number;
  readonly stage1HumanReviewed: number;
}

export interface Stage2PilotEligibilityDto {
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

import type { ValidationResultsExportInput } from '@/domain/reporting/validation-results-export';

export interface ValidationWorkbenchDto extends ValidationResultsExportInput {
  readonly samples: readonly SampleRecord[];
  readonly selectedSample: SampleRecord | null;
  readonly selectedSampleItems: readonly SampleMemberReviewItemDto[];
  readonly exclusionAuditReport: ExclusionAuditReport | null;
  readonly stage1ExclusionAuditReport?: ExclusionAuditReport | null;
  readonly stage2ExclusionAuditReport?: ExclusionAuditReport | null;
  readonly sampleAgreementReport: BinaryAgreementReport | null;
  readonly benchmarkRecall: BenchmarkRecallReport;
  readonly aiVsHumanStage1: BinaryAgreementReport;
  readonly aiVsHumanStage2: BinaryAgreementReport;
  readonly intraRaterStage1: BinaryAgreementReport;
  readonly repeatRunStage1: BinaryAgreementReport;
  readonly repeatRunCriteriaStage1: readonly RepeatRunCriterionStat[];
  readonly v1ComparisonStage1: V1ComparisonReport;
  readonly v1ComparisonStage2: V1ComparisonReport;
  readonly stage2PilotV1Comparison?: Stage2PilotV1ComparisonSummary | null;
  readonly stage2Repilot?: Stage2RepilotSummary | null;
  readonly populationCounts: SamplePopulationCountsDto;
  readonly codingCheckReport: CodingCheckReport | null;
  readonly independentCoreCheck?: IndependentCoreCheckDto | null;
  readonly stage2PilotEligibility?: Stage2PilotEligibilityDto | null;
  readonly repeatRunSeed?: string | null;
  readonly duplicatePromotionsCount?: number;
  readonly availableRuns?: ReadonlyArray<{
    readonly id: string;
    readonly stage: string;
    readonly modelId: string;
    readonly runKind: string | null;
    readonly sampleId: string | null;
    readonly sourceRunId: string | null;
    readonly createdAt: string;
  }>;
  readonly stage3PilotAgreement?: {
    readonly items: readonly Stage3ItemAgreementItem[];
    readonly bandItem: Stage3BandAgreementItem;
    readonly recordDetails: readonly Stage3RecordAgreementDetail[];
    readonly csv?: string;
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

export interface DrawAuditSampleInput {
  readonly projectId: string;
  readonly sampleType: SampleType;
  readonly stage?: SampleStage;
  readonly targetSize: number;
  readonly seed: string;
}

export interface SubmitSampleBlindDecisionInput {
  readonly projectId: string;
  readonly sampleId: string;
  readonly recordId: string;
  readonly decision: ScreeningDecision;
  readonly exclusionCodes?: readonly ExclusionCode[];
  readonly rationale?: string;
}

export interface ClassifyV1DisagreementInput {
  readonly projectId: string;
  readonly recordId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2';
  readonly disagreementLabel?: DisagreementLabel;
  readonly notes?: string;
}

export interface PromoteAuditIncludeInput {
  readonly projectId: string;
  readonly recordId: string;
  readonly sampleId?: string;
  readonly stage?: 'STAGE_1' | 'STAGE_2';
  readonly rationale?: string;
}
