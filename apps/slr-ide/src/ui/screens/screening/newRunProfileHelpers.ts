import type { ModelProfile } from '@slr-magic/contracts';
import {
  GEMINI_TEMPERATURE,
  type LlmProviderName,
  type ProjectStageSettings,
  type RunThinkingLevel,
  type ServiceTier,
} from '@/domain/screening/types';
import type { RunStageUi } from '@/ui/types';

export interface StageSettingsMapUi {
  readonly stage1: ProjectStageSettings | null;
  readonly stages24: ProjectStageSettings | null;
  readonly stage4?: ProjectStageSettings | null;
  readonly stageProfiles?: Partial<Record<'STAGE_1' | 'STAGES_2_4' | 'STAGE_4', ModelProfile>>;
}

export interface ResolvedRunBaselineSettings {
  readonly modelId: string;
  readonly serviceTier: ServiceTier;
  readonly thinkingLevel: RunThinkingLevel;
  readonly maxOutputTokens: number;
  readonly stream: boolean;
  readonly version: number | null;
  readonly fromProtocolSnapshot: boolean;
}

export function pickStageModelProfile(
  data: StageSettingsMapUi | null | undefined,
  stage: RunStageUi
): ModelProfile | null {
  if (!data?.stageProfiles) return null;
  if (stage === 'STAGE_4') {
    return data.stageProfiles.STAGE_4 ?? data.stageProfiles.STAGES_2_4 ?? null;
  }
  if (stage === 'STAGE_1') {
    return data.stageProfiles.STAGE_1 ?? null;
  }
  return data.stageProfiles.STAGES_2_4 ?? null;
}

export function computeNextRunDefaults(params: {
  readonly stage: RunStageUi;
  readonly provider: LlmProviderName;
  readonly base: ResolvedRunBaselineSettings | null;
  readonly e2eProviders?: ReadonlyArray<{
    readonly id: LlmProviderName;
    readonly defaultModelsByStage: Readonly<Record<string, string>>;
  }>;
}): {
  readonly modelId?: string;
  readonly serviceTier?: ServiceTier;
  readonly thinkingLevel?: RunThinkingLevel;
  readonly temperature?: string;
  readonly maxOutputTokens?: string;
  readonly stream: boolean;
} {
  if (params.provider !== 'GEMINI') {
    const e2eEntry = (params.e2eProviders ?? []).find((p) => p.id === params.provider);
    return {
      modelId: e2eEntry?.defaultModelsByStage[params.stage] ?? undefined,
      serviceTier: 'standard',
      thinkingLevel: 'LOW',
      temperature: '0',
      maxOutputTokens:
        params.stage === 'STAGE_4' && params.base
          ? String(params.base.maxOutputTokens)
          : '4096',
      stream: params.stage === 'STAGE_4' ? Boolean(params.base?.stream ?? true) : false,
    };
  }
  if (params.base) {
    return {
      modelId: params.base.modelId,
      serviceTier: params.base.serviceTier,
      thinkingLevel: params.base.thinkingLevel,
      maxOutputTokens: String(params.base.maxOutputTokens),
      stream: params.base.stream,
      temperature: String(GEMINI_TEMPERATURE),
    };
  }
  return { stream: params.stage === 'STAGE_4' };
}
