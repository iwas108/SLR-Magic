import { estimateStageRunCost } from '@/domain/screening/prompt-and-cost';
import {
  getEffectiveModelOutputTokenLimit,
  type ModelPrice,
  type ModelSpec,
  type RunRecord,
  type RunThinkingLevel,
  type ServiceTier,
} from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { buildLatestEligibleFileMap, countTargetFileExtractorVersions, renderUserPromptForStageRecord } from './run-stage-helper';
import { CURRENT_EXTRACTOR_VERSION } from './quote-reverification-types';
import type { ScreeningUseCaseDeps, StartStage1RunInput } from './screening-dto';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import { isProjectStageEnabled } from './project-workflow-use-cases';
import { isRealLlmProvider } from '@/domain/llm/model-profile-policy';
import type { CanonicalRecord } from '@/domain/identification/types';

type RunStage = RunRecord['stage'];

export function validateRunScopeAndStagePreconditions(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  protocolStatus: string,
  protocolId: string,
  input: StartStage1RunInput
): Result<{ stage: RunStage }> {
  if (protocolStatus === 'SUPERSEDED') {
    return err('CONFLICT', `Protocol version (id: ${protocolId}) is SUPERSEDED and cannot be run.`);
  }
  if (
    (input.targetScope === 'CUSTOM_LIMIT' || input.targetScope === 'RANDOM_SAMPLE') &&
    (typeof input.maxRecords !== 'number' || Number.isNaN(input.maxRecords) || input.maxRecords <= 0)
  ) {
    return err('VALIDATION_ERROR', 'Max records must be a positive number when custom limit is selected.');
  }
  if (input.targetScope === 'RANDOM_SAMPLE' && !input.sampleSeed?.trim()) {
    return err('VALIDATION_ERROR', 'Sample seed is required when random sample is selected.');
  }
  if (!isRealLlmProvider(input.provider) && !deps.allowMockProvider) {
    return err('VALIDATION_ERROR', 'Non-Gemini providers are disabled outside E2E mode (SLR_E2E=1).');
  }
  const stage: RunStage = input.stage ?? 'STAGE_1';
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
  return ok({ stage });
}

export function validateMaxOutputTokensForModelSpec(
  deps: ScreeningUseCaseDeps,
  modelId: string,
  maxOutputTokens: number,
  stream: boolean
): Result<void> {
  const apiModel = deps.screening.findLatestApiModel(modelId);
  if (!apiModel || !apiModel.outputTokenLimit) {
    return err('VALIDATION_ERROR', 'Output limit unknown for this model; refresh models');
  }
  const modelSpec = deps.screening.findModelSpec(modelId);
  const allowedLimit = getEffectiveModelOutputTokenLimit(apiModel.outputTokenLimit, modelSpec, stream);
  if (maxOutputTokens > allowedLimit) {
    const modelName = apiModel.displayName || modelId;
    return err('VALIDATION_ERROR', `${modelName} allows at most ${allowedLimit} output tokens.`);
  }
  return ok(undefined);
}

export function computeRunCostEstimateAndExtractorVersions(params: {
  deps: ScreeningUseCaseDeps;
  projectId: string;
  stage: RunStage;
  targetRecords: ReadonlyArray<CanonicalRecord>;
  stageCfg: { systemPrompt: string; userPromptTemplate: string };
  spec: ModelSpec | null;
  activePrice: ModelPrice | null;
  modelId: string;
  serviceTier: ServiceTier;
  thinkingLevel: RunThinkingLevel;
  maxOutputTokens: number;
  stream: boolean;
}) {
  const { deps, projectId, stage, targetRecords, stageCfg, spec, activePrice, modelId, serviceTier, thinkingLevel, maxOutputTokens, stream } = params;
  let totalPdfPages = 0;
  let totalRenderedPromptChars = 0;
  let extractorV1FilesCount: number | null = null;
  let extractorV2FilesCount: number | null = null;
  const isFullTextStage = stage === 'STAGE_2' || stage === 'STAGE_3' || stage === 'STAGE_4';
  if (isFullTextStage) {
    const eligibleFiles = buildLatestEligibleFileMap(deps, projectId);
    for (const r of targetRecords) {
      const latestFile = eligibleFiles.get(r.id);
      if (latestFile && typeof latestFile.pageCount === 'number') totalPdfPages += latestFile.pageCount;
    }
    const counts = countTargetFileExtractorVersions(deps, projectId, targetRecords, eligibleFiles);
    extractorV1FilesCount = counts.v1FilesCount;
    extractorV2FilesCount = counts.v2FilesCount;
  } else {
    for (const r of targetRecords) {
      const userPrompt = renderUserPromptForStageRecord(deps, projectId, stage, stageCfg.userPromptTemplate, r);
      totalRenderedPromptChars += stageCfg.systemPrompt.length + userPrompt.length;
    }
  }
  const pastUsage = deps.screening.getPastUsageStats(projectId, { stage, modelId, serviceTier, thinkingLevel });
  const stage2PastUsage = stage === 'STAGE_3' || stage === 'STAGE_4'
    ? deps.screening.getPastUsageStats(projectId, { stage: 'STAGE_2', modelId, serviceTier, thinkingLevel })
    : null;
  const est = estimateStageRunCost({
    stage, recordCount: targetRecords.length, systemPrompt: stageCfg.systemPrompt,
    totalRenderedPromptChars, totalPdfPages, modelSpec: spec, activePrice,
    thinkingLevel, pastUsage, stage2PastUsage, maxOutputTokens, stream, serviceTier,
  });
  const extractorVersion = isFullTextStage
    ? (extractorV1FilesCount && extractorV1FilesCount > 0 && (!extractorV2FilesCount || extractorV2FilesCount === 0) ? 1 : CURRENT_EXTRACTOR_VERSION)
    : null;
  return { est, extractorVersion, extractorV1FilesCount, extractorV2FilesCount };
}
