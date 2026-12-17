import type { PastUsageSummary } from '@/domain/screening/prompt-and-cost';
import type { RunRetryCandidatesReport } from './screening-run-retry-types';
import type {
  ApiModelSnapshot, ConnectionTestRecord, HumanDecision, JobRecord, JobStatus,
  LlmCallRecord, ModelAvailabilityStatus, ModelPrice, ModelSpec,
  PricingEntry, ProjectStageSettings, RunRecord, RunStatus, RunThinkingLevel,
  ScreeningStage, ServiceTier, StageGroup, StageResult, StageSettingsInput, TokenCountRecord,
} from '@/domain/screening/types';
import type {
  BatchLlmProviderPort,
  BatchResultLine,
  BatchStatusResult,
  BatchSubmitParams,
  BatchSubmitResult,
  RemoteBatchState,
  ScreeningBatchJobsPort,
} from './screening-batch-types';
import type {
  ApiModelSummary,
  LlmGenerateRequest,
  LlmGenerateResponse,
} from './screening-llm-types';

export type {
  ApiModelSummary,
  BatchLlmProviderPort,
  BatchResultLine,
  BatchStatusResult,
  BatchSubmitParams,
  BatchSubmitResult,
  LlmGenerateRequest,
  LlmGenerateResponse,
  RemoteBatchState,
};

export interface LlmProviderPort {
  generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse>;
  listApiModels?(fetchFn?: typeof fetch): Promise<ApiModelSummary[]>;
}

export interface ScreeningRepositoryPort extends ScreeningBatchJobsPort {
  listModelSpecs(): ModelSpec[];
  findModelSpec(modelId: string, version?: number): ModelSpec | null;
  listModelSpecVersions(modelId: string): ModelSpec[];
  upsertModelSpec(spec: ModelSpec): ModelSpec;

  listModelPrices(): ModelPrice[];
  findModelPrices(modelId: string): ModelPrice[];
  upsertModelPrice(price: ModelPrice): void;

  listPricing(): PricingEntry[];
  findPricingByModel(modelId: string): PricingEntry | null;
  upsertPricing(entry: PricingEntry): void;

  getProjectStageSettings(projectId: string, stageGroup: StageGroup): ProjectStageSettings | null;
  listProjectStageSettingsVersions(projectId: string, stageGroup: StageGroup): ProjectStageSettings[];
  saveProjectStageSettings(
    projectId: string,
    stageGroup: StageGroup,
    input: StageSettingsInput,
    changedBy?: string
  ): ProjectStageSettings;

  insertConnectionTest(record: ConnectionTestRecord): void;
  listRecentConnectionTests(limit?: number): ConnectionTestRecord[];

  insertApiModelsSnapshot(models: readonly ApiModelSummary[]): void;
  listLatestApiModels(): ApiModelSnapshot[];
  findLatestApiModel(modelId: string): ApiModelSnapshot | null;
  getModelAvailability(modelId: string): ModelAvailabilityStatus;

  listRuns(projectId: string): RunRecord[];
  findRunById(projectId: string, runId: string): RunRecord | null;
  insertRunWithJobs(
    projectId: string,
    run: RunRecord,
    jobs: readonly JobRecord[]
  ): void;
  updateRunStatusAndCounters(
    projectId: string,
    runId: string,
    patch: Partial<
      Pick<
        RunRecord,
        | 'status'
        | 'spentUsd'
        | 'startedAt'
        | 'finishedAt'
        | 'budgetCapUsd'
      >
    >
  ): void;
  reconcileRunCounters(
    projectId: string,
    runId: string,
    values: {
      readonly completedJobs: number;
      readonly failedJobs: number;
      readonly spentUsd: number;
      readonly status: RunStatus;
      readonly finishedAt: string | null;
    }
  ): void;
  incrementRunCounters(
    projectId: string,
    runId: string,
    deltas: {
      readonly completedJobs?: number;
      readonly failedJobs?: number;
      readonly spentUsd?: number;
    }
  ): void;
  sumLlmCallsCostByRun(projectId: string, runId: string): number;
  countActiveJobs(projectId: string, runId: string): number;

  listJobsByRun(projectId: string, runId: string): JobRecord[];
  claimNextQueuedJob(
    projectId: string,
    runId: string,
    nowIso: string,
    claimedBy?: string,
    fallbackModeOnly?: boolean
  ): JobRecord | null;
  updateJobStatus(
    projectId: string,
    jobId: string,
    patch: {
      readonly status: JobStatus;
      readonly attempts?: number;
      readonly lastError?: string | null;
      readonly lastErrorCode?: string | null;
      readonly updatedAt: string;
    }
  ): void;
  cancelQueuedJobsForRun(
    projectId: string,
    runId: string,
    nowIso: string
  ): void;
  retryFailedJobs(
    projectId: string,
    runId: string,
    nowIso: string,
    includeTechnicalErrors?: boolean
  ): number;
  retryRecoverableJobs?(
    projectId: string,
    runId: string,
    nowIso: string,
    includeTechnicalErrors?: boolean
  ): { readonly totalRetried: number; readonly failedRetried: number; readonly completedRetried: number };
  findRetryCandidates?(projectId: string, runId: string): RunRetryCandidatesReport;
  requeueJobs?(
    projectId: string,
    runId: string,
    jobIds: readonly string[],
    nowIso: string,
    newConcurrency?: number
  ): { readonly requeuedCount: number };
  updateRunMaxOutputTokens?(projectId: string, runId: string, maxOutputTokens: number): void;
  resetStaleRunningJobs(
    projectId: string,
    staleBeforeIso: string,
    nowIso: string,
    runId?: string
  ): number;
  resetAbandonedRunningJobs(
    projectId: string,
    currentPid: number,
    nowIso: string
  ): { resetCount: number; jobIds: string[] };

  insertLlmCall(projectId: string, call: LlmCallRecord): void;
  listLlmCallsByRun(projectId: string, runId: string): LlmCallRecord[];
  getPastUsageStats(
    projectId: string,
    params: {
      readonly stage: ScreeningStage;
      readonly modelId: string;
      readonly serviceTier?: ServiceTier;
      readonly thinkingLevel: RunThinkingLevel;
    }
  ): PastUsageSummary;

  insertStageResult(projectId: string, result: StageResult): void;
  listStageResults(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | undefined,
    protocolVersionId: string
  ): StageResult[];
  listStageResultsSummary?(projectId: string, stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | undefined, protocolVersionId: string): StageResult[];
  listStageResultsSummaryForRecords?(projectId: string, stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3', recordIds: readonly string[], protocolVersionId: string): StageResult[];
  listAllStageResultsAcrossVersions(
    projectId: string,
    stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    includeRepeat?: boolean
  ): StageResult[];
  listRepeatRunStageResults(
    projectId: string,
    stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'
  ): StageResult[];
  listStageResultsByRun(projectId: string, runId: string): StageResult[];

  insertHumanDecision(projectId: string, decision: HumanDecision): void;
  listHumanDecisions(projectId: string, stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'): HumanDecision[];
  listHumanDecisionsForRecords?(projectId: string, stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3', recordIds: readonly string[]): HumanDecision[];
  findTokenCount(projectId: string, modelId: string, stage: string, recordId: string, promptSha256: string): TokenCountRecord | null;
  listTokenCounts(projectId: string, modelId: string, stage: string, promptSha256: string, recordIds: readonly string[]): TokenCountRecord[];
  insertTokenCount(projectId: string, record: TokenCountRecord): void;

  getReviewQueuePage(
    projectId: string,
    options: {
      readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
      readonly protocolVersionId: string;
      readonly s1SourcePvId?: string;
      readonly s2SourcePvId?: string;
      readonly s3SourcePvId?: string;
      readonly filter: import('@/application/use-cases/screening-dto').ReviewQueueFilter;
      readonly subFilter?: string;
      readonly query?: string;
      readonly sort: import('@/application/use-cases/screening-dto').ReviewQueueSort;
      readonly limit: number;
      readonly cursor?: string;
      readonly targetRecordId?: string;
      readonly recordIds?: readonly string[];
    }
  ): import('@/application/use-cases/screening-dto').ReviewQueuePageResult;

  getReviewQueueCounts(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    s1SourcePvId?: string,
    s2SourcePvId?: string,
    s3SourcePvId?: string
  ): import('@/application/use-cases/screening-dto').ReviewQueueCountsDto;

  queryStageDecisionsExportBatch(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    options: {
      readonly filter?: import('@/application/use-cases/screening-dto').ReviewQueueFilter;
      readonly subFilter?: string;
      readonly query?: string;
      readonly afterRecordId?: string;
      readonly limit: number;
      readonly s1SourcePvId?: string;
      readonly s2SourcePvId?: string;
      readonly s3SourcePvId?: string;
    }
  ): Record<string, unknown>[];

  iterateStageDecisionsExport?(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    options: {
      readonly filter?: import('@/application/use-cases/screening-dto').ReviewQueueFilter;
      readonly subFilter?: string; readonly query?: string;
      readonly s1SourcePvId?: string; readonly s2SourcePvId?: string; readonly s3SourcePvId?: string;
    }
  ): IterableIterator<Record<string, unknown>>;

  countStageDecisionsExport?(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    options: {
      readonly filter?: import('@/application/use-cases/screening-dto').ReviewQueueFilter;
      readonly subFilter?: string;
      readonly query?: string;
      readonly excludeLowQuality?: boolean;
      readonly s1SourcePvId?: string;
      readonly s2SourcePvId?: string;
      readonly s3SourcePvId?: string;
    }
  ): number;

  getRunOutcomeCounts?(projectId: string, runId: string): import('@/domain/screening/run-telemetry').RunOutcomeCountsInput;
  listRecentRunFeedItems?(
    projectId: string,
    runId: string,
    limitOrOptions?: number | import('@/infra/repositories/screening-run-telemetry-repository').RunFeedOptions
  ): import('@/domain/screening/run-telemetry').RunFeedItem[];
  getRunCallDetailById?(projectId: string, runId: string, callId: string): import('@/application/use-cases/run-call-detail-dto').RunCallDetailRecord | null;
  getLatestRunCallDetailByRecord?(projectId: string, runId: string, recordId: string): import('@/application/use-cases/run-call-detail-dto').RunCallDetailRecord | null;
  listRunCallAttemptsForRecord?(projectId: string, runId: string, recordId: string): import('@/application/use-cases/run-call-detail-dto').LlmCallAttemptDto[];
  getRunTelemetryCalls?(projectId: string, runId: string): import('@/domain/screening/run-telemetry').RunTelemetryCallInput[];
  getRunJobCounts?(projectId: string, runId: string): { readonly running: number; readonly queued: number; readonly failed: number; readonly completed: number; readonly total: number };
  getRunOverviewJobs?(projectId: string, runId: string, previewLimit?: number): JobRecord[];
  getRecentLlmCallsPreview?(projectId: string, runId: string, limit?: number): LlmCallRecord[];
}
