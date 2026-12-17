import type { LlmBackendKind, LocalEngineFlavor, ModelProfile } from '@slr-magic/contracts';
import type { DiscoveredModelSummary } from '@/domain/llm/model-hub-types';
import type { ProviderPreset } from '@/domain/llm/model-profile-policy';

export interface ModelProfileFormState {
  label: string;
  provider: LlmBackendKind;
  localFlavor: LocalEngineFlavor | '';
  baseUrl: string;
  modelId: string;
  peerClass: string;
  contextWindowTokens: string;
  maxOutputTokens: string;
  temperature: string;
  supportsVision: boolean;
  keepAlive: string;
  apiKeyVaultKey: string;
  customApiKeyHeader: string;
  inputUsdPerMtok: string;
  outputUsdPerMtok: string;
  notes: string;
  discoverBusy: boolean;
  discoverError: string | null;
  discoveredModels: DiscoveredModelSummary[];
}

export function createInitialModelProfileState(initialProfile?: ModelProfile | null): ModelProfileFormState {
  return {
    label: initialProfile?.label ?? 'Local Ollama Model',
    provider: initialProfile?.provider ?? 'OLLAMA',
    localFlavor: initialProfile?.localFlavor ?? (initialProfile ? '' : 'ollama'),
    baseUrl: initialProfile?.baseUrl ?? 'http://127.0.0.1:11434',
    modelId: initialProfile?.modelId ?? '',
    peerClass: initialProfile?.peerClass ?? '',
    contextWindowTokens: String(initialProfile?.contextWindowTokens ?? 8192),
    maxOutputTokens: String(initialProfile?.maxOutputTokens ?? 4096),
    temperature: String(initialProfile?.temperature ?? 0),
    supportsVision: Boolean(initialProfile?.supportsVision),
    keepAlive: initialProfile?.keepAlive ?? '',
    apiKeyVaultKey: initialProfile?.apiKeyVaultKey ?? '',
    customApiKeyHeader: initialProfile?.customApiKeyHeader ?? '',
    inputUsdPerMtok: String(initialProfile?.inputUsdPerMtok ?? 0),
    outputUsdPerMtok: String(initialProfile?.outputUsdPerMtok ?? 0),
    notes: initialProfile?.notes ?? '',
    discoverBusy: false,
    discoverError: null,
    discoveredModels: [],
  };
}

export type ModelProfileFormAction =
  | { type: 'PATCH'; patch: Partial<ModelProfileFormState> }
  | { type: 'SWITCH_PROVIDER'; provider: LlmBackendKind }
  | { type: 'APPLY_PRESET'; preset: ProviderPreset };

const PROVIDER_DEFAULT_ENDPOINTS: Record<LlmBackendKind, { baseUrl: string; localFlavor: LocalEngineFlavor | ''; apiKeyVaultKey: string }> = {
  OLLAMA: { baseUrl: 'http://127.0.0.1:11434', localFlavor: 'ollama', apiKeyVaultKey: '' },
  LOCAL_OPENAI: { baseUrl: 'http://127.0.0.1:8080/v1', localFlavor: 'llama_server', apiKeyVaultKey: '' },
  OPENAI: { baseUrl: 'https://api.openai.com/v1', localFlavor: '', apiKeyVaultKey: 'OPENAI_API_KEY' },
  ANTHROPIC: { baseUrl: 'https://api.anthropic.com', localFlavor: '', apiKeyVaultKey: 'ANTHROPIC_API_KEY' },
  OPENROUTER: { baseUrl: 'https://openrouter.ai/api/v1', localFlavor: '', apiKeyVaultKey: 'OPENROUTER_API_KEY' },
  GEMINI: { baseUrl: '', localFlavor: '', apiKeyVaultKey: 'GEMINI_API_KEY' },
};

export function modelProfileFormReducer(
  state: ModelProfileFormState,
  action: ModelProfileFormAction
): ModelProfileFormState {
  if (action.type === 'PATCH') {
    return { ...state, ...action.patch };
  }
  if (action.type === 'SWITCH_PROVIDER') {
    const defaults = PROVIDER_DEFAULT_ENDPOINTS[action.provider];
    return {
      ...state,
      provider: action.provider,
      baseUrl: defaults.baseUrl,
      localFlavor: defaults.localFlavor,
      apiKeyVaultKey: defaults.apiKeyVaultKey,
      discoveredModels: [],
      discoverError: null,
    };
  }
  const { preset } = action;
  return {
    ...state,
    provider: preset.provider,
    localFlavor: preset.localFlavor ?? '',
    baseUrl: preset.baseUrl ?? '',
    apiKeyVaultKey: preset.apiKeyVaultKey ?? '',
    label: preset.label,
    modelId: !state.modelId && preset.modelIdHint ? preset.modelIdHint : state.modelId,
    inputUsdPerMtok: preset.isLocal ? '0' : state.inputUsdPerMtok,
    outputUsdPerMtok: preset.isLocal ? '0' : state.outputUsdPerMtok,
    discoveredModels: [],
    discoverError: null,
  };
}

export function buildModelProfileDraftPayload(
  state: ModelProfileFormState,
  initialProfileId?: string
): Record<string, unknown> {
  return {
    ...(initialProfileId ? { id: initialProfileId } : {}),
    label: state.label.trim(),
    provider: state.provider,
    ...(state.localFlavor ? { localFlavor: state.localFlavor } : {}),
    ...(state.baseUrl.trim() ? { baseUrl: state.baseUrl.trim() } : {}),
    modelId: state.modelId.trim(),
    peerClass: state.peerClass.trim() || `${state.provider.toLowerCase()}:${state.modelId.trim() || 'model'}`,
    contextWindowTokens: Number(state.contextWindowTokens),
    maxOutputTokens: Number(state.maxOutputTokens),
    temperature: Number(state.temperature),
    supportsVision: state.supportsVision,
    ...(state.keepAlive.trim() ? { keepAlive: state.keepAlive.trim() } : {}),
    ...(state.apiKeyVaultKey.trim() ? { apiKeyVaultKey: state.apiKeyVaultKey.trim() } : {}),
    ...(state.customApiKeyHeader.trim() ? { customApiKeyHeader: state.customApiKeyHeader.trim() } : {}),
    inputUsdPerMtok: Number(state.inputUsdPerMtok),
    outputUsdPerMtok: Number(state.outputUsdPerMtok),
    ...(state.notes.trim() ? { notes: state.notes.trim() } : {}),
  };
}

export async function discoverModelsAtEndpoint(params: {
  provider: LlmBackendKind;
  baseUrl: string;
  apiKeyVaultKey: string;
  customApiKeyHeader: string;
}): Promise<{ ok: true; models: DiscoveredModelSummary[] } | { ok: false; error: string }> {
  const res = await fetch('/api/system/models/discover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: params.provider,
      baseUrl: params.baseUrl.trim() || undefined,
      apiKeyVaultKey: params.apiKeyVaultKey.trim() || undefined,
      customApiKeyHeader: params.customApiKeyHeader.trim() || undefined,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    models?: DiscoveredModelSummary[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error ?? 'Failed to discover models from endpoint.' };
  }
  return { ok: true, models: data.models ?? [] };
}
