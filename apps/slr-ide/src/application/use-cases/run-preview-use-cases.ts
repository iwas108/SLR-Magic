import {
  computeBatchWorstCaseEstimate,
} from '@/domain/screening/batch-request-builder';
import {
  findActivePrice,
  validateModelAndTier,
} from '@/domain/screening/model-data';
import {
  estimateStageRunCost,
} from '@/domain/screening/prompt-and-cost';
import {
  getEffectiveModelOutputTokenLimit,
  getStageGroupByStage,
} from '@/domain/screening/stage-settings-types';
import type {
  BatchFallbackTier,
  RunThinkingLevel,
  ServiceTier,
} from '@/domain/screening/types';
import { getSettingsForStage } from '@/domain/protocol/protocol-lineage';
import { isRealLlmProvider } from '@/domain/llm/model-profile-policy';
import { isProjectStageEnabled } from './project-workflow-use-cases';
import { err, ok, type Result } from '@/domain/shared/result';
import { resolvePreviewProfilePrice } from './run-profile-helper';
import {
  buildCanonicalRunSettings,
  computeRunConfirmationHash,
  registerRunConfirmationToken,
  selectTargetRecordsWithSampleMetadata,
} from './run-cost-guard';
import { validateRepeatRunPreconditions } from './run-repeat-validator';
import {
  buildLatestEligibleFileMap,
  countTargetFileExtractorVersions,
  getStagePromptAndSchemaConfig,
  renderUserPromptForStageRecord,
} from './run-stage-helper';
import { filterRecordsByPdfOnDisk } from './run-pdf-loader';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import { getEffectiveProjectStageSettings } from './stage-settings-use-cases';
import type {
  PreviewStage1RunInput,
  ScreeningUseCaseDeps,
  Stage1RunPreviewDto,
} from './screening-dto';

export function previewStage1Run(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  input: PreviewStage1RunInput
): Result<Stage1RunPreviewDto> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const protocol = deps.protocols.findById(projectId, input.protocolVersionId);
  if (!protocol) return err('NOT_FOUND', `Protocol version not found (id: ${input.protocolVersionId}).`);
  if (protocol.status === 'SUPERSEDED') return err('CONFLICT', `Protocol version (id: ${protocol.id}) is SUPERSEDED and cannot be run.`);
  if (input.targetScope === 'CUSTOM_LIMIT' || input.targetScope === 'RANDOM_SAMPLE') {
    if (input.maxRecords === undefined || input.maxRecords === null || typeof input.maxRecords !== 'number' || Number.isNaN(input.maxRecords) || input.maxRecords <= 0) {
      return err('VALIDATION_ERROR', 'Max records must be a positive number when custom limit is selected.');
    }
  }
  if (input.targetScope === 'RANDOM_SAMPLE' && !input.sampleSeed?.trim()) {
    return err('VALIDATION_ERROR', 'Sample seed is required when random sample is selected.');
  }

  if (!isRealLlmProvider(input.provider) && !deps.allowMockProvider) {
    return err('VALIDATION_ERROR', 'Non-Gemini providers are disabled outside E2E mode (SLR_E2E=1).');
  }
  const stage = input.stage ?? 'STAGE_1';
  if (!isProjectStageEnabled(deps, projectId, stage)) {
    const label = stage.replace('STAGE_', 'Stage ');
    return err('VALIDATION_ERROR', `${label} is disabled in this project's workflow settings.`);
  }
  const stageInheritance = resolveStageSourceVersion(deps.protocols, projectId, input.protocolVersionId, stage);
  if (stageInheritance.isInherited) {
    const stageLabel = stage === 'STAGE_2' ? 'Stage 2' : stage === 'STAGE_3' ? 'Stage 3' : stage === 'STAGE_4' ? 'Stage 4' : 'Stage 1';
    return err(
      'CONFLICT',
      `${stageLabel} is inherited from v${stageInheritance.sourceSemver}. Start ${stageLabel} runs on v${stageInheritance.sourceSemver}.`
    );
  }
  const repeatValidation = validateRepeatRunPreconditions(deps, projectId, stage, {
    runKind: input.runKind ?? (input.targetScope === 'REPEAT_SAMPLE' ? 'REPEAT_SAMPLE' : undefined),
    targetScope: input.targetScope,
    protocolVersionId: input.protocolVersionId,
    provider: input.provider,
    modelId: input.modelId,
    thinkingLevel: input.thinkingLevel as RunThinkingLevel,
    serviceTier: input.serviceTier,
    temperature: input.temperature,
    maxOutputTokens: input.maxOutputTokens,
    primaryRunId: input.primaryRunId,
  });
  if (!repeatValidation.ok) return repeatValidation;
  const resolvedPrimaryRun = repeatValidation.value;

  const selection = selectTargetRecordsWithSampleMetadata(
    deps,
    projectId,
    stage,
    input.targetScope,
    input.maxRecords,
    input.protocolVersionId,
    input.sampleSeed,
    resolvedPrimaryRun?.id
  );
  if (selection.error) {
    return err('VALIDATION_ERROR', selection.error);
  }
  const { presentRecords: records, missingPdfSkippedCount } = filterRecordsByPdfOnDisk(
    deps,
    projectId,
    stage,
    selection.records
  );
  const thinkingLevel: RunThinkingLevel = (input.thinkingLevel ?? 'LOW') as RunThinkingLevel;

  if (input.provider === 'GEMINI') {
    if (input.temperature === undefined || input.temperature === null || typeof input.temperature !== 'number' || Number.isNaN(input.temperature)) {
      return err('VALIDATION_ERROR', 'Temperature is required for Gemini runs.');
    }
    if (!input.serviceTier) {
      return err('VALIDATION_ERROR', 'Service tier is required for Gemini runs.');
    }
    if (input.maxOutputTokens === undefined || input.maxOutputTokens === null || typeof input.maxOutputTokens !== 'number' || Number.isNaN(input.maxOutputTokens) || input.maxOutputTokens <= 0) {
      return err('VALIDATION_ERROR', 'Max output tokens must be a positive number for Gemini runs.');
    }
  }

  const temperature = input.temperature;
  const stageGroup = getStageGroupByStage(stage);
  const snapshotSettings = getSettingsForStage(protocol.stageSettingsSnapshot, stage);
  const effectiveStageSettingsRes = getEffectiveProjectStageSettings(deps, projectId, stageGroup);
  const effectiveStageSettings = effectiveStageSettingsRes.ok ? effectiveStageSettingsRes.value : null;
  const serviceTier: ServiceTier =
    input.serviceTier ?? snapshotSettings?.serviceTier ?? effectiveStageSettings?.serviceTier ?? 'standard';
  const stream = input.stream ?? snapshotSettings?.stream ?? effectiveStageSettings?.stream ?? (stage === 'STAGE_4');
  let maxOutputTokens =
    input.maxOutputTokens ?? snapshotSettings?.maxOutputTokens ?? effectiveStageSettings?.maxOutputTokens ?? 4096;
  const spec = input.provider !== 'GEMINI' ? null : deps.screening.findModelSpec(input.modelId);
  const apiModelSnapshot = deps.screening.findLatestApiModel(input.modelId);
  const allowedLimit = apiModelSnapshot?.outputTokenLimit
    ? getEffectiveModelOutputTokenLimit(apiModelSnapshot.outputTokenLimit, spec, stream)
    : null;
  if (allowedLimit && maxOutputTokens > allowedLimit) {
    maxOutputTokens = allowedLimit;
  }
  const prices = input.provider !== 'GEMINI' ? [] : deps.screening.findModelPrices(input.modelId);
  const nowIso = deps.clock.nowIso();
  const activePrice = input.provider === 'GEMINI'
    ? findActivePrice(prices, input.modelId, serviceTier, nowIso)
    : resolvePreviewProfilePrice({ appSettings: deps.appSettings, provider: input.provider, modelId: input.modelId, modelProfileId: input.modelProfileId, nowIso });
  const batchFallbackTier: BatchFallbackTier | null = serviceTier === 'batch' && stage === 'STAGE_4' ? input.batchFallbackTier ?? 'flex' : null;
  const fallbackPrice = input.provider === 'GEMINI' && batchFallbackTier ? findActivePrice(prices, input.modelId, batchFallbackTier, nowIso) : null;

  if (input.provider === 'GEMINI') {
    const availability = deps.screening.getModelAvailability(input.modelId);
    if (availability === 'UNLISTED') {
      return err('VALIDATION_ERROR', `Model ${input.modelId} is no longer listed in the Gemini API and is blocked for new runs.`);
    }
    if (availability === 'NEEDS_DATA') {
      return err('VALIDATION_ERROR', `Model ${input.modelId} needs data (thinking mode and prices) before it can be used.`);
    }
    if (!spec || !activePrice) {
      return err('NOT_FOUND', `Model specifications or pricing missing for Gemini model ${input.modelId}.`);
    }
    const valid = validateModelAndTier(spec, serviceTier, thinkingLevel);
    if (!valid.ok) return valid;
  }

  const stageCfg = getStagePromptAndSchemaConfig(protocol, stage);
  let totalPdfPages = 0;
  let totalRenderedPromptChars = 0;
  let extractorV1FilesCount: number | null = null;
  let extractorV2FilesCount: number | null = null;
  if (stage === 'STAGE_2' || stage === 'STAGE_3' || stage === 'STAGE_4') {
    const eligibleFiles = buildLatestEligibleFileMap(deps, projectId);
    for (const r of records) {
      const latestFile = eligibleFiles.get(r.id);
      if (latestFile && typeof latestFile.pageCount === 'number') {
        totalPdfPages += latestFile.pageCount;
      }
    }
    const counts = countTargetFileExtractorVersions(deps, projectId, records, eligibleFiles);
    extractorV1FilesCount = counts.v1FilesCount;
    extractorV2FilesCount = counts.v2FilesCount;
  } else {
    for (const r of records) {
      const userPrompt = renderUserPromptForStageRecord(
        deps,
        projectId,
        stage,
        stageCfg.userPromptTemplate,
        r
      );
      totalRenderedPromptChars += stageCfg.systemPrompt.length + userPrompt.length;
    }
  }

  const pastUsage = deps.screening.getPastUsageStats(projectId, {
    stage,
    modelId: input.modelId,
    serviceTier,
    thinkingLevel,
  });

  const stage2PastUsage =
    stage === 'STAGE_3' || stage === 'STAGE_4'
      ? deps.screening.getPastUsageStats(projectId, {
          stage: 'STAGE_2',
          modelId: input.modelId,
          serviceTier,
          thinkingLevel,
        })
      : null;

  const est = estimateStageRunCost({
    stage, recordCount: records.length, systemPrompt: stageCfg.systemPrompt, totalRenderedPromptChars, totalPdfPages,
    modelSpec: spec, activePrice, thinkingLevel, pastUsage, stage2PastUsage, maxOutputTokens, stream, serviceTier,
  });

  const batchEst = serviceTier === 'batch' ? computeBatchWorstCaseEstimate({
    stage, recordCount: records.length, estimatedInputTokens: est.estimatedInputTokens,
    estimatedOutputTokens: est.estimatedOutputTokens, thinkingAllowancePerRecord: est.thinkingAllowanceTokens,
    batchPrice: activePrice, fallbackPrice, stage4LiveMaxOutputTokens: maxOutputTokens,
  }) : null;
  const effectiveEstimatedCostUsd = batchEst ? batchEst.expectedCostUsd : est.estimatedCostUsd;
  const effectiveWorstCaseCostUsd = batchEst ? batchEst.worstCaseCostUsd : est.worstCaseCostUsd;

  const canonicalSettings = buildCanonicalRunSettings({
    deps,
    projectId,
    protocolVersionId: protocol.id,
    stage,
    provider: input.provider,
    modelId: input.modelId,
    thinkingLevel,
    temperature,
    serviceTier,
    maxOutputTokens,
    stream,
    spec,
    activePrice,
    recordIds: records.map((r) => r.id),
    promptSha256: stageCfg.promptSha256,
    schemaSha256: stageCfg.schemaSha256,
    estimatedCostUsd: effectiveEstimatedCostUsd,
    assumedPdfTokensPerPage: est.assumedPdfTokensPerPage,
  });
  const confirmationHash = computeRunConfirmationHash(canonicalSettings);
  registerRunConfirmationToken(confirmationHash);

  return ok({
    protocolVersionId: protocol.id,
    protocolSemver: protocol.semver,
    protocolStatus: protocol.status,
    stage,
    targetRecordCount: records.length,
    estimatedInputTokens: est.estimatedInputTokens,
    estimatedOutputTokens: est.estimatedOutputTokens,
    estimatedCostUsd: effectiveEstimatedCostUsd,
    worstCaseCostUsd: effectiveWorstCaseCostUsd,
    promptSha256: stageCfg.promptSha256,
    schemaSha256: stageCfg.schemaSha256,
    confirmationHash,
    assumedPdfTokensPerPage: est.assumedPdfTokensPerPage,
    outputAllowanceTokens: est.outputAllowanceTokens,
    thinkingAllowanceTokens: est.thinkingAllowanceTokens,
    estimateSource: est.estimateSource,
    estimateSourceLabel: est.estimateSourceLabel,
    pastCallCount: est.pastCallCount,
    repairCallRate: est.repairCallRate,
    estimatedRepairCalls: est.estimatedRepairCalls,
    serviceTier,
    batchFallbackTier,
    temperature,
    maxOutputTokens,
    stream,
    isCountComplete: true,
    countedRecordCount: records.length,
    confirmationBlockedReason: null,
    countedInputTokens: null,
    sampleSeed: selection.randomSample?.seed ?? null,
    primaryRunId: resolvedPrimaryRun?.id ?? null,
    extractorV1FilesCount,
    extractorV2FilesCount,
    sampleStrata: selection.randomSample?.strata ?? null,
    skippedRecords: selection.skippedRecords,
    missingPdfSkippedCount,
    sampleId: selection.sampleId ?? null,
    sourceRunId: selection.sourceRunId ?? null,
  });
}

export const previewStageRun = previewStage1Run;
