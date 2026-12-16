import { findActivePrice, validateModelAndTier } from '@/domain/screening/model-data';
import type { RunThinkingLevel } from '@/domain/screening/types';
import { evaluateWorkerLiveness, type WorkerHeartbeat } from '@/domain/worker/heartbeat';
import { err, ok, type Result } from '@/domain/shared/result';
import { buildCanonicalRunSettings, computeRunConfirmationHash } from './run-cost-guard';
import { filterRecordsByPdfOnDisk } from './run-pdf-loader';
import type { ScreeningUseCaseDeps, StartStage1RunInput } from './screening-dto';

export function validateGeminiStartPreconditions(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  protocolId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4',
  input: StartStage1RunInput,
  thinkingLevel: RunThinkingLevel,
  spec: ReturnType<ScreeningUseCaseDeps['screening']['findModelSpec']>,
  activePrice: ReturnType<typeof findActivePrice>,
  targetRecords: ReadonlyArray<{ readonly id: string }>,
  stageCfg: { readonly promptSha256: string; readonly schemaSha256: string },
  missingPdfSkippedCount = 0,
  resolvedStream?: boolean
): Result<null> {
  if (input.temperature === undefined || input.temperature === null || typeof input.temperature !== 'number' || Number.isNaN(input.temperature)) {
    return err('VALIDATION_ERROR', 'Temperature is required for Gemini runs.');
  }
  if (!input.serviceTier) {
    return err('VALIDATION_ERROR', 'Service tier is required for Gemini runs.');
  }
  if (input.maxOutputTokens === undefined || input.maxOutputTokens === null || typeof input.maxOutputTokens !== 'number' || Number.isNaN(input.maxOutputTokens) || input.maxOutputTokens <= 0) {
    return err('VALIDATION_ERROR', 'Max output tokens must be a positive number for Gemini runs.');
  }
  const isZeroPriceFreeTier =
    Boolean(activePrice) &&
    activePrice!.inputUsdPerMtok === 0 &&
    activePrice!.outputUsdPerMtok === 0;
  if (
    input.budgetCapUsd === undefined ||
    input.budgetCapUsd === null ||
    (isZeroPriceFreeTier ? input.budgetCapUsd < 0 : input.budgetCapUsd <= 0)
  ) {
    return err('VALIDATION_ERROR', 'Budget cap > 0 USD is required for paid Gemini runs (0 USD allowed for free-tier models).');
  }
  if (!input.confirmedEstimate || !input.confirmedEstimate.confirmationHash) {
    return err('VALIDATION_ERROR', 'Live Gemini screening runs require an explicit cost confirmation token generated from run preview.');
  }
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
  const valid = validateModelAndTier(spec, input.serviceTier, thinkingLevel);
  if (!valid.ok) return valid;

  if (stage === 'STAGE_2' || stage === 'STAGE_3' || stage === 'STAGE_4') {
    const checkTargets = filterRecordsByPdfOnDisk(
      deps,
      projectId,
      stage,
      targetRecords as unknown as import('@/domain/identification/types').CanonicalRecord[]
    );
    const totalMissing = missingPdfSkippedCount + checkTargets.missingPdfSkippedCount;
    const totalCandidates = targetRecords.length + missingPdfSkippedCount;
    if (totalCandidates > 0 && totalMissing / totalCandidates > 0.05) {
      const pct = ((totalMissing / totalCandidates) * 100).toFixed(1);
      return err(
        'VALIDATION_ERROR',
        `Cannot start live ${stage.replace('STAGE_', 'Stage ')} run: ${totalMissing} of ${totalCandidates} target PDF files (${pct}%) are missing on disk (> 5% threshold). Verify PDF storage paths before starting.`
      );
    }
  }

  const canonicalSettings = buildCanonicalRunSettings({
    deps,
    projectId,
    protocolVersionId: protocolId,
    stage,
    provider: input.provider,
    modelId: input.modelId,
    thinkingLevel,
    temperature: input.temperature,
    serviceTier: input.serviceTier,
    maxOutputTokens: input.maxOutputTokens,
    stream: resolvedStream ?? input.stream ?? (stage === 'STAGE_4'),
    spec,
    activePrice,
    recordIds: targetRecords.map((r) => r.id),
    promptSha256: stageCfg.promptSha256,
    schemaSha256: stageCfg.schemaSha256,
    estimatedCostUsd: input.confirmedEstimate.estimatedCostUsd,
  });
  const expectedHash = computeRunConfirmationHash(canonicalSettings);
  if (input.confirmedEstimate.confirmationHash !== expectedHash) {
    return err('VALIDATION_ERROR', 'Run settings were modified after cost estimation. Please preview and re-confirm the run cost.');
  }
  if (deps.appSettings) {
    const heartbeat = deps.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
    const workerStatus = evaluateWorkerLiveness(heartbeat ?? null, deps.clock.nowMs());
    if (!workerStatus.online || !workerStatus.geminiKeyAvailable) {
      return err('VALIDATION_ERROR', 'The worker has no Gemini key: unlock the vault, then restart the worker from the top bar');
    }
  }
  return ok(null);
}
