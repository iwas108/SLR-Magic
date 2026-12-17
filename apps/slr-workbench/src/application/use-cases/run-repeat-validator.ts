import {
  GEMINI_TEMPERATURE,
  getStageGroupByStage,
  type LlmProviderName,
  type RunKind,
  type RunRecord,
  type RunThinkingLevel,
  type ScreeningStage,
  type ServiceTier,
} from '@/domain/screening/types';
import type { Result } from '@/domain/shared/result';
import { err, ok } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type { RunTargetScope, ScreeningUseCaseDeps } from './screening-dto';
import { getEffectiveProjectStageSettings } from './stage-settings-use-cases';

export function resolveSampleSeed(
  deps: Pick<ScreeningUseCaseDeps, 'clock'>,
  sampleSeed?: string | null
): string {
  if (sampleSeed && sampleSeed.trim().length > 0) {
    return sampleSeed.trim();
  }
  const dateStr = deps.clock.nowIso().slice(0, 10);
  const randomPart = generateUlid(
    deps.clock.nowMs(),
    deps.clock.randomBytes(10)
  ).slice(-6).toLowerCase();
  return `repeat-${dateStr}-${randomPart}`;
}

export function resolvePrimaryRun(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  stage: ScreeningStage,
  protocolVersionId: string,
  primaryRunId?: string | null
): Result<RunRecord> {
  const runs = deps.screening.listRuns(projectId);

  if (primaryRunId && primaryRunId.trim().length > 0) {
    const trimmed = primaryRunId.trim();
    const matched = runs.find(
      (r) => r.id === trimmed && r.stage === stage && r.runKind !== 'REPEAT_SAMPLE'
    );
    if (!matched) {
      return err('VALIDATION_ERROR', `Primary run not found for this stage: ${trimmed}`);
    }
    return ok(matched);
  }

  const primaryRuns = runs.filter(
    (r: RunRecord) =>
      r.stage === stage &&
      r.protocolVersionId === protocolVersionId &&
      r.runKind !== 'REPEAT_SAMPLE'
  );
  if (primaryRuns.length === 0) {
    const anyPrimary = runs.find(
      (r) => r.stage === stage && r.runKind !== 'REPEAT_SAMPLE'
    );
    if (anyPrimary) {
      return ok(anyPrimary);
    }
    return err('VALIDATION_ERROR', 'No primary run found for this stage to repeat.');
  }

  const productionRun = primaryRuns.find((r) => r.runKind === 'PRODUCTION');
  if (productionRun) {
    return ok(productionRun);
  }

  return ok(primaryRuns[0]!);
}

export function validateRepeatRunPreconditions(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  stage: ScreeningStage,
  input: {
    readonly runKind?: RunKind;
    readonly targetScope?: RunTargetScope;
    readonly protocolVersionId: string;
    readonly provider: LlmProviderName;
    readonly modelId: string;
    readonly thinkingLevel?: RunThinkingLevel;
    readonly serviceTier?: ServiceTier | null;
    readonly temperature?: number | null;
    readonly maxOutputTokens?: number | null;
    readonly primaryRunId?: string | null;
  }
): Result<RunRecord | undefined> {
  const isTargetRepeat = input.targetScope === 'REPEAT_SAMPLE';
  const isKindRepeat = input.runKind === 'REPEAT_SAMPLE';

  if (isTargetRepeat && !isKindRepeat) {
    return err('VALIDATION_ERROR', 'Target REPEAT_SAMPLE requires run kind REPEAT_SAMPLE.');
  }
  if (!isTargetRepeat && isKindRepeat) {
    return err('VALIDATION_ERROR', 'Run kind REPEAT_SAMPLE requires target scope REPEAT_SAMPLE.');
  }
  if (!isKindRepeat) {
    return ok(undefined);
  }

  const primaryRes = resolvePrimaryRun(deps, projectId, stage, input.protocolVersionId, input.primaryRunId);
  if (!primaryRes.ok) return primaryRes;
  const primary = primaryRes.value;

  const stageGroup = getStageGroupByStage(stage);
  const stageSettingsRes = getEffectiveProjectStageSettings(deps, projectId, stageGroup);
  if (!stageSettingsRes.ok) return stageSettingsRes;
  const stageSettings = stageSettingsRes.value;

  if (input.protocolVersionId !== primary.protocolVersionId) {
    return err('VALIDATION_ERROR', 'Repeat run must use the same protocol version as the primary run.');
  }
  if (input.modelId !== primary.modelId) {
    return err('VALIDATION_ERROR', 'Repeat run must use the same model as the primary run.');
  }
  const thinking = input.thinkingLevel ?? 'LOW';
  if (thinking !== primary.thinkingLevel) {
    return err('VALIDATION_ERROR', 'Repeat run must use the same thinking level as the primary run.');
  }

  const effTier = input.serviceTier !== undefined && input.serviceTier !== null
    ? input.serviceTier
    : stageSettings.serviceTier;
  if (primary.serviceTier !== null && effTier !== primary.serviceTier) {
    return err('VALIDATION_ERROR', 'Repeat run must use the same service tier as the primary run.');
  }

  const effTemp = input.temperature !== undefined && input.temperature !== null
    ? input.temperature
    : (input.provider === 'GEMINI' ? GEMINI_TEMPERATURE : primary.temperature);
  if (primary.temperature !== null && effTemp !== primary.temperature) {
    return err('VALIDATION_ERROR', 'Repeat run must use the same temperature as the primary run.');
  }

  const effMaxTokens = input.maxOutputTokens !== undefined && input.maxOutputTokens !== null
    ? input.maxOutputTokens
    : stageSettings.maxOutputTokens;
  if (primary.maxOutputTokens !== null && effMaxTokens !== primary.maxOutputTokens) {
    return err('VALIDATION_ERROR', 'Repeat run must use the same output allowance as the primary run.');
  }

  return ok(primary);
}
