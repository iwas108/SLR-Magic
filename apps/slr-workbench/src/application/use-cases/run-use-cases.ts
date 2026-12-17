import { computeModelDataSha256, findActivePrice } from '@/domain/screening/model-data';
import { ASSUMED_PDF_TOKENS_PER_PAGE, validateCreateRunInput } from '@/domain/screening/prompt-and-cost';
import { GEMINI_TEMPERATURE, getStageGroupByStage, type JobRecord, type RunRecord, type RunThinkingLevel, type ServiceTier } from '@/domain/screening/types';
import { getSettingsForStage } from '@/domain/protocol/protocol-lineage';
import { formatProviderDisplayLabel } from '@/domain/llm/model-profile-policy';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { saveRunModelProfileSnapshot } from './model-profiles-use-cases';
import { buildProfilePricingFallback, resolveRunBaselineOrProfileFallback } from './run-profile-helper';
import { maybeCreatePreRunBackup } from './backup-retention-use-cases';
import { consumeRunConfirmationToken, selectTargetRecordsWithSampleMetadata } from './run-cost-guard';
import { getStagePromptAndSchemaConfig } from './run-stage-helper';
import { filterRecordsByPdfOnDisk } from './run-pdf-loader';
import { getEffectiveProjectStageSettings } from './stage-settings-use-cases';
import { validateRepeatRunPreconditions } from './run-repeat-validator';
import type { PreviewStage1RunInput, ScreeningUseCaseDeps, Stage1RunPreviewDto, StartStage1RunInput } from './screening-dto';
import { validateGeminiStartPreconditions } from './run-gemini-validator';
import {
  computeRunCostEstimateAndExtractorVersions,
  validateMaxOutputTokensForModelSpec,
  validateRunScopeAndStagePreconditions,
} from './run-stage1-helpers';

export type { PreviewStage1RunInput, Stage1RunPreviewDto };
export { previewStageRun, previewStage1Run } from './run-preview-use-cases';
export { computeRunConfirmationHash, consumeRunConfirmationToken, registerRunConfirmationToken, selectTargetRecordsForStage, selectTargetRecordsForStage1 } from './run-cost-guard';
export { listProjectRunsOverview, controlStage1Run, raiseRunBudgetCapAndResume } from './run-lifecycle-use-cases'; export { testGeminiConnection } from './gemini-connection-test';
export { rederiveStage1Run } from './run-rederive-use-cases';
export { recoverNotAssessedFromStoredResponses } from './run-recover-use-cases';
export { retryFailedJobsForRun, previewRetryFailedJobsForRun, type RetryRunPreviewDto } from './run-retry-failed-use-cases';
export { validateRepeatRunPreconditions, resolveSampleSeed } from './run-repeat-validator';

function nextId(deps: ScreeningUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export async function startStage1Run(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  input: StartStage1RunInput
): Promise<Result<RunRecord>> {
  const deferredMigrations = deps.appSettings.get<number>('system.deferredPendingMigrationsCount') ?? 0; // invariant-ok: default to 0 deferred pending migrations when unset
  if (deferredMigrations > 0) {
    return err('CONFLICT', `Restart the app to apply ${deferredMigrations} pending migration${deferredMigrations === 1 ? '' : 's'} before starting a new run.`);
  }
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const protocol = deps.protocols.findById(projectId, input.protocolVersionId);
  if (!protocol) return err('NOT_FOUND', `Protocol version not found (id: ${input.protocolVersionId}).`);
  if (protocol.status === 'SUPERSEDED') {
    return err('CONFLICT', `Protocol version (id: ${protocol.id}) is SUPERSEDED and cannot be run.`);
  }

  const preCheck = validateRunScopeAndStagePreconditions(deps, projectId, protocol.status, protocol.id, input);
  if (!preCheck.ok) return preCheck;
  const { stage } = preCheck.value;

  const repeatValidation = validateRepeatRunPreconditions(deps, projectId, stage, {
    runKind: input.runKind, targetScope: input.targetScope, protocolVersionId: input.protocolVersionId,
    provider: input.provider, modelId: input.modelId, thinkingLevel: input.thinkingLevel as RunThinkingLevel,
    serviceTier: input.serviceTier, temperature: input.temperature, maxOutputTokens: input.maxOutputTokens,
    primaryRunId: input.primaryRunId,
  });
  if (!repeatValidation.ok) return repeatValidation;
  const resolvedPrimaryRun = repeatValidation.value;

  const selection = selectTargetRecordsWithSampleMetadata(
    deps, projectId, stage, input.targetScope, input.maxRecords, input.protocolVersionId, input.sampleSeed, resolvedPrimaryRun?.id
  );
  if (selection.error) return err('VALIDATION_ERROR', selection.error);

  const { presentRecords: targetRecords, missingPdfSkippedCount } = filterRecordsByPdfOnDisk(deps, projectId, stage, selection.records);
  const stageCfg = getStagePromptAndSchemaConfig(protocol, stage);
  const thinkingLevel: RunThinkingLevel = (input.thinkingLevel ?? 'LOW') as RunThinkingLevel;
  const spec = input.provider !== 'GEMINI' ? null : deps.screening.findModelSpec(input.modelId);
  const prices = input.provider !== 'GEMINI' ? [] : deps.screening.findModelPrices(input.modelId);
  const activePrice = input.provider !== 'GEMINI'
    ? null
    : findActivePrice(prices, input.modelId, input.serviceTier ?? 'standard', deps.clock.nowIso());

  const effectiveStageSettingsRes = getEffectiveProjectStageSettings(deps, projectId, getStageGroupByStage(stage));
  const { matchedProfile, baselineSettings: resolvedStageSettings } = resolveRunBaselineOrProfileFallback({
    appSettings: deps.appSettings, projectId, stage, provider: input.provider, modelId: input.modelId,
    modelProfileId: input.modelProfileId, thinkingLevel,
    effectiveStageSettings: effectiveStageSettingsRes.ok ? effectiveStageSettingsRes.value : null,
    nowIso: deps.clock.nowIso(),
  });
  if (!resolvedStageSettings) return effectiveStageSettingsRes as Result<RunRecord>;

  const baselineSettings = getSettingsForStage(protocol.stageSettingsSnapshot, stage) ?? resolvedStageSettings;
  const stream = input.stream ?? baselineSettings.stream ?? (stage === 'STAGE_4');

  if (input.provider === 'GEMINI') {
    const geminiCheck = validateGeminiStartPreconditions(
      deps, projectId, protocol.id, stage, input, thinkingLevel, spec, activePrice, targetRecords, stageCfg, missingPdfSkippedCount, stream
    );
    if (!geminiCheck.ok) return geminiCheck;
  }

  const hasModelSpec = input.provider === 'GEMINI' || input.modelId.startsWith('gemini-') || Boolean(deps.screening.findModelSpec(input.modelId));
  const isDeparted = hasModelSpec && (
    input.modelId !== baselineSettings.modelId ||
    (input.serviceTier !== undefined && input.serviceTier !== baselineSettings.serviceTier) ||
    thinkingLevel !== baselineSettings.thinkingLevel ||
    (input.maxOutputTokens !== undefined && input.maxOutputTokens !== baselineSettings.maxOutputTokens) ||
    (input.stream !== undefined && input.stream !== Boolean(baselineSettings.stream ?? (stage === 'STAGE_4'))) ||
    (input.temperature !== undefined && input.temperature !== GEMINI_TEMPERATURE)
  );
  if (isDeparted && !input.departureReason?.trim()) {
    return err('VALIDATION_ERROR', 'Departure from project stage settings requires a typed reason.');
  }

  const temperature = input.temperature !== undefined ? input.temperature : null;
  const serviceTier: ServiceTier = input.serviceTier ?? baselineSettings.serviceTier;
  const batchFallbackTier = serviceTier === 'batch' && stage === 'STAGE_4' ? input.batchFallbackTier ?? 'flex' : null;
  const maxOutputTokens = input.maxOutputTokens ?? baselineSettings.maxOutputTokens;
  if (hasModelSpec) {
    const limitCheck = validateMaxOutputTokensForModelSpec(deps, input.modelId, maxOutputTokens, stream);
    if (!limitCheck.ok) return limitCheck;
  }

  const validated = validateCreateRunInput({
    protocolStatus: protocol.status, stage, runKind: input.runKind ?? 'FULL',
    provider: input.provider, modelId: input.modelId, thinkingLevel,
    concurrency: input.concurrency, minDelayMs: input.minDelayMs,
    budgetCapUsd: input.budgetCapUsd, targetRecordCount: targetRecords.length,
  });
  if (!validated.ok) return validated;

  if (input.provider === 'GEMINI' && input.confirmedEstimate?.confirmationHash) {
    const consumeRes = consumeRunConfirmationToken(input.confirmedEstimate.confirmationHash);
    if (!consumeRes.valid) return err('VALIDATION_ERROR', consumeRes.reason ?? 'Cost confirmation token invalid or already consumed.');
  }

  const stageLabel = stage.replace('STAGE_', 'Stage ');
  const providerLabel = formatProviderDisplayLabel(validated.value.provider, matchedProfile?.localFlavor);
  if (!input.skipPreRunBackup) {
    const preRunBackupRes = await maybeCreatePreRunBackup(deps, {
      projectId, runKind: validated.value.runKind, stageLabel, providerLabel, modelId: validated.value.modelId,
    });
    if (!preRunBackupRes.ok) return preRunBackupRes;
  }

  const nowIso = deps.clock.nowIso();
  const runId = nextId(deps);
  const effectivePrice = activePrice ?? buildProfilePricingFallback(matchedProfile, deps.clock.nowIso());
  const { est, extractorVersion, extractorV1FilesCount, extractorV2FilesCount } =
    computeRunCostEstimateAndExtractorVersions({
      deps, projectId, stage, targetRecords, stageCfg, spec, activePrice: effectivePrice,
      modelId: validated.value.modelId, serviceTier, thinkingLevel: validated.value.thinkingLevel, maxOutputTokens, stream,
    });

  const finalRun: RunRecord = {
    id: runId, projectId, protocolVersionId: protocol.id, stage,
    runKind: validated.value.runKind, provider: validated.value.provider,
    modelId: validated.value.modelId, thinkingLevel: validated.value.thinkingLevel,
    temperature, serviceTier, batchFallbackTier, maxOutputTokens, stream,
    concurrency: validated.value.concurrency, minDelayMs: validated.value.minDelayMs, budgetCapUsd: validated.value.budgetCapUsd,
    spentUsd: 0, status: 'RUNNING', totalJobs: targetRecords.length, completedJobs: 0, failedJobs: 0,
    promptSha256: stageCfg.promptSha256, schemaSha256: stageCfg.schemaSha256,
    modelDataSha256: spec && activePrice ? computeModelDataSha256(spec, activePrice) : null,
    pdfTokensPerPage: ASSUMED_PDF_TOKENS_PER_PAGE, countedInputTokens: null,
    modelSpecVersion: spec?.version ?? 1, projectStageSettingsVersion: resolvedStageSettings.version,
    departureReason: isDeparted ? input.departureReason?.trim() ?? null : null,
    sampleSeed: selection.randomSample?.seed ?? null, primaryRunId: resolvedPrimaryRun?.id ?? null,
    sampleId: input.sampleId ?? selection.sampleId ?? null, sourceRunId: input.sourceRunId ?? selection.sourceRunId ?? null,
    createdAt: nowIso, startedAt: nowIso, finishedAt: null,
    extractorVersion, extractorV1FilesCount, extractorV2FilesCount,
  };

  const jobs: JobRecord[] = targetRecords.map((rec) => ({
    id: nextId(deps), projectId, runId, recordId: rec.id, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso,
  }));

  deps.screening.insertRunWithJobs(projectId, finalRun, jobs);
  if (matchedProfile) saveRunModelProfileSnapshot(deps, runId, matchedProfile);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps), eventType: 'RUN_STARTED', entityType: 'run', entityId: finalRun.id,
    payloadJson: JSON.stringify({
      stage: finalRun.stage, provider: finalRun.provider, modelId: finalRun.modelId, totalJobs: finalRun.totalJobs,
      targetScope: input.targetScope, estimateSource: est.estimateSource,
      estimateSourceLabel: est.estimateSourceLabel, pastCallCount: est.pastCallCount,
      estimatedCostUsd: est.estimatedCostUsd, primaryRunId: finalRun.primaryRunId ?? null,
      extractorVersion, extractorV1FilesCount, extractorV2FilesCount,
      ...(selection.randomSample
        ? {
            sampleSeed: selection.randomSample.seed, sampleTargetSize: input.maxRecords,
            samplePopulationSize: selection.randomSample.populationSize,
            sampleStrata: selection.randomSample.strata, selectedRecordIds: selection.randomSample.selectedRecordIds,
          }
        : {}),
    }),
    createdAt: nowIso,
  });

  return ok(finalRun);
}
