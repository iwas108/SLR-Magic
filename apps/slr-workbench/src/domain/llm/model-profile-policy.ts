import type {
  LlmBackendKind,
  LocalEngineFlavor,
  ModelProfile,
} from '@slr-magic/contracts';
import type { LlmProviderName } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { isSupportedSecretKey, type VaultSecretKey } from '@/domain/vault/vault-policy';

import { PROVIDER_PRESETS, type ProviderPreset } from './provider-presets';

export { PROVIDER_PRESETS, type ProviderPreset };

const VALID_PROVIDERS = new Set<string>([
  'OLLAMA',
  'LOCAL_OPENAI',
  'GEMINI',
  'OPENAI',
  'ANTHROPIC',
  'OPENROUTER',
]);

export function isRealLlmProvider(provider: LlmProviderName | string): boolean {
  return VALID_PROVIDERS.has(provider);
}

const VALID_FLAVORS = new Set<string>([
  'ollama',
  'llama_server',
  'lm_studio',
  'vllm',
]);

export function isLocalLlmProvider(provider: LlmProviderName | LlmBackendKind): boolean {
  return provider === 'OLLAMA' || provider === 'LOCAL_OPENAI';
}

export function isLocalHostUrl(baseUrl?: string): boolean {
  if (!baseUrl || !baseUrl.trim()) return true;
  try {
    const parsed = new URL(baseUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === '127.0.0.1' || host === 'localhost' || host === '::1' || host.endsWith('.local')) {
      return true;
    }
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
    if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
    return false;
  } catch {
    return false;
  }
}

export function getDefaultVaultKeyForProvider(
  provider: LlmProviderName | LlmBackendKind
): VaultSecretKey | null {
  if (provider === 'GEMINI') return 'GEMINI_API_KEY';
  if (provider === 'OPENAI') return 'OPENAI_API_KEY';
  if (provider === 'ANTHROPIC') return 'ANTHROPIC_API_KEY';
  if (provider === 'OPENROUTER') return 'OPENROUTER_API_KEY';
  if (provider === 'LOCAL_OPENAI') return 'CUSTOM_OPENAI_API_KEY';
  return null;
}

export function formatProviderDisplayLabel(
  provider: LlmProviderName | LlmBackendKind,
  localFlavor?: LocalEngineFlavor
): string {
  if (provider === 'OLLAMA') return 'Ollama (Local)';
  if (provider === 'LOCAL_OPENAI') {
    if (localFlavor === 'llama_server') return 'llama-server (Local)';
    if (localFlavor === 'lm_studio') return 'LM Studio (Local)';
    if (localFlavor === 'vllm') return 'vLLM (Local)';
    return 'OpenAI-Compatible';
  }
  if (provider === 'OPENAI') return 'OpenAI';
  if (provider === 'ANTHROPIC') return 'Anthropic';
  if (provider === 'OPENROUTER') return 'OpenRouter';
  if (provider === 'GEMINI') return 'Google Gemini';
  return 'Mock (test)';
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateModelProfileInput(
  input: unknown,
  fallbackId?: string
): Result<ModelProfile> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return err('VALIDATION_ERROR', 'Model profile payload must be an object.');
  }
  const raw = input as Record<string, unknown>;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : (fallbackId ?? '');
  if (!id) {
    return err('VALIDATION_ERROR', 'Model profile ID is required.');
  }
  const label = typeof raw.label === 'string' ? raw.label.trim() : '';
  if (!label) {
    return err('VALIDATION_ERROR', 'Profile display name is required.');
  }
  const provider = typeof raw.provider === 'string' ? raw.provider.trim().toUpperCase() : '';
  if (!VALID_PROVIDERS.has(provider)) {
    return err('VALIDATION_ERROR', `Unsupported provider: ${provider || 'empty'}.`);
  }
  const typedProvider = provider as LlmBackendKind;
  const modelId = typeof raw.modelId === 'string' ? raw.modelId.trim() : '';
  if (!modelId) {
    return err('VALIDATION_ERROR', 'Model ID is required.');
  }
  const peerClass = typeof raw.peerClass === 'string' && raw.peerClass.trim()
    ? raw.peerClass.trim()
    : `${provider.toLowerCase()}:${modelId}`;

  const rawFlavor = typeof raw.localFlavor === 'string' && raw.localFlavor.trim()
    ? raw.localFlavor.trim()
    : undefined;
  if (rawFlavor && !VALID_FLAVORS.has(rawFlavor)) {
    return err('VALIDATION_ERROR', `Unsupported local engine flavor: ${rawFlavor}.`);
  }

  const rawBaseUrl = typeof raw.baseUrl === 'string' && raw.baseUrl.trim()
    ? raw.baseUrl.trim().replace(/\/+$/, '')
    : undefined;
  if (rawBaseUrl && !isValidHttpUrl(rawBaseUrl)) {
    return err('VALIDATION_ERROR', 'Base URL must be a valid http:// or https:// URL.');
  }
  if ((typedProvider === 'OLLAMA' || typedProvider === 'LOCAL_OPENAI') && !rawBaseUrl) {
    return err('VALIDATION_ERROR', 'Base URL is required for Ollama and OpenAI-compatible endpoints.');
  }

  const contextWindowTokens =
    raw.contextWindowTokens === undefined ? 8192 : Number(raw.contextWindowTokens);
  if (!Number.isInteger(contextWindowTokens) || contextWindowTokens < 512) {
    return err('VALIDATION_ERROR', 'Context window tokens must be an integer >= 512.');
  }

  const maxOutputTokens =
    raw.maxOutputTokens === undefined ? 4096 : Number(raw.maxOutputTokens);
  if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 128 || maxOutputTokens > 131072) {
    return err('VALIDATION_ERROR', 'Max output tokens must be an integer between 128 and 131072.');
  }

  const temperature = raw.temperature === undefined ? 0 : Number(raw.temperature);
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    return err('VALIDATION_ERROR', 'Temperature must be between 0 and 2.');
  }

  const rawVaultKey = typeof raw.apiKeyVaultKey === 'string' && raw.apiKeyVaultKey.trim()
    ? raw.apiKeyVaultKey.trim()
    : undefined;
  if (rawVaultKey && !isSupportedSecretKey(rawVaultKey)) {
    return err('VALIDATION_ERROR', `Unsupported vault key reference: ${rawVaultKey}.`);
  }

  const customApiKeyHeader =
    typeof raw.customApiKeyHeader === 'string' && raw.customApiKeyHeader.trim()
      ? raw.customApiKeyHeader.trim()
      : undefined;
  if (customApiKeyHeader && !/^[A-Za-z0-9-]+$/.test(customApiKeyHeader)) {
    return err('VALIDATION_ERROR', 'Custom API key header may only contain letters, digits, and hyphens.');
  }

  const localEndpoint = isLocalLlmProvider(typedProvider) && isLocalHostUrl(rawBaseUrl);
  const rawInPrice = raw.inputUsdPerMtok === undefined ? 0 : Number(raw.inputUsdPerMtok);
  const rawOutPrice = raw.outputUsdPerMtok === undefined ? 0 : Number(raw.outputUsdPerMtok);
  if (!Number.isFinite(rawInPrice) || rawInPrice < 0 || !Number.isFinite(rawOutPrice) || rawOutPrice < 0) {
    return err('VALIDATION_ERROR', 'Token prices must be non-negative numbers.');
  }

  const keepAlive = typeof raw.keepAlive === 'string' && raw.keepAlive.trim()
    ? raw.keepAlive.trim()
    : undefined;
  const notes = typeof raw.notes === 'string' && raw.notes.trim()
    ? raw.notes.trim().slice(0, 500)
    : undefined;

  return ok({
    id,
    label,
    provider: typedProvider,
    ...(rawFlavor ? { localFlavor: rawFlavor as LocalEngineFlavor } : {}),
    ...(rawBaseUrl ? { baseUrl: rawBaseUrl } : {}),
    modelId,
    peerClass,
    contextWindowTokens,
    maxOutputTokens,
    temperature,
    supportsVision: Boolean(raw.supportsVision),
    ...(keepAlive ? { keepAlive } : {}),
    ...(rawVaultKey ? { apiKeyVaultKey: rawVaultKey } : {}),
    ...(customApiKeyHeader ? { customApiKeyHeader } : {}),
    ...(notes ? { notes } : {}),
    inputUsdPerMtok: localEndpoint ? 0 : rawInPrice,
    outputUsdPerMtok: localEndpoint ? 0 : rawOutPrice,
  });
}

export function resolveModelProfileForRun(
  profiles: ReadonlyArray<ModelProfile>,
  query: {
    readonly profileId?: string;
    readonly provider: LlmProviderName;
    readonly modelId: string;
  }
): ModelProfile | null {
  if (query.profileId) {
    const byId = profiles.find((p) => p.id === query.profileId);
    if (byId) return byId;
  }
  return (
    profiles.find(
      (p) => p.provider === query.provider && p.modelId === query.modelId
    ) ?? null
  );
}
