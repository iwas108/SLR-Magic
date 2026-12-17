import type Database from 'better-sqlite3';
import type { ApiModelSummary, ScreeningRepositoryPort } from '@/application/ports';
import type {
  ApiModelSnapshot, ConnectionTestRecord, HumanDecision, JobRecord, JobStatus, LlmCallRecord,
  ModelAvailabilityStatus, ModelPrice, ModelSpec, PricingEntry, ProjectStageSettings,
  RunRecord, RunStatus, StageGroup, StageResult, StageSettingsInput, TokenCountRecord,
} from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import { ScreeningModelsRepository } from './screening-models-repository';
import { ScreeningTokenCountsRepository } from './screening-token-counts-repository';
import { ScreeningHumanDecisionsRepository } from './screening-human-decisions-repository';
import { ConnectionTestRepository } from './connection-test-repository';
import { ApiModelsRepository } from './api-models-repository';
import { ProjectStageSettingsRepository } from './project-stage-settings-repository';
import { ScreeningRunsRepository } from './screening-runs-repository';
import { ScreeningBatchJobsRepository } from './screening-batch-jobs-repository';
import { ScreeningReviewRepository } from './screening-review-repository';
import { ScreeningRunTelemetryRepository } from './screening-run-telemetry-repository';
import { ScreeningStageResultsRepository } from './screening-stage-results-repository';
import { listHumanDecisionsForRecordsQuery, listStageResultsSummaryForRecordsQuery } from './screening-targeted-queries';
import type { RunFeedItem, RunOutcomeCountsInput, RunTelemetryCallInput } from '@/domain/screening/run-telemetry';
import type {
  ReviewQueueCountsDto,
  ReviewQueueFilter,
  ReviewQueuePageResult,
  ReviewQueueSort,
} from '@/application/use-cases/screening-dto';

export class SqliteScreeningRepository implements ScreeningRepositoryPort {
  private readonly modelsRepo: ScreeningModelsRepository;
  private readonly tokenCountsRepo: ScreeningTokenCountsRepository;
  private readonly humanDecisionsRepo: ScreeningHumanDecisionsRepository;
  private readonly connectionTestsRepo: ConnectionTestRepository;
  private readonly apiModelsRepo: ApiModelsRepository;
  private readonly stageSettingsRepo: ProjectStageSettingsRepository;
  private readonly runsRepo: ScreeningRunsRepository;
  private readonly batchJobsRepo: ScreeningBatchJobsRepository;
  private readonly reviewRepo: ScreeningReviewRepository;
  private readonly telemetryRepo: ScreeningRunTelemetryRepository;
  private readonly stageResultsRepo: ScreeningStageResultsRepository;

  constructor(
    private readonly db: DrizzleDb,
    private readonly sqlite: Database.Database
  ) {
    this.modelsRepo = new ScreeningModelsRepository(db, { readOnly: sqlite.readonly });
    this.tokenCountsRepo = new ScreeningTokenCountsRepository(db);
    this.humanDecisionsRepo = new ScreeningHumanDecisionsRepository(db);
    this.connectionTestsRepo = new ConnectionTestRepository(db);
    this.apiModelsRepo = new ApiModelsRepository(db);
    this.stageSettingsRepo = new ProjectStageSettingsRepository(db);
    this.runsRepo = new ScreeningRunsRepository(db, sqlite);
    this.batchJobsRepo = new ScreeningBatchJobsRepository(db, sqlite);
    this.reviewRepo = new ScreeningReviewRepository(sqlite);
    this.telemetryRepo = new ScreeningRunTelemetryRepository(sqlite);
    this.stageResultsRepo = new ScreeningStageResultsRepository(db);
  }

  listModelSpecs(): ModelSpec[] { return this.modelsRepo.listAllModelSpecs(); }
  findModelSpec(modelId: string, version?: number): ModelSpec | null { return this.modelsRepo.findModelSpec(modelId, version); }
  listModelSpecVersions(modelId: string): ModelSpec[] { return this.modelsRepo.listModelSpecVersions(modelId); }
  upsertModelSpec(spec: ModelSpec): ModelSpec { return this.modelsRepo.upsertModelSpec(spec); }

  listModelPrices(): ModelPrice[] {
    return this.modelsRepo.listAllModelSpecs().flatMap((s) => this.modelsRepo.findModelPrices(s.modelId));
  }
  findModelPrices(modelId: string): ModelPrice[] { return this.modelsRepo.findModelPrices(modelId); }
  upsertModelPrice(price: ModelPrice): void { this.modelsRepo.upsertModelPrice(price); }

  listPricing(): PricingEntry[] { return this.modelsRepo.listPricing(); }
  findPricingByModel(modelId: string): PricingEntry | null { return this.modelsRepo.findPricingByModel(modelId); }
  upsertPricing(entry: PricingEntry): void { this.modelsRepo.upsertPricing(entry); }

  getProjectStageSettings(projectId: string, stageGroup: StageGroup): ProjectStageSettings | null {
    return this.stageSettingsRepo.getLatest(projectId, stageGroup);
  }
  listProjectStageSettingsVersions(projectId: string, stageGroup: StageGroup): ProjectStageSettings[] {
    return this.stageSettingsRepo.listVersions(projectId, stageGroup);
  }
  saveProjectStageSettings(
    projectId: string,
    stageGroup: StageGroup,
    input: StageSettingsInput,
    changedBy?: string
  ): ProjectStageSettings {
    return this.stageSettingsRepo.save(projectId, stageGroup, input, changedBy);
  }

  insertConnectionTest(record: ConnectionTestRecord): void {
    this.connectionTestsRepo.insert(record);
  }

  listRecentConnectionTests(limit = 5): ConnectionTestRecord[] {
    return this.connectionTestsRepo.listRecent(limit);
  }

  insertApiModelsSnapshot(models: readonly ApiModelSummary[]): void {
    this.apiModelsRepo.insertSnapshot(models, new Date().toISOString());
  }

  listLatestApiModels(): ApiModelSnapshot[] {
    return this.apiModelsRepo.listLatest();
  }

  findLatestApiModel(modelId: string): ApiModelSnapshot | null { return this.apiModelsRepo.findLatestByModel(modelId); }
  getModelAvailability(modelId: string): ModelAvailabilityStatus { return this.apiModelsRepo.getModelAvailability(this.modelsRepo, modelId); }
  listRuns(projectId: string): RunRecord[] { return this.runsRepo.listRuns(projectId); }
  findRunById(projectId: string, runId: string): RunRecord | null { return this.runsRepo.findRunById(projectId, runId); }
  insertRunWithJobs(projectId: string, run: RunRecord, jobs: readonly JobRecord[]): void { this.runsRepo.insertRunWithJobs(projectId, run, jobs); }
  updateRunStatusAndCounters(projectId: string, runId: string, patch: Partial<Pick<RunRecord, 'status' | 'spentUsd' | 'startedAt' | 'finishedAt' | 'budgetCapUsd'>>): void {
    this.runsRepo.updateRunStatusAndCounters(projectId, runId, patch);
  }
  reconcileRunCounters(projectId: string, runId: string, values: { readonly completedJobs: number; readonly failedJobs: number; readonly spentUsd: number; readonly status: RunStatus; readonly finishedAt: string | null }): void {
    this.runsRepo.reconcileRunCounters(projectId, runId, values);
  }
  incrementRunCounters(projectId: string, runId: string, deltas: { readonly completedJobs?: number; readonly failedJobs?: number; readonly spentUsd?: number }): void {
    this.runsRepo.incrementRunCounters(projectId, runId, deltas);
  }
  sumLlmCallsCostByRun(projectId: string, runId: string): number { return this.runsRepo.sumLlmCallsCostByRun(projectId, runId); }
  getPastUsageStats(
    projectId: string,
    params: {
      readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4';
      readonly modelId: string;
      readonly serviceTier?: 'standard' | 'flex' | 'batch';
      readonly thinkingLevel: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
    }
  ) {
    return this.runsRepo.getPastUsageStats(projectId, params);
  }
  countActiveJobs(projectId: string, runId: string): number { return this.runsRepo.countActiveJobs(projectId, runId); }
  listJobsByRun(projectId: string, runId: string): JobRecord[] { return this.runsRepo.listJobsByRun(projectId, runId); }
  claimNextQueuedJob(projectId: string, runId: string, nowIso: string, claimedBy = 'worker', fallbackModeOnly = false): JobRecord | null {
    return this.runsRepo.claimNextQueuedJob(projectId, runId, nowIso, claimedBy, fallbackModeOnly);
  }
  updateJobStatus(projectId: string, jobId: string, patch: { readonly status: JobStatus; readonly attempts?: number; readonly lastError?: string | null; readonly updatedAt: string }): void {
    this.runsRepo.updateJobStatus(projectId, jobId, patch);
  }
  cancelQueuedJobsForRun(projectId: string, runId: string, nowIso: string): void { this.runsRepo.cancelQueuedJobsForRun(projectId, runId, nowIso); }
  retryFailedJobs(projectId: string, runId: string, nowIso: string, includeTechnicalErrors?: boolean): number {
    return this.runsRepo.retryFailedJobs(projectId, runId, nowIso, includeTechnicalErrors);
  }
  retryRecoverableJobs(projectId: string, runId: string, nowIso: string, includeTechnicalErrors?: boolean) {
    return this.runsRepo.retryRecoverableJobs(projectId, runId, nowIso, includeTechnicalErrors);
  }
  findRetryCandidates(projectId: string, runId: string) {
    return this.runsRepo.findRetryCandidates(projectId, runId);
  }
  requeueJobs(projectId: string, runId: string, jobIds: readonly string[], nowIso: string, newConcurrency?: number) {
    return this.runsRepo.requeueJobs(projectId, runId, jobIds, nowIso, newConcurrency);
  }
  updateRunMaxOutputTokens(projectId: string, runId: string, maxOutputTokens: number): void {
    this.runsRepo.updateRunMaxOutputTokens(projectId, runId, maxOutputTokens);
  }
  resetStaleRunningJobs(projectId: string, staleBeforeIso: string, nowIso: string, runId?: string): number { return this.runsRepo.resetStaleRunningJobs(projectId, staleBeforeIso, nowIso, runId); }
  resetAbandonedRunningJobs(projectId: string, currentPid: number, nowIso: string): { resetCount: number; jobIds: string[] } {
    return this.runsRepo.resetAbandonedRunningJobs(projectId, currentPid, nowIso);
  }
  claimJobsForBatch(p: string, ids: readonly string[], bId: string, t: string) { this.batchJobsRepo.claimJobsForBatch(p, ids, bId, t); }
  requeueJobForLiveFallback(p: string, jId: string, t: string) { this.batchJobsRepo.requeueJobForLiveFallback(p, jId, t); }
  insertBatchJob(p: string, bj: import('@/domain/screening/types').BatchJobRecord) { this.batchJobsRepo.insertBatchJob(p, bj); }
  updateBatchJob(p: string, id: string, patch: Parameters<ScreeningBatchJobsRepository['updateBatchJob']>[2]) { this.batchJobsRepo.updateBatchJob(p, id, patch); }
  findBatchJobById(p: string, id: string) { return this.batchJobsRepo.findBatchJobById(p, id); }
  listBatchJobsByRun(p: string, rId: string) { return this.batchJobsRepo.listBatchJobsByRun(p, rId); }
  insertLlmCall(projectId: string, call: LlmCallRecord): void { this.runsRepo.insertLlmCall(projectId, call); }
  listLlmCallsByRun(projectId: string, runId: string): LlmCallRecord[] { return this.runsRepo.listLlmCallsByRun(projectId, runId); }

  insertStageResult(projectId: string, result: StageResult): void {
    this.stageResultsRepo.insertStageResult(projectId, result);
  }

  listStageResults(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | undefined,
    protocolVersionId: string
  ): StageResult[] {
    return this.stageResultsRepo.listStageResults(projectId, stage, protocolVersionId);
  }
  listStageResultsSummary(projectId: string, stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | undefined, protocolVersionId: string): StageResult[] {
    return this.stageResultsRepo.listStageResultsSummary(projectId, stage, protocolVersionId);
  }
  listStageResultsSummaryForRecords(projectId: string, stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3', recordIds: readonly string[], protocolVersionId: string): StageResult[] { return listStageResultsSummaryForRecordsQuery(this.db, projectId, stage, recordIds, protocolVersionId); }

  listAllStageResultsAcrossVersions(
    projectId: string,
    stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    includeRepeat = false
  ): StageResult[] {
    return this.stageResultsRepo.listAllStageResultsAcrossVersions(projectId, stage, includeRepeat);
  }

  listRepeatRunStageResults(
    projectId: string,
    stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'
  ): StageResult[] {
    return this.stageResultsRepo.listRepeatRunStageResults(projectId, stage);
  }

  listStageResultsByRun(projectId: string, runId: string): StageResult[] {
    return this.stageResultsRepo.listStageResultsByRun(projectId, runId);
  }

  insertHumanDecision(projectId: string, decision: HumanDecision): void {
    this.humanDecisionsRepo.insertHumanDecision(projectId, decision);
  }

  listHumanDecisions(projectId: string, stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'): HumanDecision[] {
    return this.humanDecisionsRepo.listHumanDecisions(projectId, stage);
  }
  listHumanDecisionsForRecords(projectId: string, stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3', recordIds: readonly string[]): HumanDecision[] { return listHumanDecisionsForRecordsQuery(this.db, projectId, stage, recordIds); }

  findTokenCount(
    projectId: string,
    modelId: string,
    stage: string,
    recordId: string,
    promptSha256: string
  ): TokenCountRecord | null {
    return this.tokenCountsRepo.findTokenCount(projectId, modelId, stage, recordId, promptSha256);
  }

  listTokenCounts(
    projectId: string,
    modelId: string,
    stage: string,
    promptSha256: string,
    recordIds: readonly string[]
  ): TokenCountRecord[] {
    return this.tokenCountsRepo.listTokenCounts(projectId, modelId, stage, promptSha256, recordIds);
  }

  insertTokenCount(projectId: string, record: TokenCountRecord): void {
    this.tokenCountsRepo.insertTokenCount(projectId, record);
  }

  getReviewQueuePage(
    projectId: string,
    options: {
      readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
      readonly protocolVersionId: string;
      readonly filter: ReviewQueueFilter;
      readonly subFilter?: string;
      readonly query?: string;
      readonly sort: ReviewQueueSort;
      readonly limit: number;
      readonly cursor?: string;
      readonly targetRecordId?: string;
    }
  ): ReviewQueuePageResult {
    return this.reviewRepo.getReviewQueuePage(projectId, options);
  }

  getReviewQueueCounts(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    s1SourcePvId?: string,
    s2SourcePvId?: string,
    s3SourcePvId?: string
  ): ReviewQueueCountsDto {
    return this.reviewRepo.getReviewQueueCounts(projectId, stage, protocolVersionId, false, s1SourcePvId, s2SourcePvId, s3SourcePvId);
  }

  queryStageDecisionsExportBatch(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    options: Parameters<ScreeningRepositoryPort['queryStageDecisionsExportBatch']>[3]
  ): Record<string, unknown>[] {
    return this.reviewRepo.queryStageDecisionsExportBatch(projectId, stage, protocolVersionId, options);
  }
  iterateStageDecisionsExport(
    projectId: string, stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3', protocolVersionId: string,
    options: Parameters<NonNullable<ScreeningRepositoryPort['iterateStageDecisionsExport']>>[3]
  ): IterableIterator<Record<string, unknown>> {
    return this.reviewRepo.iterateStageDecisionsExport(projectId, stage, protocolVersionId, options);
  }

  countStageDecisionsExport(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    options: Parameters<NonNullable<ScreeningRepositoryPort['countStageDecisionsExport']>>[3]
  ): number {
    return this.reviewRepo.countStageDecisionsExport(projectId, stage, protocolVersionId, options);
  }

  getRunOutcomeCounts(projectId: string, runId: string): RunOutcomeCountsInput { return this.telemetryRepo.getRunOutcomeCounts(projectId, runId); }
  listRecentRunFeedItems(projectId: string, runId: string, limitOrOptions: number | import('./screening-run-telemetry-repository').RunFeedOptions = 50): RunFeedItem[] {
    return this.telemetryRepo.listRecentRunFeedItems(projectId, runId, limitOrOptions);
  }
  getRunCallDetailById(projectId: string, runId: string, callId: string) { return this.telemetryRepo.getRunCallDetailById(projectId, runId, callId); }
  getLatestRunCallDetailByRecord(projectId: string, runId: string, recordId: string) { return this.telemetryRepo.getLatestRunCallDetailByRecord(projectId, runId, recordId); }
  listRunCallAttemptsForRecord(projectId: string, runId: string, recordId: string) { return this.telemetryRepo.listRunCallAttemptsForRecord(projectId, runId, recordId); }
  getRunTelemetryCalls(projectId: string, runId: string): RunTelemetryCallInput[] { return this.telemetryRepo.getRunTelemetryCalls(projectId, runId); }
  getRunJobCounts(projectId: string, runId: string) { return this.telemetryRepo.getRunJobCounts(projectId, runId); }
  getRunOverviewJobs(projectId: string, runId: string, previewLimit = 150): JobRecord[] { return this.telemetryRepo.getRunOverviewJobs(projectId, runId, previewLimit); }
  getRecentLlmCallsPreview(projectId: string, runId: string, limit = 50): LlmCallRecord[] { return this.telemetryRepo.getRecentLlmCallsPreview(projectId, runId, limit); }
}
