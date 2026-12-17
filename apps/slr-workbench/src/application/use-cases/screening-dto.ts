import type { FilePageText, StoredFile } from '@/domain/fulltext/fulltext-rules';
import type { CanonicalRecord, ReferenceDecision } from '@/domain/identification/types';
import type {
  BatchFallbackTier, BatchJobRecord, EffectiveScreeningStatus, ExclusionCode,
  HumanDecision, HumanDecisionMode, JobRecord, LlmCallRecord, LlmProviderName,
  PricingEntry, RunKind, RunRecord, ScreeningDecision, ScreeningStage,
  ServiceTier, Stage3ItemKey, StageResult,
} from '@/domain/screening/types';
import type {
  AppSettingsRepositoryPort, AuditEventRepositoryPort, BackupEnginePort, BackupRepositoryPort,
  BatchLlmProviderPort, ClockPort, FulltextRepositoryPort, IdentificationRepositoryPort,
  LlmProviderPort, ProjectRepositoryPort, ProtocolRepositoryPort, ScreeningRepositoryPort,
} from '../ports';
import type { ValidationRepositoryPort } from '../ports/validation-ports';
import type { FileDerivativesRepositoryPort } from '../ports/file-derivatives-ports';
import type { HitlDecisionRepositoryPort } from '../ports/hitl-ports';

export interface ScreeningUseCaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
  readonly fileDerivatives?: FileDerivativesRepositoryPort;
  readonly hitlDecisions?: HitlDecisionRepositoryPort;
  readonly llmProvider: LlmProviderPort;
  readonly batchLlmProvider?: BatchLlmProviderPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly backups: BackupRepositoryPort;
  readonly backupEngine: BackupEnginePort;
  readonly appSettings: AppSettingsRepositoryPort;
  readonly validation: ValidationRepositoryPort;
  readonly allowMockProvider?: boolean;
  readonly sleep?: (ms: number) => Promise<void>;
}

export type RunTargetScope =
  | 'ALL_UNSCREENED'
  | 'NOT_ASSESSED_ONLY'
  | 'RANDOM_SAMPLE'
  | 'REPEAT_SAMPLE'
  | 'BENCHMARK_ONLY'
  | 'ALL_CANONICAL'
  | 'CUSTOM_LIMIT'
  | 'STAGE2_PILOT_82'
  | 'STAGE3_4_PILOT';

export interface PreviewStage1RunInput {
  readonly protocolVersionId: string;
  readonly stage?: ScreeningStage;
  readonly runKind?: RunKind;
  readonly targetScope: RunTargetScope;
  readonly maxRecords?: number;
  readonly sampleSeed?: string;
  readonly primaryRunId?: string;
  readonly sampleId?: string;
  readonly sourceRunId?: string;
  readonly provider: LlmProviderName;
  readonly modelId: string;
  readonly modelProfileId?: string;
  readonly thinkingLevel?: string;
  readonly serviceTier?: ServiceTier;
  readonly batchFallbackTier?: BatchFallbackTier;
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
  readonly stream?: boolean;
}

export interface Stage1RunPreviewDto {
  readonly protocolVersionId: string;
  readonly protocolSemver: string;
  readonly protocolStatus: 'DRAFT' | 'FROZEN';
  readonly stage?: ScreeningStage;
  readonly targetRecordCount: number;
  readonly estimatedInputTokens: number;
  readonly estimatedOutputTokens: number;
  readonly estimatedCostUsd: number;
  readonly worstCaseCostUsd?: number | null;
  readonly promptSha256: string;
  readonly schemaSha256: string;
  readonly confirmationHash: string | null;
  readonly assumedPdfTokensPerPage?: number;
  readonly serviceTier?: ServiceTier;
  readonly batchFallbackTier?: BatchFallbackTier | null;
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
  readonly stream?: boolean;
  readonly countedRecordCount?: number;
  readonly isCountComplete?: boolean;
  readonly confirmationBlockedReason?: string | null;
  readonly countedInputTokens?: number | null;
  readonly outputAllowanceTokens?: number;
  readonly thinkingAllowanceTokens?: number;
  readonly estimateSource?: 'PAST_USAGE' | 'TEXT_LENGTH';
  readonly estimateSourceLabel?: string;
  readonly pastCallCount?: number;
  readonly repairCallRate?: number;
  readonly estimatedRepairCalls?: number;
  readonly sampleSeed?: string | null;
  readonly primaryRunId?: string | null;
  readonly extractorV1FilesCount?: number | null;
  readonly extractorV2FilesCount?: number | null;
  readonly sampleStrata?: ReadonlyArray<{
    readonly arm: string;
    readonly populationCount: number;
    readonly selectedCount: number;
  }> | null;
  readonly skippedRecords?: ReadonlyArray<{
    readonly recordId: string;
    readonly title: string;
    readonly reason: string;
  }>;
  readonly missingPdfSkippedCount?: number;
  readonly sampleId?: string | null;
  readonly sourceRunId?: string | null;
}

export interface ConfirmedRunEstimate {
  readonly estimatedCostUsd: number;
  readonly confirmationHash: string;
}

export interface StartStage1RunInput {
  readonly protocolVersionId: string;
  readonly stage?: ScreeningStage;
  readonly runKind: RunKind;
  readonly targetScope: RunTargetScope;
  readonly maxRecords?: number;
  readonly sampleSeed?: string;
  readonly primaryRunId?: string;
  readonly provider: LlmProviderName;
  readonly modelId: string;
  readonly modelProfileId?: string;
  readonly thinkingLevel: string;
  readonly serviceTier?: ServiceTier;
  readonly batchFallbackTier?: BatchFallbackTier;
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
  readonly stream?: boolean;
  readonly concurrency: number;
  readonly minDelayMs: number;
  readonly budgetCapUsd: number;
  readonly confirmedEstimate?: ConfirmedRunEstimate;
  readonly departureReason?: string;
  readonly sampleId?: string;
  readonly sourceRunId?: string;
  readonly skipPreRunBackup?: boolean;
}

export type ControlRunAction = 'PAUSE' | 'RESUME' | 'CANCEL';

export interface RunsOverviewDto {
  readonly runs: readonly RunRecord[];
  readonly pricing: readonly PricingEntry[];
  readonly activeRunJobs: readonly JobRecord[];
  readonly activeRunCalls: readonly LlmCallRecord[];
  readonly adaptiveConcurrency?: number | null;
  readonly activeRunTelemetry?: import('@/domain/screening/run-telemetry').RunTelemetrySummary | null;
  readonly activeRunFeed?: readonly import('@/domain/screening/run-telemetry').RunFeedItem[];
  readonly activeRunFeedNextCursor?: string | null;
  readonly activeRunBatchJobs?: readonly BatchJobRecord[];
  readonly activeRunStopReason?: string | null;
}

export type ReviewQueueFilter =
  | 'NEEDS_HUMAN'
  | 'ALL_SCREENED'
  | 'UNSCREENED'
  | 'INCLUDE'
  | 'EXCLUDE'
  | 'HUMAN_REVIEWED'
  | 'DISAGREEMENT_V1'
  | 'REPEAT_DISAGREEMENT'
  | 'BENCHMARK'
  | 'PILOT_SAMPLE';

export type ReviewQueueSort = 'NEEDS_HUMAN_FIRST' | 'NEWEST_RESULT' | 'TITLE';

export interface ReviewQueuePageMetaDto {
  readonly limit: number;
  readonly cursor: string | null;
  readonly nextCursor: string | null;
  readonly prevCursor: string | null;
  readonly totalFiltered: number;
  readonly positionOffset: number;
  readonly targetRecordFound?: boolean;
  readonly targetRecordIndexInPage?: number | null;
}

export interface ReviewQueueItemDto {
  readonly record: CanonicalRecord;
  readonly status: EffectiveScreeningStatus;
  readonly tags: readonly string[];
  readonly referenceDecision: ReferenceDecision | null;
  readonly disagreesWithV1: boolean;
  readonly disagreesWithRepeat?: boolean;
  readonly repeatDecision?: ScreeningDecision | null;
  readonly repeatPrimaryCode?: ExclusionCode | null;
  readonly activeFile?: StoredFile | null;
  readonly fullTextPages?: readonly FilePageText[];
  readonly fullTextNeedsCheck?: boolean;
}

export interface ReviewQueueCountsDto {
  readonly totalCanonical: number;
  readonly screenedCount: number;
  readonly unscreenedCount: number;
  readonly includedCount: number;
  readonly excludedCount: number;
  readonly needsHumanCount: number;
  readonly humanReviewedCount: number;
  readonly modelOnlyCount?: number;
  readonly humanOverriddenCount?: number;
  readonly disagreementWithV1Count: number;
  readonly repeatDisagreementCount?: number;
  readonly benchmarkCount: number;
  readonly pilotSampleCount?: number;
  readonly excludedByCode?: Readonly<Record<string, number>>;
  readonly needsHumanByReason?: Readonly<Record<string, number>>;
}

export interface ReviewQueuePageResult {
  readonly items: readonly ReviewQueueItemDto[];
  readonly page: ReviewQueuePageMetaDto;
  readonly counts: ReviewQueueCountsDto;
}

export interface Stage1ReviewWorkbenchDto {
  readonly stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly counts: ReviewQueueCountsDto;
  readonly items: readonly ReviewQueueItemDto[];
  readonly page?: ReviewQueuePageMetaDto;
  readonly recentHumanDecisions: readonly HumanDecision[];
  readonly activeProtocolVersionId?: string;
  readonly activeProtocolSemver?: string;
  readonly availableProtocols?: ReadonlyArray<{
    readonly id: string;
    readonly semver: string;
    readonly versionNumber: number;
    readonly status: string;
  }>;
  readonly pilotRecordIds?: readonly string[];
}

export interface RecordHumanStage1DecisionInput {
  readonly recordId: string;
  readonly stage?: 'STAGE_1' | 'STAGE_2';
  readonly decision: ScreeningDecision;
  readonly exclusionCodes: readonly ExclusionCode[];
  readonly mode?: HumanDecisionMode;
  readonly rationale?: string;
  readonly protocolVersionId?: string | null;
}

export interface RecordHumanStage3DecisionInput {
  readonly recordId: string;
  readonly qaScores: Readonly<Partial<Record<Stage3ItemKey, number>>>;
  readonly mode?: HumanDecisionMode;
  readonly blind?: boolean;
  readonly rationale?: string;
  readonly protocolVersionId?: string | null;
}

export interface RederiveRunSummaryDto {
  readonly runId: string;
  readonly recordsRederived: number;
  readonly stageResultsCreated: number;
}

export interface RecoverNotAssessedSummaryDto {
  readonly runId: string;
  readonly checkedCount: number;
  readonly recoveredCount: number;
  readonly stillNotAssessedCount: number;
  readonly skippedHumanDecidedCount: number;
  readonly reconciledCompletedJobs: number;
  readonly reconciledFailedJobs: number;
}

export interface ExecuteRunStepResultDto {
  readonly run: RunRecord;
  readonly jobsProcessed: number;
  readonly latestStageResult: StageResult | null;
}

export type {
  LlmCallAttemptDto,
  RunCallDetailDto,
  RunCallDetailQuoteDto,
  RunCallDetailRecord,
} from './run-call-detail-dto';

