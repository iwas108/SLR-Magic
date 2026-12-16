import type {
  ExclusionCandidateRecord,
  IndependentCoreAgreementReport,
  IndependentCoreDisagreement,
  IndependentCoreExcludedRecord,
  IndependentCoreMemberStatus,
  IndependentCoreMetricRow,
  IndependentCorePoolReadiness,
  ReplacementPopulationSource,
  SamplePoolScope,
  SupersededIndependentCoreSampleSummary,
} from './independent-core-types';

export type {
  ExclusionCandidateRecord,
  IndependentCoreAgreementReport,
  IndependentCoreDisagreement,
  IndependentCoreExcludedRecord,
  IndependentCoreMemberStatus,
  IndependentCoreMetricRow,
  IndependentCorePoolReadiness,
  ReplacementPopulationSource,
  SamplePoolScope,
  SupersededIndependentCoreSampleSummary,
};

export const SAMPLE_TYPES = [
  'STAGE1_EXCLUSION_AUDIT',
  'STAGE1_PILOT',
  'STAGE2_PILOT',
  'STAGE2_EXCLUSION_AUDIT',
  'STAGE3_4_PILOT',
  'BLIND_CODING',
  'STAGE4_INDEPENDENT_CORE',
  'REPEAT_RUN',
  'INTRA_RATER',
] as const;

export type SampleType = (typeof SAMPLE_TYPES)[number];

export const SAMPLE_STAGES = [
  'STAGE_1',
  'STAGE_2',
  'STAGE_3',
  'STAGE_4',
] as const;

export type SampleStage = (typeof SAMPLE_STAGES)[number];

export const DISAGREEMENT_LABELS = [
  'PROMPT_ERROR',
  'INTENDED_D1_D5',
  'V1_ERROR',
  'UNCLASSIFIED',
] as const;

export type DisagreementLabel = (typeof DISAGREEMENT_LABELS)[number];

export function isSampleType(value: string): value is SampleType {
  return (SAMPLE_TYPES as readonly string[]).includes(value);
}

export function isDisagreementLabel(value: string): value is DisagreementLabel {
  return (DISAGREEMENT_LABELS as readonly string[]).includes(value);
}

export interface SampleRecord {
  readonly id: string;
  readonly projectId: string;
  readonly sampleType: SampleType;
  readonly stage: SampleStage;
  readonly seed: string;
  readonly targetSize: number;
  readonly populationSize: number;
  readonly poolScope?: SamplePoolScope | null;
  readonly poolFrozenAt?: string | null;
  readonly supersededAt?: string | null;
  readonly supersededReason?: string | null;
  readonly supersededByDecision?: string | null;
  readonly createdAt: string;
}

export interface SampleMemberRecord {
  readonly id: string;
  readonly projectId: string;
  readonly sampleId: string;
  readonly recordId: string;
  readonly sampleOrder: number;
  readonly createdAt: string;
}

export interface BinaryDecisionPair {
  readonly recordId: string;
  readonly referenceDecision: 'INCLUDE' | 'EXCLUDE';
  readonly testDecision: 'INCLUDE' | 'EXCLUDE';
}

export interface ConfusionMatrix {
  readonly tp: number;
  readonly fp: number;
  readonly tn: number;
  readonly fn: number;
  readonly total: number;
}

export interface ConfidenceInterval95 {
  readonly lower: number;
  readonly upper: number;
}

export interface BinaryAgreementReport {
  readonly matrix: ConfusionMatrix;
  readonly percentAgreement: number;
  readonly percentAgreementCi95: ConfidenceInterval95;
  readonly cohensKappa: number | null;
  readonly cohensKappaCi95?: ConfidenceInterval95 | null;
  readonly pabak: number;
  readonly gwetsAc1: number | null;
  readonly sensitivityRecall: number;
  readonly sensitivityRecallCi95: ConfidenceInterval95;
  readonly specificity: number;
  readonly precisionPpv: number;
  readonly npv: number;
  readonly f1Score: number;
}

export interface RepeatRunCriterionStat {
  readonly criterion: string;
  readonly agreement: BinaryAgreementReport;
}

export interface BenchmarkRecallItem {
  readonly recordId: string;
  readonly title: string;
  readonly stage1Decision: 'INCLUDE' | 'EXCLUDE' | 'UNSCREENED';
  readonly stage2Decision: 'INCLUDE' | 'EXCLUDE' | 'UNSCREENED';
  readonly effectiveIncluded: boolean;
  readonly source?: 'DATABASE' | 'CITATION_CHASING';
  readonly isCitationChasing?: boolean;
}

export interface CitationChasingBenchmarkRecoveryItem {
  readonly key: string;
  readonly shortLabel: string;
  readonly doi: string;
  readonly title: string;
  readonly found: boolean;
  readonly foundVia: 'CITATION_CHASING' | 'GOOGLE_SCHOLAR' | 'OTHER_METHODS' | 'DATABASE' | null;
  readonly recordId: string | null;
  readonly stage1Decision: 'INCLUDE' | 'EXCLUDE' | 'UNSCREENED' | 'NOT_FOUND';
  readonly stage2Decision: 'INCLUDE' | 'EXCLUDE' | 'UNSCREENED' | 'NOT_FOUND';
}

export interface BenchmarkRecallReport {
  readonly totalBenchmarks: number;
  readonly databaseBenchmarksCount?: number;
  readonly citationChasingRecoveredCount?: number;
  readonly stage1Included: number;
  readonly stage1Excluded: number;
  readonly stage1Unscreened: number;
  readonly stage1Recall: number;
  readonly stage1RecallCi95: ConfidenceInterval95;
  readonly stage1PassTarget: boolean;
  readonly falseNegativeRecordIds: readonly string[];
  readonly items: readonly BenchmarkRecallItem[];
  readonly databaseStage1Included?: number;
  readonly databaseStage1Excluded?: number;
  readonly databaseStage1Recall?: number;
  readonly databaseStage1RecallCi95?: ConfidenceInterval95;
  readonly nonDatabaseBenchmarksTargetCount?: number;
  readonly citationChasingStage1Included?: number;
  readonly citationChasingRecoveryByStudy?: readonly CitationChasingBenchmarkRecoveryItem[];
}

export interface ExclusionAuditReport {
  readonly sampleId: string;
  readonly seed: string;
  readonly targetSize: number;
  readonly completedCount: number;
  readonly pendingCount: number;
  readonly isComplete: boolean;
  readonly falseNegativeCount: number;
  readonly trueNegativeCount: number;
  readonly estimatedFnRate: number;
  readonly estimatedFnRateCi95: ConfidenceInterval95;
  readonly exactUpper95: number;
  readonly falseNegativeRecordIds: readonly string[];
}

export interface CodingCheckFieldReport {
  readonly fieldId: string;
  readonly fieldLabel: string;
  readonly section: string;
  readonly fieldType: string;
  readonly doubleCodedCount: number;
  readonly agreedCount: number;
  readonly agreementRate: number;
  readonly cohensKappa: number | null;
  readonly correctionsCount: number;
  readonly strictAgreedCount?: number;
  readonly strictAgreementRate?: number;
  readonly strictCorrectionsCount?: number;
  readonly status: 'VERIFIED' | 'NEEDS_REVIEW';
}

export interface CodingCheckReport {
  readonly totalPapers: number;
  readonly totalFieldInstances: number;
  readonly totalCorrections: number;
  readonly percentFieldsCorrected: number;
  readonly fieldInstanceAgreement: number;
  readonly overallAgreement: number;
  readonly items: readonly CodingCheckFieldReport[];
  readonly sampleSeed?: string | null;
}

export interface V1ComparisonItem {
  readonly recordId: string;
  readonly title: string;
  readonly stage: 'STAGE_1' | 'STAGE_2';
  readonly v1Decision: 'INCLUDE' | 'EXCLUDE';
  readonly v1ExclusionCode: string | null;
  readonly v2Decision: 'INCLUDE' | 'EXCLUDE';
  readonly v2PrimaryCode: string | null;
  readonly isAgreement: boolean;
  readonly disagreementLabel: DisagreementLabel | null;
  readonly notes: string;
}

export interface V1ComparisonReport {
  readonly stage: 'STAGE_1' | 'STAGE_2';
  readonly agreement: BinaryAgreementReport;
  readonly disagreementCounts: Readonly<Record<DisagreementLabel, number>>;
  readonly items: readonly V1ComparisonItem[];
}

export interface Stage2PilotV1ComparisonSummary {
  readonly sampleId: string;
  readonly sampleSeed: string;
  readonly targetSize: number;
  readonly protocolVersion: string | null;
  readonly comparison: V1ComparisonReport;
}

export interface Stage2RepilotDisagreementRecord {
  readonly shortId: string;
  readonly recordId: string;
  readonly modelDecision: 'INCLUDE' | 'EXCLUDE';
  readonly humanDecision: 'INCLUDE' | 'EXCLUDE';
  readonly humanCreatedAt: string | null;
}

export interface Stage2RepilotSnapshot {
  readonly evaluatedCount: number;
  readonly agreementCount: number;
  readonly disagreementCount: number;
  readonly percentAgreement: number;
  readonly percentAgreementCi95: ConfidenceInterval95;
  readonly cohensKappa: number | null;
  readonly cohensKappaCi95: ConfidenceInterval95 | null;
  readonly postRunAdjudicatedShortIds: readonly string[];
  readonly disagreementRecords: readonly Stage2RepilotDisagreementRecord[];
}

export interface Stage2RepilotSummary {
  readonly runId: string;
  readonly protocolVersion: string;
  readonly totalRecordsInRun: number;
  readonly adjudicationCutoffDateLocal: string;
  readonly adjudicationCutoffUtcIso: string;
  readonly atTheTime: Stage2RepilotSnapshot;
  readonly againstFinal: Stage2RepilotSnapshot;
}

export interface IndependentCoreCheckState {
  readonly sample: SampleRecord | null;
  readonly defaultSeed: string;
  readonly poolScope?: SamplePoolScope | null;
  readonly poolFrozenAt?: string | null;
  readonly populationSha256?: string | null;
  readonly readiness?: IndependentCorePoolReadiness | null;
  readonly pilotExcludedCount: number;
  readonly pilotExcludedRecords: readonly IndependentCoreExcludedRecord[];
  readonly manualExcludedRecords: readonly IndependentCoreExcludedRecord[];
  readonly excludedQueries: readonly string[];
  readonly eligibleCandidates: readonly ExclusionCandidateRecord[];
  readonly members: readonly IndependentCoreMemberStatus[];
  readonly activeCount: number;
  readonly withdrawnCount: number;
  readonly ineligibleActiveCount: number;
  readonly isBlindComplete?: boolean;
  readonly preDrawBlindLockActive?: boolean;
  readonly preDrawBlindLockedCount?: number;
  readonly supersededSamples?: readonly SupersededIndependentCoreSampleSummary[];
  readonly report: IndependentCoreAgreementReport | null;
}
