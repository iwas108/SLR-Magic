import type { LlmBackendKind, ModelProfile } from '@slr-magic/contracts';
import type {
  ApiModelSummary,
  AuditEventRepositoryPort,
  LlmGenerateRequest,
  VaultSessionPort,
} from '@/application/ports';
import type { ModelProfileTestResult } from '@/domain/llm/model-hub-types';
import {
  getDefaultVaultKeyForProvider,
  isLocalHostUrl,
  isLocalLlmProvider,
} from '@/domain/llm/model-profile-policy';
import { computeCallCostUsd } from '@/domain/screening/prompt-and-cost';
import { err, ok, type Result } from '@/domain/shared/result';
import { isSupportedSecretKey, type VaultSecretKey } from '@/domain/vault/vault-policy';
import { GeminiInteractionsProvider } from './gemini-interactions-provider';
import { fetchWithTimeout, normalizeBaseUrl } from './http-llm-utils';
import { CompositeLlmProvider } from './llm-provider';
import { LocalOpenAiAdapter } from './local-openai-adapter';
import { OllamaAdapter } from './ollama-adapter';

export type { ModelProfileTestResult };

export interface DiscoverModelsInput {
  readonly provider: LlmBackendKind;
  readonly baseUrl?: string;
  readonly apiKeyVaultKey?: string;
  readonly customApiKeyHeader?: string;
}

export class ModelProviderRouter {
  private readonly composite: CompositeLlmProvider;
  private readonly ollama: OllamaAdapter;
  private readonly localOpenAi: LocalOpenAiAdapter;
  private readonly gemini: GeminiInteractionsProvider;
  private readonly fetchFn: typeof fetch;

  constructor(
    private readonly vaultSession: VaultSessionPort,
    auditEvents?: AuditEventRepositoryPort,
    fetchFn?: typeof fetch
  ) {
    this.fetchFn = fetchFn ?? fetch;
    this.composite = new CompositeLlmProvider(vaultSession, auditEvents, {
      fetchFn: this.fetchFn,
    });
    this.ollama = new OllamaAdapter({ fetchFn: this.fetchFn });
    this.localOpenAi = new LocalOpenAiAdapter({ fetchFn: this.fetchFn });
    this.gemini = new GeminiInteractionsProvider(vaultSession, auditEvents);
  }

  private resolveSecret(
    provider: LlmBackendKind,
    explicitVaultKey?: string
  ): { readonly vaultKey: VaultSecretKey | null; readonly value?: string } {
    const trimmedExplicit = explicitVaultKey?.trim();
    if ((provider === 'LOCAL_OPENAI' || provider === 'OLLAMA') && !trimmedExplicit) {
      return { vaultKey: null };
    }
    const chosen =
      trimmedExplicit && isSupportedSecretKey(trimmedExplicit)
        ? trimmedExplicit
        : getDefaultVaultKeyForProvider(provider);
    if (!chosen) return { vaultKey: null };
    const secrets = this.vaultSession.isUnlocked()
      ? this.vaultSession.getUnlockedSecrets()
      : null;
    return {
      vaultKey: chosen,
      value: secrets?.[chosen]?.trim() || undefined,
    };
  }

  async discoverModels(
    input: DiscoverModelsInput
  ): Promise<Result<ApiModelSummary[]>> {
    try {
      if (input.provider === 'OLLAMA') {
        const models = await this.ollama.listApiModels(this.fetchFn, input.baseUrl);
        return ok(models);
      }

      if (input.provider === 'GEMINI') {
        const models = await this.gemini.listApiModels(this.fetchFn);
        return ok(models);
      }

      const secret = this.resolveSecret(input.provider, input.apiKeyVaultKey);

      if (input.provider === 'ANTHROPIC') {
        if (!secret.value) {
          return err(
            'UNAUTHORIZED',
            'Anthropic API key is not unlocked in the local vault.'
          );
        }
        const baseUrl = normalizeBaseUrl(
          input.baseUrl,
          'https://api.anthropic.com'
        );
        const { response, clearTimer } = await fetchWithTimeout(
          this.fetchFn,
          `${baseUrl}/v1/models`,
          {
            method: 'GET',
            headers: {
              'x-api-key': secret.value,
              'anthropic-version': '2023-06-01',
            },
          },
          15_000
        );
        try {
          if (!response.ok) {
            return err(
              'VALIDATION_ERROR',
              `Anthropic /v1/models returned HTTP ${response.status}.`
            );
          }
          const data = (await response.json()) as {
            data?: Array<{ id?: string; display_name?: string }>;
          };
          const list: ApiModelSummary[] = (data.data ?? [])
            .filter((m) => Boolean(m.id))
            .map((m) => ({
              modelId: m.id!,
              name: m.id!,
              displayName: m.display_name ?? m.id!,
              description: 'Anthropic model',
              supportedGenerationMethods: ['messages'],
              inputTokenLimit: null,
              outputTokenLimit: null,
            }));
          return ok(list);
        } finally {
          clearTimer();
        }
      }

      const defaultUrl =
        input.provider === 'OPENAI'
          ? 'https://api.openai.com/v1'
          : input.provider === 'OPENROUTER'
            ? 'https://openrouter.ai/api/v1'
            : 'http://127.0.0.1:8080/v1';

      if (
        (input.provider === 'OPENAI' || input.provider === 'OPENROUTER') &&
        !secret.value
      ) {
        return err(
          'UNAUTHORIZED',
          `${input.provider === 'OPENAI' ? 'OpenAI' : 'OpenRouter'} API key is not unlocked in the local vault.`
        );
      }

      const models = await this.localOpenAi.listApiModels(
        this.fetchFn,
        input.baseUrl ?? defaultUrl,
        secret.value,
        input.customApiKeyHeader
      );
      return ok(models);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return err('VALIDATION_ERROR', msg);
    }
  }

  async testModelProfile(input: {
    readonly profile: ModelProfile;
    readonly samplePrompt?: string;
    readonly systemPrompt?: string;
    readonly responseSchema?: Record<string, unknown>;
  }): Promise<ModelProfileTestResult> {
    return this.generateWithProfile({
      profile: input.profile,
      systemPrompt:
        input.systemPrompt?.trim() ||
        'You are a systematic literature review assistant. Reply concisely.',
      userPrompt:
        input.samplePrompt?.trim() ||
        'Reply with a short confirmation sentence stating you are ready for systematic literature review screening.',
      responseSchema: input.responseSchema,
      maxOutputTokens: Math.min(input.profile.maxOutputTokens, 512),
      recordId: `ping-${input.profile.id}`,
      timeoutMs: isLocalLlmProvider(input.profile.provider) ? 180_000 : 45_000,
    });
  }

  async generateWithProfile(input: {
    readonly profile: ModelProfile;
    readonly systemPrompt: string;
    readonly userPrompt: string;
    readonly responseSchema?: Record<string, unknown>;
    readonly maxOutputTokens?: number;
    readonly temperatureOverride?: number;
    readonly recordId?: string;
    readonly timeoutMs?: number;
  }): Promise<ModelProfileTestResult> {
    const p = input.profile;
    const isLocal = isLocalLlmProvider(p.provider) && isLocalHostUrl(p.baseUrl);
    const secret = this.resolveSecret(p.provider, p.apiKeyVaultKey);
    const estimatedTokens =
      Math.ceil((input.systemPrompt.length + input.userPrompt.length) / 3) +
      (input.maxOutputTokens ?? 2048);
    const effectiveNumCtx =
      p.provider === 'OLLAMA'
        ? Math.min(p.contextWindowTokens, Math.max(8192, Math.ceil(estimatedTokens * 1.5)))
        : p.contextWindowTokens;
    const effectiveTimeoutMs = isLocalLlmProvider(p.provider)
      ? Math.max(input.timeoutMs ?? 180_000, 300_000)
      : (input.timeoutMs ?? 60_000);

    const hasSchema =
      Boolean(input.responseSchema) && Object.keys(input.responseSchema!).length > 0;
    const isNonThinkingGemini =
      p.provider === 'GEMINI' && (/gemma/i.test(p.modelId) || !hasSchema);
    const request: LlmGenerateRequest = {
      provider: p.provider,
      modelId: p.modelId,
      thinkingLevel: isNonThinkingGemini ? 'MINIMAL' : 'LOW',
      serviceTier: 'standard',
      systemPrompt: input.systemPrompt,
      userPrompt: input.userPrompt,
      responseSchema: hasSchema ? input.responseSchema! : {},
      ...(hasSchema ? { jsonMode: 'json_schema' as const } : {}),
      recordId: input.recordId ?? `profile-${p.id}`,
      attemptNumber: 1,
      temperature: input.temperatureOverride !== undefined ? input.temperatureOverride : p.temperature,
      maxOutputTokens: input.maxOutputTokens ?? p.maxOutputTokens,
      stream: p.provider === 'OLLAMA',
      baseUrl: p.baseUrl,
      apiKey: secret.value,
      apiKeyVaultKey: p.apiKeyVaultKey,
      customApiKeyHeader: p.customApiKeyHeader,
      numCtx: effectiveNumCtx,
      keepAlive: p.keepAlive,
      timeoutMs: effectiveTimeoutMs,
    };

    const res = await this.composite.generate(request);
    const inTok = res.inputTokens ?? 0;
    const outTok = res.outputTokens ?? 0;
    const thinkTok = res.thinkingTokens ?? 0;
    const costUsd = isLocal
      ? 0
      : computeCallCostUsd({
          inputTokens: inTok,
          outputTokens: outTok,
          thinkingTokens: thinkTok,
          price: {
            modelId: p.modelId,
            tier: 'standard',
            effectiveFrom: '2026-01-01',
            inputUsdPerMtok: p.inputUsdPerMtok,
            outputUsdPerMtok: p.outputUsdPerMtok,
            cachedInputUsdPerMtok: null,
            tier2ThresholdTokens: null,
            tier2InputUsdPerMtok: null,
            tier2OutputUsdPerMtok: null,
            tier2CachedInputUsdPerMtok: null,
            sourceUrl: 'model-profile',
            retrievedAt: new Date().toISOString(),
          },
        });

    return {
      ok: res.status === 'completed' || res.status === 'incomplete',
      status: res.status,
      provider: p.provider,
      modelId: p.modelId,
      responseText: res.rawResponseText,
      reasoningTrace: res.reasoningTrace ?? null,
      strippedReasoningChars: res.strippedReasoningChars ?? 0,
      durationMs: res.durationMs,
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
      thinkingTokens: res.thinkingTokens,
      tokensPerSecond: res.tokensPerSecond ?? 0,
      costUsd,
      isLocal,
      errorCode: res.errorCode ?? null,
      errorMessage: res.errorMessage ?? null,
    };
  }
}
