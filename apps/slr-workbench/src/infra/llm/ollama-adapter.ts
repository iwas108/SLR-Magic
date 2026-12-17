import type {
  ApiModelSummary,
  LlmGenerateRequest,
  LlmGenerateResponse,
  LlmProviderPort,
} from '@/application/ports';
import {
  fetchWithTimeout,
  finalizeAdapterResponse,
  mapHttpFailureToLlmResponse,
  normalizeBaseUrl,
  readNdjsonWithIdleTimeout,
} from './http-llm-utils';

export interface OllamaAdapterOptions {
  readonly defaultBaseUrl?: string;
  readonly defaultTimeoutMs?: number;
  readonly defaultIdleTimeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}

export class OllamaAdapter implements LlmProviderPort {
  private readonly defaultBaseUrl: string;
  private readonly defaultTimeoutMs: number;
  private readonly defaultIdleTimeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options?: OllamaAdapterOptions) {
    this.defaultBaseUrl = options?.defaultBaseUrl ?? 'http://127.0.0.1:11434';
    this.defaultTimeoutMs = options?.defaultTimeoutMs ?? 300_000;
    this.defaultIdleTimeoutMs = options?.defaultIdleTimeoutMs ?? 90_000;
    this.fetchFn = options?.fetchFn ?? fetch;
  }

  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    const startMs = Date.now();
    const baseUrl = normalizeBaseUrl(request.baseUrl, this.defaultBaseUrl);
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const idleTimeoutMs = request.idleTimeoutMs ?? this.defaultIdleTimeoutMs;
    const stream = request.stream !== false;

    const docText = request.pdfDocument?.extractedText?.trim();
    const fullUserPrompt =
      docText && !request.userPrompt.includes(docText.slice(0, 120))
        ? `${request.userPrompt}\n\n[Full Text Document]\n${docText}`
        : request.userPrompt;
    const userMsg: Record<string, unknown> = {
      role: 'user',
      content: fullUserPrompt,
    };
    if (request.visionImages && request.visionImages.length > 0) {
      userMsg.images = request.visionImages.map((img) => img.base64Data);
    }

    const hasSchema =
      Boolean(request.responseSchema) &&
      Object.keys(request.responseSchema).length > 0;
    const bodyPayload: Record<string, unknown> = {
      model: request.modelId,
      messages: [
        { role: 'system', content: request.systemPrompt },
        userMsg,
      ],
      ...(hasSchema
        ? {
            format:
              request.jsonMode === 'json_schema' ? request.responseSchema : 'json',
          }
        : {}),
      stream,
      ...(request.thinkingLevel === 'MINIMAL' || request.thinkingLevel === 'LOW'
        ? { think: false }
        : {}),
      options: {
        temperature: request.temperature ?? 0,
        ...(request.numCtx !== undefined ? { num_ctx: request.numCtx } : {}),
        ...(request.maxOutputTokens !== undefined
          ? { num_predict: request.maxOutputTokens }
          : {}),
      },
    };
    if (request.keepAlive) {
      bodyPayload.keep_alive = request.keepAlive;
    }

    try {
      const { response, controller, clearTimer } = await fetchWithTimeout(
        this.fetchFn,
        `${baseUrl}/api/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
            'OllamaAdapter',
            errText.slice(0, 300)
          );
        }

        let content = '';
        let thinking = '';
        let inputTokens: number | null = null;
        let outputTokens: number | null = null;
        let finishReason: string | null = 'stop';

        if (stream && response.body) {
          await readNdjsonWithIdleTimeout(
            response.body,
            idleTimeoutMs,
            (chunk) => {
              const msg = chunk.message as Record<string, unknown> | undefined;
              if (msg && typeof msg.content === 'string') content += msg.content;
              if (msg && typeof msg.thinking === 'string') thinking += msg.thinking;
              if (typeof chunk.prompt_eval_count === 'number') {
                inputTokens = chunk.prompt_eval_count;
              }
              if (typeof chunk.eval_count === 'number') {
                outputTokens = chunk.eval_count;
              }
              if (chunk.done === true && typeof chunk.done_reason === 'string') {
                finishReason = chunk.done_reason;
              }
            },
            controller
          );
        } else {
          const data = (await response.json()) as Record<string, unknown>;
          const msg = data.message as Record<string, unknown> | undefined;
          content = typeof msg?.content === 'string' ? msg.content : '';
          thinking = typeof msg?.thinking === 'string' ? msg.thinking : '';
          inputTokens =
            typeof data.prompt_eval_count === 'number' ? data.prompt_eval_count : null;
          outputTokens =
            typeof data.eval_count === 'number' ? data.eval_count : null;
          finishReason =
            typeof data.done_reason === 'string' ? data.done_reason : 'stop';
        }

        const usageJson =
          inputTokens !== null || outputTokens !== null
            ? JSON.stringify({
                prompt_eval_count: inputTokens,
                eval_count: outputTokens,
              })
            : null;

        return finalizeAdapterResponse({
          provider: 'OLLAMA',
          rawContent: content,
          nativeThinking: thinking,
          inputTokens,
          outputTokens,
          durationMs: Date.now() - startMs,
          finishReason,
          streamed: stream,
          usageJson,
        });
      } finally {
        clearTimer();
      }
    } catch (err) {
      return mapHttpFailureToLlmResponse(err, Date.now() - startMs, 'OllamaAdapter');
    }
  }

  async listApiModels(
    fetchFnOverride?: typeof fetch,
    baseUrlOverride?: string
  ): Promise<ApiModelSummary[]> {
    const fn = fetchFnOverride ?? this.fetchFn;
    const baseUrl = normalizeBaseUrl(baseUrlOverride, this.defaultBaseUrl);
    const { response, clearTimer } = await fetchWithTimeout(
      fn,
      `${baseUrl}/api/tags`,
      { method: 'GET' },
      15_000
    );
    try {
      if (!response.ok) {
        throw new Error(`Ollama /api/tags failed with HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        models?: Array<{ name?: string; model?: string; size?: number }>;
      };
      return (data.models ?? [])
        .filter((m) => Boolean(m.name || m.model))
        .map((m) => {
          const id = (m.name ?? m.model)!;
          return {
            modelId: id,
            name: id,
            displayName: id,
            description: m.size ? `Ollama local model (${Math.round(m.size / 1e6)} MB)` : 'Ollama local model',
            supportedGenerationMethods: ['chat'],
            inputTokenLimit: null,
            outputTokenLimit: null,
          };
        });
    } finally {
      clearTimer();
    }
  }
}
