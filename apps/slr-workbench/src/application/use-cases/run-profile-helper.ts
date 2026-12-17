import type { ModelProfile } from '@slr-magic/contracts';
import {
  isLocalLlmProvider,
  isRealLlmProvider,
  resolveModelProfileForRun,
} from '@/domain/llm/model-profile-policy';
import { findActivePrice } from '@/domain/screening/model-data';
import type {
  LlmProviderName,
  ModelPrice,
  ProjectStageSettings,
  RunRecord,
  RunThinkingLevel,
  ScreeningStage,
  ServiceTier,
} from '@/domain/screening/types';
import type { AppSettingsRepositoryPort, ScreeningRepositoryPort } from '../ports';
import {
  getRunModelProfileSnapshot,
  listModelProfiles,
} from './model-profiles-use-cases';

export function buildProfilePricingFallback(
  profile: ModelProfile | null,
  nowIso: string
): ModelPrice | null {
  if (!profile || isLocalLlmProvider(profile.provider)) {
    return null;
  }
  if (profile.inputUsdPerMtok <= 0 && profile.outputUsdPerMtok <= 0) {
    return null;
  }
  return {
    modelId: profile.modelId,
    tier: 'standard',
    effectiveFrom: nowIso.slice(0, 10),
    inputUsdPerMtok: profile.inputUsdPerMtok,
    outputUsdPerMtok: profile.outputUsdPerMtok,
    cachedInputUsdPerMtok: null,
    tier2ThresholdTokens: null,
    tier2InputUsdPerMtok: null,
    tier2OutputUsdPerMtok: null,
    tier2CachedInputUsdPerMtok: null,
    sourceUrl: 'model-profile',
    retrievedAt: nowIso,
  };
}

export function resolveRunBaselineOrProfileFallback(params: {
  readonly appSettings: AppSettingsRepositoryPort;
  readonly projectId: string;
  readonly stage: ScreeningStage;
  readonly provider: LlmProviderName;
  readonly modelId: string;
  readonly modelProfileId?: string;
  readonly thinkingLevel: RunThinkingLevel;
  readonly effectiveStageSettings: ProjectStageSettings | null;
  readonly nowIso: string;
}): {
  readonly matchedProfile: ModelProfile | null;
  readonly baselineSettings: ProjectStageSettings | null;
} {
  const profiles = listModelProfiles({ appSettings: params.appSettings });
  const matchedProfile = resolveModelProfileForRun(profiles, {
    profileId: params.modelProfileId,
    provider: params.provider,
    modelId: params.modelId,
  });

  if (params.effectiveStageSettings) {
    return {
      matchedProfile,
      baselineSettings: params.effectiveStageSettings,
    };
  }

  if (params.provider !== 'GEMINI' && isRealLlmProvider(params.provider)) {
    const stageGroup =
      params.stage === 'STAGE_1'
        ? 'STAGE_1'
        : params.stage === 'STAGE_4'
          ? 'STAGE_4'
          : 'STAGES_2_4';
    return {
      matchedProfile,
      baselineSettings: {
        id: 'profile-fallback',
        projectId: params.projectId,
        stageGroup,
        version: 1,
        modelId: params.modelId,
        serviceTier: 'standard',
        thinkingLevel: params.thinkingLevel,
        maxOutputTokens: matchedProfile?.maxOutputTokens ?? 4096,
        stream: params.stage === 'STAGE_4',
        changedBy: 'system',
        changeReason: 'Multi-vendor profile default',
        createdAt: params.nowIso,
      },
    };
  }

  return { matchedProfile, baselineSettings: null };
}

export function resolveActiveProfileForCall(
  appSettings: AppSettingsRepositoryPort,
  runId: string,
  provider: LlmProviderName,
  modelId: string
): ModelProfile | null {
  return (
    getRunModelProfileSnapshot({ appSettings }, runId) ??
    resolveModelProfileForRun(listModelProfiles({ appSettings }), {
      provider,
      modelId,
    })
  );
}

export function buildStageLlmRequest(params: {
  readonly appSettings: AppSettingsRepositoryPort;
  readonly run: {
    readonly id: string;
    readonly provider: LlmProviderName;
    readonly modelId: string;
    readonly thinkingLevel: RunThinkingLevel;
    readonly temperature: number | null;
    readonly maxOutputTokens: number | null;
    readonly stream?: boolean;
  };
  readonly stage: ScreeningStage;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly responseSchema: Record<string, unknown>;
  readonly recordId: string;
  readonly attemptNumber: number;
  readonly serviceTier: 'standard' | 'flex' | 'batch';
  readonly pdfDocument: unknown;
}) {
  const runProfile = resolveActiveProfileForCall(
    params.appSettings,
    params.run.id,
    params.run.provider,
    params.run.modelId
  );
  const maxOut = params.run.maxOutputTokens ?? (params.stage === 'STAGE_4' ? 65536 : 4096);
  const estTokens = Math.ceil((params.systemPrompt.length + params.userPrompt.length) / 3) + maxOut;
  const effectiveNumCtx =
    runProfile?.contextWindowTokens
      ? params.run.provider === 'OLLAMA'
        ? Math.min(runProfile.contextWindowTokens, Math.max(8192, Math.ceil(estTokens * 1.5)))
        : runProfile.contextWindowTokens
      : undefined;

  return {
    provider: params.run.provider,
    modelId: params.run.modelId,
    thinkingLevel: params.run.thinkingLevel,
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
    responseSchema: params.responseSchema,
    recordId: params.recordId,
    attemptNumber: params.attemptNumber,
    stage: params.stage,
    temperature: params.run.temperature !== null ? params.run.temperature : undefined,
    serviceTier: params.serviceTier,
    maxOutputTokens: maxOut,
    stream: params.run.stream ?? params.stage === 'STAGE_4',
    pdfDocument: params.pdfDocument as never,
    ...(runProfile?.baseUrl ? { baseUrl: runProfile.baseUrl } : {}),
    ...(effectiveNumCtx ? { numCtx: effectiveNumCtx } : {}),
    ...(runProfile?.keepAlive ? { keepAlive: runProfile.keepAlive } : {}),
    ...(runProfile?.apiKeyVaultKey
      ? { apiKeyVaultKey: runProfile.apiKeyVaultKey }
      : {}),
    ...(runProfile?.customApiKeyHeader
      ? { customApiKeyHeader: runProfile.customApiKeyHeader }
      : {}),
    ...(params.run.provider !== 'GEMINI' && isRealLlmProvider(params.run.provider)
      ? { jsonMode: params.run.provider === 'OLLAMA' ? ('json_schema' as const) : ('json_object' as const) }
      : {}),
  };
}

export function resolvePreviewProfilePrice(params: {
  readonly appSettings: AppSettingsRepositoryPort;
  readonly provider: LlmProviderName;
  readonly modelId: string;
  readonly modelProfileId?: string;
  readonly nowIso: string;
}): ModelPrice | null {
  if (params.provider === 'GEMINI' || !isRealLlmProvider(params.provider)) return null;
  const matched = resolveModelProfileForRun(
    listModelProfiles({ appSettings: params.appSettings }),
    {
      profileId: params.modelProfileId,
      provider: params.provider,
      modelId: params.modelId,
    }
  );
  return buildProfilePricingFallback(matched, params.nowIso);
}

export function resolveRunActivePrice(params: {
  readonly appSettings: AppSettingsRepositoryPort;
  readonly screening: Pick<ScreeningRepositoryPort, 'findModelPrices'>;
  readonly run: Pick<RunRecord, 'id' | 'provider' | 'modelId'>;
  readonly serviceTier: ServiceTier;
  readonly nowIso: string;
}): ModelPrice | null {
  if (params.run.provider === 'GEMINI') {
    return findActivePrice(
      params.screening.findModelPrices(params.run.modelId),
      params.run.modelId,
      params.serviceTier,
      params.nowIso
    );
  }
  if (isRealLlmProvider(params.run.provider) && !isLocalLlmProvider(params.run.provider)) {
    const profile = resolveActiveProfileForCall(
      params.appSettings,
      params.run.id,
      params.run.provider,
      params.run.modelId
    );
    return buildProfilePricingFallback(profile, params.nowIso);
  }
  return null;
}
