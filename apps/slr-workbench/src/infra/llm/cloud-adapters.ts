import type {
  LlmGenerateRequest,
  LlmGenerateResponse,
  LlmProviderPort,
  VaultSessionPort,
} from '@/application/ports';
import { GeminiInteractionsProvider } from './gemini-interactions-provider';
import {
  fetchWithTimeout,
  finalizeAdapterResponse,
  mapHttpFailureToLlmResponse,
  normalizeBaseUrl,
} from './http-llm-utils';
import { LocalOpenAiAdapter } from './local-openai-adapter';

export { GeminiInteractionsProvider as GeminiAdapter };

function missingKeyResponse(providerLabel: string, keyName: string): LlmGenerateResponse {
  return {
    status: 'not_sent',
    rawResponseText: '',
    inputTokens: null,
    outputTokens: null,
    thinkingTokens: null,
    durationMs: 0,
    errorCode: 'MISSING_API_KEY',
    errorMessage: `${providerLabel} API key (${keyName}) is not configured in the vault.`,
    retryable: false,
  };
}

export class OpenAiAdapter implements LlmProviderPort {
  private readonly delegate: LocalOpenAiAdapter;

  constructor(
    private readonly vaultSession: VaultSessionPort,
    fetchFn?: typeof fetch
  ) {
    this.delegate = new LocalOpenAiAdapter({
      provider: 'OPENAI',
      defaultBaseUrl: 'https://api.openai.com',
      isLocal: false,
      fetchFn,
      resolveApiKey: (req) =>
        req.apiKey ?? this.vaultSession.getUnlockedSecrets()?.OPENAI_API_KEY,
    });
  }

  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    const key = request.apiKey ?? this.vaultSession.getUnlockedSecrets()?.OPENAI_API_KEY;
    if (!key?.trim()) {
      return missingKeyResponse('OpenAI', 'OPENAI_API_KEY');
    }
    return this.delegate.generate({ ...request, apiKey: key.trim() });
  }
}

export class OpenRouterCustomAdapter implements LlmProviderPort {
  private readonly delegate: LocalOpenAiAdapter;

  constructor(
    private readonly vaultSession: VaultSessionPort,
    fetchFn?: typeof fetch
  ) {
    this.delegate = new LocalOpenAiAdapter({
      provider: 'OPENROUTER',
      defaultBaseUrl: 'https://openrouter.ai/api/v1',
      isLocal: false,
      fetchFn,
      extraHeaders: { 'X-Title': 'SLR-Magic v2.0' },
      resolveApiKey: (req) =>
        req.apiKey ?? this.vaultSession.getUnlockedSecrets()?.OPENROUTER_API_KEY,
    });
  }

  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    const key =
      request.apiKey ?? this.vaultSession.getUnlockedSecrets()?.OPENROUTER_API_KEY;
    const usesCustomHost = Boolean(
      request.baseUrl && !request.baseUrl.includes('openrouter.ai')
    );
    if (!key?.trim() && !usesCustomHost) {
      return missingKeyResponse('OpenRouter', 'OPENROUTER_API_KEY');
    }
    return this.delegate.generate({
      ...request,
      apiKey: key?.trim() || undefined,
    });
  }
}

export class AnthropicAdapter implements LlmProviderPort {
  private readonly fetchFn: typeof fetch;
  private readonly defaultBaseUrl = 'https://api.anthropic.com';

  constructor(
    private readonly vaultSession: VaultSessionPort,
    fetchFn?: typeof fetch
  ) {
    this.fetchFn = fetchFn ?? fetch;
  }

  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    const startMs = Date.now();
    const apiKey =
      request.apiKey ?? this.vaultSession.getUnlockedSecrets()?.ANTHROPIC_API_KEY;
    if (!apiKey?.trim()) {
      return missingKeyResponse('Anthropic', 'ANTHROPIC_API_KEY');
    }

    const baseUrl = normalizeBaseUrl(request.baseUrl, this.defaultBaseUrl);
    const docText = request.pdfDocument?.extractedText?.trim();
    const fullUserPrompt =
      docText && !request.userPrompt.includes(docText.slice(0, 120))
        ? `${request.userPrompt}\n\n[Full Text Document]\n${docText}`
        : request.userPrompt;
    const userContent: Array<Record<string, unknown>> = [
      { type: 'text', text: fullUserPrompt },
    ];
    for (const img of request.visionImages ?? []) {
      userContent.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: img.mimeType,
          data: img.base64Data,
        },
      });
    }

    const hasSchema =
      Boolean(request.responseSchema) &&
      Object.keys(request.responseSchema).length > 0;
    const anthropicBody: Record<string, unknown> = {
      model: request.modelId,
      system: request.systemPrompt,
      messages: [{ role: 'user', content: userContent }],
      max_tokens: request.maxOutputTokens ?? 4096,
      temperature: request.temperature ?? 0,
      ...(hasSchema
        ? {
            tools: [
              {
                name: 'slr_output',
                description: 'Return structured JSON matching the schema.',
                input_schema: request.responseSchema,
              },
            ],
            tool_choice: { type: 'tool', name: 'slr_output' },
          }
        : {}),
    };

    try {
      const { response, clearTimer } = await fetchWithTimeout(
        this.fetchFn,
        `${baseUrl}/v1/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey.trim(),
            'anthropic-version': '2023-06-01',
            ...(request.extraHeaders ?? {}),
          },
          body: JSON.stringify(anthropicBody),
        },
        request.timeoutMs ?? 120_000
      );

      try {
        if (!response.ok) {
          const errText = await response.text().catch(() => '');
          return mapHttpFailureToLlmResponse(
            response.status,
            Date.now() - startMs,
            'AnthropicAdapter',
            errText.slice(0, 300)
          );
        }

        const data = (await response.json()) as {
          stop_reason?: string | null;
          content?: Array<{ type?: string; text?: string; thinking?: string; input?: unknown }>;
          usage?: { input_tokens?: number; output_tokens?: number };
        };

        const textParts: string[] = [];
        const toolUseParts: string[] = [];
        const thinkingParts: string[] = [];
        for (const block of data.content ?? []) {
          if (block.type === 'thinking' && typeof block.thinking === 'string') {
            thinkingParts.push(block.thinking);
          } else if (block.type === 'tool_use' && block.input !== undefined) {
            toolUseParts.push(JSON.stringify(block.input));
          } else if (block.type === 'text' && typeof block.text === 'string') {
            textParts.push(block.text);
          }
        }

        return finalizeAdapterResponse({
          provider: 'ANTHROPIC',
          rawContent: toolUseParts.length > 0 ? toolUseParts.join('\n') : textParts.join('\n'),
          nativeThinking: thinkingParts.join('\n\n'),
          inputTokens:
            typeof data.usage?.input_tokens === 'number' ? data.usage.input_tokens : null,
          outputTokens:
            typeof data.usage?.output_tokens === 'number'
              ? data.usage.output_tokens
              : null,
          durationMs: Date.now() - startMs,
          finishReason: data.stop_reason ?? 'end_turn',
          usageJson: data.usage ? JSON.stringify(data.usage) : null,
        });
      } finally {
        clearTimer();
      }
    } catch (err) {
      return mapHttpFailureToLlmResponse(err, Date.now() - startMs, 'AnthropicAdapter');
    }
  }
}
