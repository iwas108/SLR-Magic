import type {
  BatchFallbackTier,
  ExclusionCode,
  HumanDecision,
  HumanDecisionMode,
  JobRecord,
  JobStatus,
  LlmCallRecord,
  LlmProviderName,
  ModelPrice,
  ModelSpec,
  NeedsHumanReason,
  PricingEntry,
  QuoteCheckResult,
  RunKind,
  RunRecord,
  RunStatus,
  RunThinkingLevel,
  ScreeningDecision,
  ScreeningStage,
  ServiceTier,
  Stage1DerivedResult,
  Stage1Payload,
  StageResult,
  TokenCountRecord,
} from '@/domain/screening/types';
import type {
  humanDecisionsTable,
  llmCallsTable,
  modelPricesTable,
  modelSpecsTable,
  runsTable,
  stageResultsTable,
  tokenCountsTable,
} from '../db/schema';

export function mapModelSpecRow(
  row: typeof modelSpecsTable.$inferSelect
): ModelSpec {
  return {
    id: row.id,
    modelId: row.modelId,
    version: row.version,
    allowedThinkingLevels: row.allowedThinkingLevelsJson
      ? (JSON.parse(row.allowedThinkingLevelsJson) as readonly ('minimal' | 'low' | 'medium' | 'high')[])
      : null,
    defaultThinkingLevel: (row.defaultThinkingLevel as ('minimal' | 'low' | 'medium' | 'high') | null) ?? null,
    thinkingMode: (row.thinkingMode as 'levels' | 'none') ?? 'levels',
    flexSupported: row.flexSupported as 'yes' | 'no' | 'unknown',
    outputAllowanceTokens: row.outputAllowanceTokens,
    streamingOutputTokenLimit: row.streamingOutputTokenLimit ?? null,
    thinkingAllowanceByLevel: JSON.parse(row.thinkingAllowanceByLevelJson) as Record<string, number>,
    sourceUrl: row.sourceUrl,
    retrievedAt: row.retrievedAt,
    createdAt: row.createdAt,
  };
}

export function mapModelPriceRow(
  row: typeof modelPricesTable.$inferSelect
): ModelPrice {
  return {
    modelId: row.modelId,
    tier: row.tier as ServiceTier,
    effectiveFrom: row.effectiveFrom,
    inputUsdPerMtok: row.inputUsdPerMtok,
    outputUsdPerMtok: row.outputUsdPerMtok,
    cachedInputUsdPerMtok: row.cachedInputUsdPerMtok ?? null,
    tier2ThresholdTokens: row.tier2ThresholdTokens ?? null,
    tier2InputUsdPerMtok: row.tier2InputUsdPerMtok ?? null,
    tier2OutputUsdPerMtok: row.tier2OutputUsdPerMtok ?? null,
    tier2CachedInputUsdPerMtok: row.tier2CachedInputUsdPerMtok ?? null,
    sourceUrl: row.sourceUrl,
    retrievedAt: row.retrievedAt,
  };
}

export function mapPricingRowFromPrice(price: ModelPrice): PricingEntry {
  return {
    modelId: price.modelId,
    inputUsdPerMtok: price.inputUsdPerMtok,
    outputUsdPerMtok: price.outputUsdPerMtok,
    cachedInputUsdPerMtok: price.cachedInputUsdPerMtok ?? price.inputUsdPerMtok,
    updatedAt: price.retrievedAt,
  };
}

export function mapRunRow(row: typeof runsTable.$inferSelect): RunRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    protocolVersionId: row.protocolVersionId,
    stage: row.stage as ScreeningStage,
    runKind: row.runKind as RunKind,
    provider: row.provider as LlmProviderName,
    providerLabel: formatProviderLabel(row.provider),
    modelId: row.modelId,
    thinkingLevel: row.thinkingLevel as RunThinkingLevel,
    temperature: row.temperature ?? null,
    serviceTier: (row.serviceTier as ServiceTier | null) ?? null,
    batchFallbackTier: (row.batchFallbackTier as BatchFallbackTier | null) ?? null,
    maxOutputTokens: row.maxOutputTokens ?? null,
    stream: row.stream ?? false,
    concurrency: row.concurrency,
    minDelayMs: row.minDelayMs,
    budgetCapUsd: row.budgetCapUsd,
    spentUsd: row.spentUsd,
    status: row.status as RunStatus,
    totalJobs: row.totalJobs,
    completedJobs: row.completedJobs,
    failedJobs: row.failedJobs,
    promptSha256: row.promptSha256,
    schemaSha256: row.schemaSha256,
    modelDataSha256: row.modelDataSha256 ?? null,
    pdfTokensPerPage: row.pdfTokensPerPage ?? null,
    countedInputTokens: row.countedInputTokens ?? null,
    modelSpecVersion: row.modelSpecVersion ?? null,
    projectStageSettingsVersion: row.projectStageSettingsVersion ?? null,
    departureReason: row.departureReason ?? null,
    sampleId: row.sampleId ?? null,
    sourceRunId: row.sourceRunId ?? null,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

export function formatProviderLabel(provider: string): string {
  if (provider === 'MOCK') return 'Mock (test)';
  if (provider === 'GEMINI') return 'Gemini';
  return provider;
}

export function mapJobRow(row: Record<string, unknown>): JobRecord {
  return {
    id: String(row.id),
    projectId: String(row.projectId ?? row.project_id),
    runId: String(row.runId ?? row.run_id),
    recordId: String(row.recordId ?? row.record_id),
    status: (row.status as JobStatus) ?? 'QUEUED',
    attempts: Number(row.attempts ?? 0),
    lastError: (row.lastError ?? row.last_error ?? null) as string | null,
    lastErrorCode: (row.lastErrorCode ?? row.last_error_code ?? null) as string | null,
    claimedBy: (row.claimedBy ?? row.claimed_by ?? null) as string | null,
    claimedAt: (row.claimedAt ?? row.claimed_at ?? null) as string | null,
    fallbackMode: (row.fallbackMode ?? row.fallback_mode ?? null) as 'LIVE_STREAMING' | null,
    createdAt: String(row.createdAt ?? row.created_at),
    updatedAt: String(row.updatedAt ?? row.updated_at),
  };
}

export function mapLlmCallRow(
  row: typeof llmCallsTable.$inferSelect
): LlmCallRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    runId: row.runId,
    jobId: row.jobId,
    recordId: row.recordId,
    attemptNumber: row.attemptNumber,
    provider: row.provider as LlmProviderName,
    providerLabel: formatProviderLabel(row.provider),
    modelId: row.modelId,
    thinkingLevel: row.thinkingLevel as RunThinkingLevel,
    status: (row.status as 'completed' | 'incomplete' | 'error') ?? 'completed',
    errorCode: row.errorCode ?? null,
    errorMessage: row.errorMessage ?? null,
    interactionId: row.interactionId ?? null,
    serviceTier: (row.serviceTier as ServiceTier | null) ?? null,
    temperature: row.temperature ?? null,
    maxOutputTokens: row.maxOutputTokens ?? null,
    inputMethod: (row.inputMethod as 'inline' | 'files' | 'text_only' | null) ?? null,
    pdfSha256: row.pdfSha256 ?? null,
    derivativeId: row.derivativeId ?? null,
    originalFileSha256: row.originalFileSha256 ?? null,
    uploadedFileSha256: row.uploadedFileSha256 ?? null,
    fileUri: row.fileUri ?? null,
    requestHash: row.requestHash,
    rawResponseText: row.rawResponseText,
    rawRequestJson: row.rawRequestJson ?? null,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    thinkingTokens: row.thinkingTokens,
    cachedTokens: row.cachedTokens ?? 0,
    usageJson: row.usageJson ?? null,
    costUsd: row.costUsd,
    warning: row.warning ?? null,
    durationMs: row.durationMs,
    streamed: row.streamed ?? false,
    segments: row.segments ?? 1,
    sdkVersion: row.sdkVersion ?? null,
    batchJobId: row.batchJobId ?? null,
    createdAt: row.createdAt,
  };
}

export function mapStageResultRow(
  row: typeof stageResultsTable.$inferSelect
): StageResult {
  const isNotAssessed = row.outcomeStatus === 'NOT_ASSESSED';
  return {
    id: row.id,
    projectId: row.projectId,
    runId: row.runId,
    llmCallId: row.llmCallId,
    recordId: row.recordId,
    stage: row.stage as ScreeningStage,
    payload: JSON.parse(row.payloadJson) as Stage1Payload,
    derived: JSON.parse(row.derivedJson) as Stage1DerivedResult,
    decision: isNotAssessed ? null : ((row.decision as ScreeningDecision | null) ?? null),
    primaryCode: isNotAssessed ? null : ((row.primaryCode as ExclusionCode | null) ?? null),
    allCodes: isNotAssessed ? [] : (JSON.parse(row.allCodesJson) as ExclusionCode[]),
    qaTotal: isNotAssessed ? null : row.qaTotal,
    qaBand: isNotAssessed ? null : ((row.qaBand as 'HIGH' | 'MODERATE' | 'LOW' | null) ?? null),
    needsHuman: isNotAssessed ? true : row.needsHuman === 1,
    needsHumanReasons: JSON.parse(row.needsHumanReasonsJson) as NeedsHumanReason[],
    quoteChecks: JSON.parse(row.quoteChecksJson) as QuoteCheckResult[],
    outcomeStatus: isNotAssessed ? 'NOT_ASSESSED' : 'ASSESSED',
    errorCode: row.errorCode ?? null,
    createdAt: row.createdAt,
  };
}

export function mapHumanDecisionRow(
  row: typeof humanDecisionsTable.$inferSelect
): HumanDecision {
  return {
    id: row.id,
    projectId: row.projectId,
    recordId: row.recordId,
    stage: row.stage as 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    mode: row.mode as HumanDecisionMode,
    sampleId: row.sampleId,
    decision: (row.decision as ScreeningDecision | null) ?? null,
    primaryCode: (row.primaryCode as ExclusionCode | null) ?? null,
    allCodes: JSON.parse(row.allCodesJson) as ExclusionCode[],
    qaScoresJson: row.qaScoresJson,
    qaTotal: row.qaTotal,
    qaBand: (row.qaBand as 'HIGH' | 'MODERATE' | 'LOW' | null) ?? null,
    rationale: row.rationale,
    protocolVersionId: row.protocolVersionId ?? null,
    createdAt: row.createdAt,
  };
}

export function mapTokenCountRow(
  row: typeof tokenCountsTable.$inferSelect
): TokenCountRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    modelId: row.modelId,
    stage: row.stage as ScreeningStage,
    recordId: row.recordId,
    promptSha256: row.promptSha256,
    inputTokens: row.inputTokens,
    countedAt: row.countedAt,
  };
}
