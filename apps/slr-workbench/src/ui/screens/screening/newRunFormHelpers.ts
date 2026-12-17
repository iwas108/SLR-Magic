'use client';

import { getSettingsForStage } from '@/domain/protocol/protocol-lineage';
import {
  GEMINI_TEMPERATURE,
  type LlmProviderName,
  type ProjectStageSettings,
  type RunRecord,
  type RunThinkingLevel,
  type ServiceTier,
} from '@/domain/screening/types';
import {
  computeNextRunDefaults,
  pickStageModelProfile,
  type ResolvedRunBaselineSettings,
  type StageSettingsMapUi,
} from './newRunProfileHelpers';
export {
  computeNextRunDefaults,
  pickStageModelProfile,
  type ResolvedRunBaselineSettings,
  type StageSettingsMapUi,
};
import type {
  ProtocolVersionUiDto,
  RunStageUi,
  RunTargetScopeUi,
} from '@/ui/types';

export function resolveEffectiveMaxRecords(
  targetScope: RunTargetScopeUi,
  maxRecordsInput: string,
  primaryRecordCount: number
): number | undefined {
  if (targetScope === 'REPEAT_SAMPLE') {
    return primaryRecordCount > 0 ? Math.max(1, Math.ceil(primaryRecordCount * 0.05)) : undefined;
  }
  if (targetScope === 'CUSTOM_LIMIT' || targetScope === 'RANDOM_SAMPLE') {
    const n = Number(maxRecordsInput);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }
  return undefined;
}

export function getProviderVaultMissingReason(p: {
  readonly provider: LlmProviderName; readonly workerOnline?: boolean;
  readonly workerHasKey?: boolean; readonly workerVaultUnlocked?: boolean;
  readonly vaultSecrets?: { readonly OPENAI_API_KEY?: { readonly configured: boolean }; readonly ANTHROPIC_API_KEY?: { readonly configured: boolean }; readonly OPENROUTER_API_KEY?: { readonly configured: boolean } };
}): string | null {
  if (p.provider === 'GEMINI') return !p.workerOnline || !p.workerHasKey ? 'Unlock the API key first (Settings / Worker)' : null;
  if (p.provider === 'OPENAI') return !p.workerOnline || !p.workerVaultUnlocked || !p.vaultSecrets?.OPENAI_API_KEY?.configured ? 'Unlock the OpenAI API key first (Settings / Worker)' : null;
  if (p.provider === 'ANTHROPIC') return !p.workerOnline || !p.workerVaultUnlocked || !p.vaultSecrets?.ANTHROPIC_API_KEY?.configured ? 'Unlock the Anthropic API key first (Settings / Worker)' : null;
  if (p.provider === 'OPENROUTER') return !p.workerOnline || !p.workerVaultUnlocked || !p.vaultSecrets?.OPENROUTER_API_KEY?.configured ? 'Unlock the OpenRouter API key first (Settings / Worker)' : null;
  return null;
}

export function isPaidCloudProvider(provider: LlmProviderName): boolean {
  return provider === 'GEMINI' || provider === 'OPENAI' || provider === 'ANTHROPIC' || provider === 'OPENROUTER';
}

export function computeRunFormValidation(p: {
  readonly provider: LlmProviderName;
  readonly temperature: string;
  readonly maxOutputTokens: string;
  readonly targetScope: RunTargetScopeUi;
  readonly maxRecords: string;
  readonly sampleSeed: string;
  readonly concurrency: string;
  readonly isInheritedStage: boolean;
  readonly noOwnStage4Protocol: boolean;
  readonly hasBaselineSettings: boolean;
}) {
  const tempNum = p.temperature.trim() === '' ? NaN : Number(p.temperature);
  const maxTokensNum = p.maxOutputTokens.trim() === '' ? NaN : Number(p.maxOutputTokens);
  const maxRecsNum = p.maxRecords.trim() === '' ? NaN : Number(p.maxRecords);
  const concurrencyNum = p.concurrency.trim() === '' ? NaN : Number(p.concurrency);
  const tempError = p.temperature.trim() === '' || Number.isNaN(tempNum) || tempNum < 0 || tempNum > 2
    ? 'Temperature must be a valid number between 0 and 2' : null;
  const maxTokensError = p.maxOutputTokens.trim() === '' || Number.isNaN(maxTokensNum) || maxTokensNum <= 0
    ? 'Max output tokens must be a positive number' : null;
  const maxRecordsError = (p.targetScope === 'CUSTOM_LIMIT' || p.targetScope === 'RANDOM_SAMPLE') && (p.maxRecords.trim() === '' || Number.isNaN(maxRecsNum) || maxRecsNum <= 0)
    ? 'Max records must be a positive number' : null;
  const sampleSeedError = p.targetScope === 'RANDOM_SAMPLE' && p.sampleSeed.trim() === ''
    ? 'Random seed is required when random sample is selected' : null;
  const concurrencyError = p.concurrency.trim() === '' || Number.isNaN(concurrencyNum) || !Number.isInteger(concurrencyNum) || concurrencyNum < 1 || concurrencyNum > 10
    ? 'Concurrency must be an integer between 1 and 10.' : null;
  const isFormValid = !p.isInheritedStage && !p.noOwnStage4Protocol && !tempError && !maxTokensError && !maxRecordsError && !sampleSeedError && !concurrencyError && (p.provider !== 'GEMINI' || p.hasBaselineSettings);
  return { tempNum, maxTokensNum, tempError, maxTokensError, maxRecordsError, sampleSeedError, concurrencyError, isFormValid };
}

export function formatStageNumber(s: RunStageUi): string {
  if (s === 'STAGE_4') return 'Stage 4';
  if (s === 'STAGE_3') return 'Stage 3';
  if (s === 'STAGE_2') return 'Stage 2';
  return 'Stage 1';
}

export function pickStageSettings(
  data: StageSettingsMapUi | null | undefined,
  stage: RunStageUi
): ProjectStageSettings | null {
  if (!data) return null;
  if (stage === 'STAGE_4') return data.stage4 ?? data.stages24;
  if (stage === 'STAGE_1') return data.stage1;
  return data.stages24;
}

export function filterProtocolsForStage(
  frozenProtocols: ReadonlyArray<ProtocolVersionUiDto>,
  stage: RunStageUi
): {
  readonly protocols: ReadonlyArray<ProtocolVersionUiDto>;
  readonly noOwnStage4: boolean;
} {
  if (stage !== 'STAGE_4') {
    return { protocols: frozenProtocols, noOwnStage4: false };
  }
  const ownStage4 = frozenProtocols.filter(
    (p) => p.stageInheritance?.STAGE_4?.status !== 'inherited'
  );
  return {
    protocols: ownStage4,
    noOwnStage4: ownStage4.length === 0,
  };
}

export function resolveBaselineStageSettings(
  protocol: ProtocolVersionUiDto | null,
  stageSettingsData: StageSettingsMapUi | null,
  stage: RunStageUi
): ResolvedRunBaselineSettings | null {
  const snapshot = getSettingsForStage(protocol?.stageSettingsSnapshot ?? null, stage);
  if (snapshot) {
    return {
      modelId: snapshot.modelId,
      serviceTier: snapshot.serviceTier,
      thinkingLevel: snapshot.thinkingLevel,
      maxOutputTokens: snapshot.maxOutputTokens,
      stream: snapshot.stream ?? stage === 'STAGE_4',
      version: snapshot.version ?? null,
      fromProtocolSnapshot: true,
    };
  }
  const live = pickStageSettings(stageSettingsData, stage);
  if (!live) return null;
  return {
    modelId: live.modelId,
    serviceTier: live.serviceTier,
    thinkingLevel: live.thinkingLevel,
    maxOutputTokens: live.maxOutputTokens,
    stream: live.stream ?? stage === 'STAGE_4',
    version: live.version ?? null,
    fromProtocolSnapshot: false,
  };
}

export function resolveInheritedStageAutoSwitch(
  stage: RunStageUi,
  currentProtocolId: string,
  frozenProtocols: ReadonlyArray<ProtocolVersionUiDto>
): { readonly targetProtocolId: string; readonly autoSwitchedMessage: string | null } {
  if (stage === 'STAGE_4') {
    const { protocols } = filterProtocolsForStage(frozenProtocols, 'STAGE_4');
    if (protocols.length > 0 && !protocols.some((p) => p.id === currentProtocolId)) {
      const target = protocols[0]!;
      return {
        targetProtocolId: target.id,
        autoSwitchedMessage: `Stage 4 requires a frozen protocol with own Stage 4 — switched protocol selector to v${target.semver}.`,
      };
    }
    return { targetProtocolId: currentProtocolId, autoSwitchedMessage: null };
  }
  const proto = frozenProtocols.find((p) => p.id === currentProtocolId);
  const inh = proto?.stageInheritance?.[stage];
  if (inh?.status === 'inherited' && frozenProtocols.some((p) => p.id === inh.sourceVersionId)) {
    return {
      targetProtocolId: inh.sourceVersionId,
      autoSwitchedMessage: `${formatStageNumber(stage)} in v${proto!.semver} is inherited from v${inh.sourceSemver} — switched protocol selector to v${inh.sourceSemver}.`,
    };
  }
  return { targetProtocolId: currentProtocolId, autoSwitchedMessage: null };
}

export function buildRunPayloadBase(p: {
  readonly stage: RunStageUi;
  readonly protocolVersionId: string;
  readonly provider: LlmProviderName;
  readonly modelId: string;
  readonly modelProfileId?: string;
  readonly thinkingLevel: RunThinkingLevel;
  readonly serviceTier: ServiceTier;
  readonly batchFallbackTier?: 'flex' | 'standard';
  readonly temperature: number;
  readonly maxOutputTokens: number;
  readonly stream: boolean;
  readonly targetScope: RunTargetScopeUi;
  readonly maxRecords?: number;
  readonly sampleSeed: string;
  readonly primaryRunId: string;
  readonly priorStage2PilotSampleId?: string | null;
  readonly priorStage2PilotRunId?: string | null;
}) {
  return {
    stage: p.stage,
    protocolVersionId: p.protocolVersionId,
    provider: p.provider,
    modelId: p.modelId,
    ...(p.modelProfileId ? { modelProfileId: p.modelProfileId } : {}),
    thinkingLevel: p.thinkingLevel,
    serviceTier: p.serviceTier,
    ...(p.serviceTier === 'batch' && p.stage === 'STAGE_4' ? { batchFallbackTier: p.batchFallbackTier ?? 'flex' } : {}),
    temperature: p.temperature,
    maxOutputTokens: p.maxOutputTokens,
    stream: p.stream,
    targetScope: p.targetScope,
    maxRecords: p.maxRecords,
    sampleSeed: p.targetScope === 'RANDOM_SAMPLE' || p.targetScope === 'REPEAT_SAMPLE' ? (p.sampleSeed.trim() || undefined) : undefined,
    primaryRunId: p.targetScope === 'REPEAT_SAMPLE' ? (p.primaryRunId.trim() || undefined) : undefined,
    sampleId: p.targetScope === 'STAGE2_PILOT_82' ? (p.priorStage2PilotSampleId ?? undefined) : undefined,
    sourceRunId: p.targetScope === 'STAGE2_PILOT_82' ? (p.priorStage2PilotRunId ?? undefined) : undefined,
  };
}

export function computeInheritanceUiBanner(
  stage: RunStageUi,
  selectedProtocol: ProtocolVersionUiDto | null
) {
  const inh = selectedProtocol?.stageInheritance?.[stage] ?? null;
  const isInheritedStage = inh?.status === 'inherited';
  const stageNum = formatStageNumber(stage);
  return {
    isInheritedStage,
    inheritedMessage: isInheritedStage
      ? `${stageNum} is inherited from v${inh!.sourceSemver}. Start ${stageNum} runs on v${inh!.sourceSemver}.`
      : null,
    inheritedButtonReason: isInheritedStage
      ? `${stageNum} is inherited from v${inh!.sourceSemver} — select v${inh!.sourceSemver} to preview or start.`
      : null,
  };
}

export function computeRepeatSampleState(
  runs: readonly RunRecord[] | undefined,
  stage: RunStageUi,
  effectiveProtocolId: string,
  primaryRunId: string
) {
  const candidatePrimaryRuns = (runs ?? []).filter(
    (r) => r.stage === stage && r.protocolVersionId === effectiveProtocolId && r.runKind !== 'REPEAT_SAMPLE'
  );
  const defaultPrimaryRun = candidatePrimaryRuns.find((r) => r.runKind === 'PRODUCTION') ?? candidatePrimaryRuns[0] ?? null;
  const selectedPrimaryRun = candidatePrimaryRuns.find((r) => r.id === primaryRunId) ?? defaultPrimaryRun;
  const primaryRecordCount = selectedPrimaryRun ? selectedPrimaryRun.totalJobs : 0;
  const computedRepeatSampleSize = primaryRecordCount > 0 ? Math.ceil(primaryRecordCount * 0.05) : 0;
  const today = new Date().toISOString().slice(0, 10);
  const prefix = stage === 'STAGE_2' ? 'stage2' : stage === 'STAGE_3' ? 'stage3' : stage === 'STAGE_4' ? 'stage4' : 'stage1';
  return {
    candidatePrimaryRuns,
    defaultPrimaryRun,
    selectedPrimaryRun,
    primaryRecordCount,
    computedRepeatSampleSize,
    repeatSeedPlaceholder: `${prefix}-repeat-${today}`,
  };
}

export function isRunFormDeparted(
  provider: LlmProviderName,
  baselineSettings: ResolvedRunBaselineSettings | null,
  values: {
    readonly modelId: string;
    readonly serviceTier: ServiceTier;
    readonly thinkingLevel: RunThinkingLevel;
    readonly maxOutputTokens: string;
    readonly stream: boolean;
    readonly temperature: string;
  }
): boolean {
  if (provider !== 'GEMINI' || !baselineSettings) return false;
  return (
    values.modelId !== baselineSettings.modelId ||
    values.serviceTier !== baselineSettings.serviceTier ||
    values.thinkingLevel !== baselineSettings.thinkingLevel ||
    values.maxOutputTokens !== String(baselineSettings.maxOutputTokens) ||
    values.stream !== baselineSettings.stream ||
    Number(values.temperature) !== GEMINI_TEMPERATURE
  );
}
