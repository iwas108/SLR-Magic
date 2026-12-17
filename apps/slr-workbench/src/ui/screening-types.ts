import type {
  FilePageText,
  StoredFile,
} from '@/domain/fulltext/fulltext-rules';
import type {
  FileCheckDecisionRecord,
  FileCheckRecord,
} from '@/domain/fulltext/pdf-checks';
import type {
  CanonicalRecord,
  ReferenceDecision,
} from '@/domain/identification/types';
import type { ProtocolStatus } from '@/domain/protocol/protocol-version';
import type {
  BatchFallbackTier,
  BatchJobRecord,
  EffectiveScreeningStatus,
  ExclusionCode,
  HumanDecision,
  HumanDecisionMode,
  JobRecord,
  LlmCallRecord,
  LlmProviderName,
  PricingEntry,
  RunKind,
  RunRecord,
  RunThinkingLevel,
  ScreeningDecision,
  ServiceTier,
  Stage3ItemKey,
  StageResult,
} from '@/domain/screening/types';

export type ScreeningStageUi = 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
export type RunStageUi = 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4';

export type RunTargetScopeUi =
  | 'ALL_UNSCREENED'
  | 'RANDOM_SAMPLE'
  | 'REPEAT_SAMPLE'
  | 'ALL_CANONICAL'
  | 'NOT_ASSESSED_ONLY'
  | 'BENCHMARK_ONLY'
  | 'CUSTOM_LIMIT'
  | 'STAGE2_PILOT_82'
  | 'STAGE3_4_PILOT';

export interface Stage1RunPreviewUiDto {
  readonly protocolVersionId: string;
  readonly protocolSemver: string;
  readonly protocolStatus: ProtocolStatus;
  readonly stage?: RunStageUi;
  readonly targetRecordCount: number;
  readonly estimatedInputTokens: number;
  readonly estimatedOutputTokens: number;
  readonly estimatedCostUsd: number;
  readonly worstCaseCostUsd?: number | null;
  readonly promptSha256: string;
  readonly schemaSha256: string;
  readonly confirmationHash?: string | null;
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
  readonly sampleStrata?: ReadonlyArray<{ readonly arm: string; readonly populationCount: number; readonly selectedCount: number }> | null;
  readonly skippedRecords?: ReadonlyArray<{ readonly recordId: string; readonly title: string; readonly reason: string }> | null;
  readonly missingPdfSkippedCount?: number;
  readonly sampleId?: string | null;
  readonly sourceRunId?: string | null;
}

export interface RetryRunPreviewDto {
  readonly runId: string;
  readonly stage: RunStageUi;
  readonly protocolVersionId: string;
  readonly protocolSemver?: string;
  readonly modelId: string;
  readonly provider: string;
  readonly serviceTier: ServiceTier;
  readonly thinkingLevel: RunThinkingLevel;
  readonly temperature: number | null;
  readonly maxOutputTokens: number | null;
  readonly stream: boolean;
  readonly concurrency: number;
  readonly totalCandidates: number;
  readonly retryableCount: number;
  readonly skippedCount: number;
  readonly skippedReasons: {
    readonly humanDecision: number;
    readonly validResult: number;
    readonly missingDerivative: number;
  };
  readonly estimatedInputTokens: number;
  readonly estimatedOutputTokens: number;
  readonly estimatedCostUsd: number;
  readonly worstCaseCostUsd: number;
  readonly estimateSourceLabel: string;
  readonly anyRunActive: boolean;
}

export interface StartStage1RunUiInput {
  readonly stage?: RunStageUi;
  readonly protocolVersionId: string;
  readonly runKind: RunKind;
  readonly provider: LlmProviderName;
  readonly modelId: string;
  readonly modelProfileId?: string;
  readonly thinkingLevel: RunThinkingLevel;
  readonly serviceTier?: ServiceTier;
  readonly batchFallbackTier?: BatchFallbackTier | null;
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
  readonly stream?: boolean;
  readonly concurrency: number;
  readonly minDelayMs: number;
  readonly budgetCapUsd: number;
  readonly targetScope: RunTargetScopeUi;
  readonly maxRecords?: number;
  readonly sampleSeed?: string;
  readonly primaryRunId?: string;
  readonly sampleId?: string;
  readonly sourceRunId?: string;
  readonly confirmedEstimate?: { readonly estimatedCostUsd: number; readonly confirmationHash: string };
  readonly departureReason?: string;
  readonly skipPreRunBackup?: boolean;
}

export interface RunsOverviewUiDto {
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

export type ReviewQueueFilterUi =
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

export interface ReviewQueueCountsUiDto {
  readonly totalCanonical: number;
  readonly screenedCount: number;
  readonly unscreenedCount: number;
  readonly includedCount: number;
  readonly excludedCount: number;
  readonly needsHumanCount: number;
  readonly humanReviewedCount: number;
  readonly disagreementWithV1Count: number;
  readonly repeatDisagreementCount?: number;
  readonly benchmarkCount: number;
  readonly pilotSampleCount?: number;
  readonly excludedByCode?: Readonly<Record<string, number>>;
  readonly needsHumanByReason?: Readonly<Record<string, number>>;
}

export interface ReviewQueuePageMetaUiDto {
  readonly cursor: string | null;
  readonly nextCursor: string | null;
  readonly prevCursor: string | null;
  readonly limit: number;
  readonly hasMore: boolean;
  readonly totalFiltered: number;
  readonly positionOffset: number;
}

export interface ReviewQueueItemUiDto {
  readonly record: CanonicalRecord;
  readonly status: EffectiveScreeningStatus;
  readonly tags: readonly string[];
  readonly referenceDecision: ReferenceDecision | null;
  readonly disagreesWithV1: boolean;
  readonly disagreesWithRepeat?: boolean;
  readonly repeatDecision?: ScreeningDecision | null;
  readonly repeatPrimaryCode?: ExclusionCode | 'NONE' | null;
  readonly activeFile?: StoredFile | null;
  readonly fullTextPages?: readonly FilePageText[];
  readonly fullTextNeedsCheck?: boolean;
}

export interface Stage1ReviewWorkbenchUiDto {
  readonly stage?: ScreeningStageUi;
  readonly counts: ReviewQueueCountsUiDto;
  readonly items: readonly ReviewQueueItemUiDto[];
  readonly page?: ReviewQueuePageMetaUiDto;
  readonly recentHumanDecisions: readonly HumanDecision[];
  readonly activeProtocolVersionId?: string;
  readonly activeProtocolSemver?: string;
  readonly availableProtocols?: ReadonlyArray<{
    readonly id: string;
    readonly semver: string;
    readonly versionNumber?: number;
    readonly status: string;
    readonly name?: string;
    readonly isFrozen?: boolean;
  }>;
  readonly pilotRecordIds?: readonly string[];
}

export interface RecordSourceDetailUiDto {
  readonly recordId: string;
  readonly record?: CanonicalRecord | null;
  readonly latestStageResult?: StageResult | null;
  readonly latestHumanDecision?: HumanDecision | null;
  readonly activeFile: StoredFile | null;
  readonly fileCheck: FileCheckRecord | null;
  readonly fileDecision: FileCheckDecisionRecord | null;
  readonly fileNeedsCheck: boolean;
  readonly pages: ReadonlyArray<FilePageText>;
}

export interface RecordHumanStage1DecisionUiInput {
  readonly recordId: string;
  readonly stage?: 'STAGE_1' | 'STAGE_2';
  readonly decision: ScreeningDecision;
  readonly exclusionCodes: readonly ExclusionCode[];
  readonly mode?: HumanDecisionMode;
  readonly rationale?: string;
}

export interface RecordHumanStage3DecisionUiInput {
  readonly recordId: string;
  readonly qaScores: Readonly<Partial<Record<Stage3ItemKey, number>>>;
  readonly mode?: HumanDecisionMode;
  readonly rationale?: string;
}

export * from './fulltext-types';
