import { describe, expect, it } from 'vitest';
import { InMemoryVaultSession } from '@/infra/vault/vault-session';
import {
  AnthropicAdapter,
  CompositeLlmProvider,
  LocalOpenAiAdapter,
  OllamaAdapter,
  OpenAiAdapter,
  OpenRouterCustomAdapter,
} from '@/infra/llm/llm-provider';
import type { LlmGenerateRequest } from '@/application/ports';

function makeBaseRequest(
  overrides?: Partial<LlmGenerateRequest>
): LlmGenerateRequest {
  return {
    provider: 'OLLAMA',
    modelId: 'qwen2.5:32b',
    thinkingLevel: 'LOW',
    systemPrompt: 'Screen paper strictly.',
    userPrompt: '[Page 1] Sample paper text.',
    responseSchema: { type: 'object', properties: { decision: { type: 'string' } } },
    recordId: 'rec-1',
    attemptNumber: 1,
    temperature: 0,
    ...overrides,
  };
}

function makeNdjsonStream(chunks: readonly string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c));
      controller.close();
    },
  });
}

describe('WP-010 Local-First and Cloud LLM Adapters', () => {
  it('OllamaAdapter streams NDJSON, strips <think>, enforces $0 cost, handles idle timeout, non-stream, and /api/tags', async () => {
    const capturedThinkFlags: Array<unknown> = [];
    const adapter = new OllamaAdapter({
      defaultBaseUrl: 'http://127.0.0.1:11434/',
      fetchFn: async (url, init) => {
        if (String(url).endsWith('/api/tags')) {
          return new Response(
            JSON.stringify({ models: [{ name: 'qwen2.5:32b', size: 19_000_000_000 }] }),
            { status: 200 }
          );
        }
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        capturedThinkFlags.push(body.think);
        if (body.stream === false) {
          return new Response(
            JSON.stringify({
              message: { content: '{"decision":"EXCLUDE"}', thinking: 'fast check' },
              prompt_eval_count: 100,
              eval_count: 20,
              done_reason: 'stop',
            }),
            { status: 200 }
          );
        }
        const stream = makeNdjsonStream([
          `${JSON.stringify({ message: { content: '<think>step 1</think>', thinking: 'native' } })}\n`,
          `${JSON.stringify({ message: { content: '{"decision":"INCLUDE"}' }, done: true, done_reason: 'stop', prompt_eval_count: 400, eval_count: 50 })}\n`,
        ]);
        return new Response(stream, { status: 200 });
      },
    });

    const models = await adapter.listApiModels();
    expect(models).toHaveLength(1);
    expect(models[0]?.modelId).toBe('qwen2.5:32b');

    const streamRes = await adapter.generate(makeBaseRequest({ numCtx: 8192, keepAlive: '5m' }));
    expect(streamRes.status).toBe('completed');
    expect(streamRes.rawResponseText).toBe('{"decision":"INCLUDE"}');
    expect(streamRes.reasoningTrace).toContain('native');
    expect(streamRes.reasoningTrace).toContain('step 1');
    expect(streamRes.costUsd).toBe(0);
    expect(streamRes.inputTokens).toBe(400);
    expect(streamRes.outputTokens).toBe(50);

    const nonStreamRes = await adapter.generate(makeBaseRequest({ stream: false, thinkingLevel: 'HIGH' }));
    expect(nonStreamRes.status).toBe('completed');
    expect(nonStreamRes.rawResponseText).toBe('{"decision":"EXCLUDE"}');
    expect(capturedThinkFlags).toEqual([false, undefined]);

    // Idle timeout test
    const stalledAdapter = new OllamaAdapter({
      defaultIdleTimeoutMs: 40,
      fetchFn: async (_url, init) => {
        const stalledStream = new ReadableStream<Uint8Array>({
          start(controller) {
            init?.signal?.addEventListener('abort', () => {
              controller.error(new Error('Aborted'));
            });
          },
        });
        return new Response(stalledStream, { status: 200 });
      },
    });
    const idleRes = await stalledAdapter.generate(makeBaseRequest({ idleTimeoutMs: 40 }));
    expect(idleRes.status).toBe('error');
    expect(idleRes.errorCode).toBe('IDLE_TIMEOUT');
    expect(idleRes.retryable).toBe(true);
  });

  it('LocalOpenAiAdapter handles json_schema, reasoning_content, multimodal visionImages, /v1/models, and HTTP 429/400', async () => {
    let capturedPayload: Record<string, unknown> | null = null;
    const adapter = new LocalOpenAiAdapter({
      defaultBaseUrl: 'http://127.0.0.1:1234/v1',
      fetchFn: async (url, init) => {
        if (String(url).endsWith('/v1/models')) {
          return new Response(
            JSON.stringify({ data: [{ id: 'lmstudio/gemma-3-27b', owned_by: 'lmstudio' }] }),
            { status: 200 }
          );
        }
        capturedPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (capturedPayload.model === 'rate-limit') {
          return new Response('Too many requests', { status: 429 });
        }
        if (capturedPayload.model === 'bad-req') {
          return new Response('Invalid schema', { status: 400 });
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: '{"decision":"INCLUDE"}',
                  reasoning_content: 'llama.cpp reasoning trace',
                },
              },
            ],
            usage: {
              prompt_tokens: 300,
              completion_tokens: 45,
              completion_tokens_details: { reasoning_tokens: 15 },
            },
          }),
          { status: 200 }
        );
      },
    });

    const models = await adapter.listApiModels();
    expect(models[0]?.modelId).toBe('lmstudio/gemma-3-27b');

    const okRes = await adapter.generate(
      makeBaseRequest({
        provider: 'LOCAL_OPENAI',
        modelId: 'lmstudio/gemma-3-27b',
        jsonMode: 'json_schema',
        visionImages: [{ pageNumber: 1, mimeType: 'image/jpeg', base64Data: 'QUJD' }],
      })
    );
    expect(okRes.status).toBe('completed');
    expect(okRes.costUsd).toBe(0);
    expect(okRes.reasoningTrace).toBe('llama.cpp reasoning trace');
    expect(okRes.thinkingTokens).toBe(15);
    expect((capturedPayload as { response_format?: { type?: string } } | null)?.response_format?.type).toBe('json_schema');

    const res429 = await adapter.generate(makeBaseRequest({ provider: 'LOCAL_OPENAI', modelId: 'rate-limit' }));
    expect(res429.errorCode).toBe('HTTP_429');
    expect(res429.retryable).toBe(true);
    expect(res429.isOverload).toBe(true);

    const res400 = await adapter.generate(makeBaseRequest({ provider: 'LOCAL_OPENAI', modelId: 'bad-req' }));
    expect(res400.errorCode).toBe('HTTP_4XX');
    expect(res400.retryable).toBe(false);
  });

  it('Cloud adapters (OpenAI, Anthropic, OpenRouter) check vault keys, separate thinking blocks, and route via CompositeLlmProvider', async () => {
    const vault = new InMemoryVaultSession();
    const openAi = new OpenAiAdapter(vault);
    const missingKey = await openAi.generate(makeBaseRequest({ provider: 'OPENAI', modelId: 'gpt-4o' }));
    expect(missingKey.status).toBe('not_sent');
    expect(missingKey.errorCode).toBe('MISSING_API_KEY');

    const openRouter = new OpenRouterCustomAdapter(vault);
    const missingOr = await openRouter.generate(makeBaseRequest({ provider: 'OPENROUTER', modelId: 'qwen/qwen-2.5-72b' }));
    expect(missingOr.status).toBe('not_sent');
    expect(missingOr.errorCode).toBe('MISSING_API_KEY');

    vault.setUnlocked('secret-pass', {
      OPENAI_API_KEY: 'sk-openai-test',
      ANTHROPIC_API_KEY: 'sk-ant-test',
      OPENROUTER_API_KEY: 'sk-or-test',
    });

    const mockFetch: typeof fetch = async (url) => {
      if (String(url).includes('/v1/messages')) {
        return new Response(
          JSON.stringify({
            stop_reason: 'max_tokens',
            content: [
              { type: 'thinking', thinking: 'Claude deep check' },
              { type: 'text', text: '{"decision":"INCLUDE"}' },
            ],
            usage: { input_tokens: 500, output_tokens: 80 },
          }),
          { status: 200 }
        );
      }
      if (String(url).includes('/api/chat')) {
        return new Response(
          JSON.stringify({ message: { content: '{"decision":"INCLUDE"}' }, eval_count: 10 }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: '{"decision":"EXCLUDE"}' } }],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        }),
        { status: 200 }
      );
    };

    const anthropic = new AnthropicAdapter(vault, mockFetch);
    const antRes = await anthropic.generate(
      makeBaseRequest({
        provider: 'ANTHROPIC',
        modelId: 'claude-sonnet-4',
        visionImages: [{ pageNumber: 1, mimeType: 'image/png', base64Data: 'AAAA' }],
      })
    );
    expect(antRes.status).toBe('incomplete');
    expect(antRes.reasoningTrace).toBe('Claude deep check');

    const composite = new CompositeLlmProvider(vault, undefined, { fetchFn: mockFetch });
    const rOllama = await composite.generate(makeBaseRequest({ provider: 'OLLAMA', stream: false }));
    expect(rOllama.status).toBe('completed');
    const rLocal = await composite.generate(makeBaseRequest({ provider: 'LOCAL_OPENAI' }));
    expect(rLocal.status).toBe('completed');
    const rOpenAi = await composite.generate(makeBaseRequest({ provider: 'OPENAI', modelId: 'gpt-4o' }));
    expect(rOpenAi.status).toBe('completed');
    const rOpenRouter = await composite.generate(makeBaseRequest({ provider: 'OPENROUTER', modelId: 'qwen/qwen-2.5' }));
    expect(rOpenRouter.status).toBe('completed');
    const rAnt = await composite.generate(makeBaseRequest({ provider: 'ANTHROPIC', modelId: 'claude-sonnet-4' }));
    expect(rAnt.status).toBe('incomplete');
  });
});
