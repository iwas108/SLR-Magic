import type {
  ApiModelSummary,
  LlmGenerateRequest,
  LlmGenerateResponse,
  LlmProviderPort,
} from '@/application/ports';
import type { LlmProviderName } from '@/domain/screening/types';
import {
  fetchWithTimeout,
  finalizeAdapterResponse,
  mapHttpFailureToLlmResponse,
  normalizeBaseUrl,
} from './http-llm-utils';

export interface LocalOpenAiAdapterOptions {
  readonly provider?: LlmProviderName;
  readonly defaultBaseUrl?: string;
  readonly defaultTimeoutMs?: number;
  readonly isLocal?: boolean;
  readonly resolveApiKey?: (request: LlmGenerateRequest) => string | undefined;
  readonly extraHeaders?: Readonly<Record<string, string>>;
  readonly fetchFn?: typeof fetch;
}

function resolveV1Endpoint(baseUrl: string, suffix: string): string {
  return baseUrl.endsWith('/v1') ? `${baseUrl}${suffix}` : `${baseUrl}/v1${suffix}`;
}

export class LocalOpenAiAdapter implements LlmProviderPort {
  private readonly providerName: LlmProviderName;
  private readonly defaultBaseUrl: string;
  private readonly defaultTimeoutMs: number;
  private readonly isLocal: boolean;
  private readonly resolveApiKey?: (request: LlmGenerateRequest) => string | undefined;
  private readonly extraHeaders: Readonly<Record<string, string>>;
  private readonly fetchFn: typeof fetch;

  constructor(options?: LocalOpenAiAdapterOptions) {
    this.providerName = options?.provider ?? 'LOCAL_OPENAI';
    this.defaultBaseUrl = options?.defaultBaseUrl ?? 'http://127.0.0.1:8080';
    this.defaultTimeoutMs = options?.defaultTimeoutMs ?? 120_000;
    this.isLocal = options?.isLocal ?? true;
    this.resolveApiKey = options?.resolveApiKey;
    this.extraHeaders = options?.extraHeaders ?? {};
    this.fetchFn = options?.fetchFn ?? fetch;
  }

  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    const startMs = Date.now();
    const baseUrl = normalizeBaseUrl(request.baseUrl, this.defaultBaseUrl);
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const apiKey = request.apiKey ?? this.resolveApiKey?.(request);

    const docText = request.pdfDocument?.extractedText?.trim();
    const fullUserPrompt =
      docText && !request.userPrompt.includes(docText.slice(0, 120))
        ? `${request.userPrompt}\n\n[Full Text Document]\n${docText}`
        : request.userPrompt;

    const userContent: unknown =
      request.visionImages && request.visionImages.length > 0
        ? [
            { type: 'text', text: fullUserPrompt },
            ...request.visionImages.map((img) => ({
              type: 'image_url',
              image_url: { url: `data:${img.mimeType};base64,${img.base64Data}` },
            })),
          ]
        : fullUserPrompt;

    const hasSchema =
      Boolean(request.responseSchema) &&
      Object.keys(request.responseSchema).length > 0;
    const responseFormat = !hasSchema
      ? undefined
      : request.jsonMode === 'json_schema'
        ? {
            type: 'json_schema',
            json_schema: {
              name: 'slr_output',
              strict: true,
              schema: request.responseSchema,
            },
          }
        : { type: 'json_object' };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...this.extraHeaders,
      ...(request.extraHeaders ?? {}),
    };
    if (apiKey) {
      if (request.customApiKeyHeader) {
        headers[request.customApiKeyHeader] = apiKey;
      } else {
        headers.Authorization = `Bearer ${apiKey}`;
      }
    }

    const isReasoningModel = /(?:^|\/)(o1|o3|o4|gpt-5)/i.test(request.modelId.trim());
    const bodyPayload: Record<string, unknown> = {
      model: request.modelId,
      messages: [
        { role: 'system', content: request.systemPrompt },
        { role: 'user', content: userContent },
      ],
      ...(isReasoningModel ? {} : { temperature: request.temperature ?? 0 }),
      ...(responseFormat ? { response_format: responseFormat } : {}),
      stream: false,
      ...(request.maxOutputTokens !== undefined
        ? isReasoningModel
          ? { max_completion_tokens: request.maxOutputTokens }
          : { max_tokens: request.maxOutputTokens }
        : {}),
    };

    const endpoint = resolveV1Endpoint(baseUrl, '/chat/completions');
    try {
      const { response, clearTimer } = await fetchWithTimeout(
        this.fetchFn,
        endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(bodyPayload),
        },
        timeoutMs
      );

      try {
        if (!response.ok) {
          const errText = await response.text().catch(() => '');
          return mapHttpFailureToLlmResponse(
            response.status,
            Date.now() - startMs,
            this.providerName,
            errText.slice(0, 300)
          );
        }

        const data = (await response.json()) as {
          choices?: Array<{
            finish_reason?: string | null;
            message?: { content?: string | null; reasoning_content?: string | null };
          }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            completion_tokens_details?: { reasoning_tokens?: number };
          };
        };

        const choice = data.choices?.[0];
        const rawContent = choice?.message?.content ?? '';
        const reasoningContent = choice?.message?.reasoning_content ?? '';
        const inputTokens =
          typeof data.usage?.prompt_tokens === 'number' ? data.usage.prompt_tokens : null;
        const outputTokens =
          typeof data.usage?.completion_tokens === 'number'
            ? data.usage.completion_tokens
            : null;
        const thinkingTokens =
          typeof data.usage?.completion_tokens_details?.reasoning_tokens === 'number'
            ? data.usage.completion_tokens_details.reasoning_tokens
            : null;

        return finalizeAdapterResponse({
          provider: this.isLocal ? 'LOCAL_OPENAI' : this.providerName,
          rawContent,
          nativeThinking: reasoningContent,
          inputTokens,
          outputTokens,
          thinkingTokens,
          durationMs: Date.now() - startMs,
          finishReason: choice?.finish_reason ?? 'stop',
          streamed: false,
          usageJson: data.usage ? JSON.stringify(data.usage) : null,
        });
      } finally {
        clearTimer();
      }
    } catch (err) {
      return mapHttpFailureToLlmResponse(err, Date.now() - startMs, this.providerName);
    }
  }

  async listApiModels(
    fetchFnOverride?: typeof fetch,
    baseUrlOverride?: string,
    apiKeyOverride?: string,
    customHeaderOverride?: string
  ): Promise<ApiModelSummary[]> {
    const fn = fetchFnOverride ?? this.fetchFn;
    const baseUrl = normalizeBaseUrl(baseUrlOverride, this.defaultBaseUrl);
    const endpoint = resolveV1Endpoint(baseUrl, '/models');
    const headers: Record<string, string> = { ...this.extraHeaders };
    if (apiKeyOverride?.trim()) {
      if (customHeaderOverride?.trim()) {
        headers[customHeaderOverride.trim()] = apiKeyOverride.trim();
      } else {
        headers.Authorization = `Bearer ${apiKeyOverride.trim()}`;
      }
    }
    const { response, clearTimer } = await fetchWithTimeout(
      fn,
      endpoint,
      { method: 'GET', headers },
      15_000
    );
    try {
      if (!response.ok) {
        throw new Error(`${this.providerName} /v1/models failed with HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        data?: Array<{ id?: string; owned_by?: string }>;
      };
      return (data.data ?? [])
        .filter((m) => Boolean(m.id))
        .map((m) => ({
          modelId: m.id!,
          name: m.id!,
          displayName: m.id!,
          description: m.owned_by ? `Engine: ${m.owned_by}` : `${this.providerName} model`,
          supportedGenerationMethods: ['chat/completions'],
          inputTokenLimit: null,
          outputTokenLimit: null,
        }));
    } finally {
      clearTimer();
    }
  }
}
