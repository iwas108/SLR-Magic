import type { LlmGenerateResponse } from '@/application/ports';
import { computeLocalFirstTelemetry } from '@/domain/screening/context-sharding';
import { stripThinkingBlocks } from '@/domain/screening/reasoning-hygiene';
import type { LlmProviderName } from '@/domain/screening/types';

export class IdleTimeoutError extends Error {
  constructor(idleTimeoutMs: number) {
    super(`Stream stalled for more than ${idleTimeoutMs} ms without data.`);
    this.name = 'IdleTimeoutError';
  }
}

export function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  const candidate = (raw && raw.trim() ? raw.trim() : fallback).replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(candidate)) {
    throw new Error(`Invalid LLM base URL "${candidate}": must begin with http:// or https://`);
  }
  return candidate;
}

export async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<{ readonly response: Response; readonly controller: AbortController; readonly clearTimer: () => void }> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${timeoutMs} ms`));
  }, timeoutMs);
  try {
    const response = await fetchFn(url, {
      ...init,
      signal: controller.signal,
    });
    return {
      response,
      controller,
      clearTimer: () => clearTimeout(timer),
    };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

/**
 * Reads an NDJSON stream with a per-chunk idle timeout, aborting the underlying HTTP
 * request if no bytes arrive within `idleTimeoutMs`.
 */
export async function readNdjsonWithIdleTimeout(
  body: ReadableStream<Uint8Array>,
  idleTimeoutMs: number,
  onObject: (obj: Record<string, unknown>) => void,
  abortController: AbortController
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const readNextWithTimeout = async (): Promise<ReadableStreamReadResult<Uint8Array>> => {
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let didIdleTimeout = false;
    try {
      return await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          idleTimer = setTimeout(() => {
            didIdleTimeout = true;
            const err = new IdleTimeoutError(idleTimeoutMs);
            abortController.abort(err);
            reject(err);
          }, idleTimeoutMs);
        }),
      ]);
    } catch (err) {
      if (didIdleTimeout) {
        throw new IdleTimeoutError(idleTimeoutMs);
      }
      throw err;
    } finally {
      if (idleTimer !== undefined) clearTimeout(idleTimer);
    }
  };

  try {
    while (true) {
      const { value, done } = await readNextWithTimeout();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          onObject(parsed as Record<string, unknown>);
        }
      }
    }
    const trailing = (buffer + decoder.decode()).trim();
    if (trailing) {
      const parsed: unknown = JSON.parse(trailing);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        onObject(parsed as Record<string, unknown>);
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore release errors
    }
  }
}

export function mapHttpFailureToLlmResponse(
  errOrStatus: unknown,
  durationMs: number,
  providerLabel: string,
  detailMessage?: string
): LlmGenerateResponse {
  if (typeof errOrStatus === 'number') {
    const isOverload = errOrStatus === 429 || errOrStatus === 503;
    const retryable = errOrStatus === 429 || errOrStatus >= 500;
    const errorCode =
      errOrStatus === 429
        ? 'HTTP_429'
        : errOrStatus >= 500
          ? 'HTTP_5XX'
          : 'HTTP_4XX';
    return {
      status: 'error',
      rawResponseText: '',
      inputTokens: null,
      outputTokens: null,
      thinkingTokens: null,
      durationMs,
      errorCode,
      errorMessage: detailMessage
        ? `${providerLabel} HTTP ${errOrStatus}: ${detailMessage}`
        : `${providerLabel} HTTP ${errOrStatus}`,
      retryable,
      isOverload,
    };
  }

  const errObj = errOrStatus instanceof Error ? errOrStatus : new Error(String(errOrStatus));
  const isIdle = errObj.name === 'IdleTimeoutError';
  const isAbort = errObj.name === 'AbortError' || /timed out/i.test(errObj.message);
  return {
    status: 'error',
    rawResponseText: '',
    inputTokens: null,
    outputTokens: null,
    thinkingTokens: null,
    durationMs,
    errorCode: isIdle ? 'IDLE_TIMEOUT' : isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
    errorMessage: `${providerLabel}: ${errObj.message}`,
    retryable: true,
  };
}

export function finalizeAdapterResponse(params: {
  readonly provider: LlmProviderName;
  readonly rawContent: string;
  readonly nativeThinking?: string;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly thinkingTokens?: number | null;
  readonly durationMs: number;
  readonly finishReason: string | null;
  readonly streamed?: boolean;
  readonly usageJson?: string | null;
  readonly inputUsdPerMtok?: number;
  readonly outputUsdPerMtok?: number;
}): LlmGenerateResponse {
  const stripped = stripThinkingBlocks(params.rawContent);
  const combinedTrace = [params.nativeThinking?.trim() ?? '', stripped.reasoningTrace]
    .filter((s) => s.length > 0)
    .join('\n\n');
  const thinkTokens = params.thinkingTokens ?? null;
  const telemetry = computeLocalFirstTelemetry({
    provider: params.provider,
    inputTokens: params.inputTokens,
    outputTokens: params.outputTokens,
    thinkingTokens: thinkTokens,
    durationMs: params.durationMs,
    strippedReasoningChars: stripped.strippedChars,
    inputUsdPerMtok: params.inputUsdPerMtok,
    outputUsdPerMtok: params.outputUsdPerMtok,
  });

  const isLengthCut = params.finishReason === 'length' || params.finishReason === 'max_tokens';
  return {
    status: isLengthCut ? 'incomplete' : 'completed',
    rawResponseText: stripped.cleanedText,
    inputTokens: params.inputTokens,
    outputTokens: params.outputTokens,
    thinkingTokens: thinkTokens,
    durationMs: telemetry.durationMs,
    streamed: params.streamed,
    inputMethod: 'text_only',
    usageJson: params.usageJson ?? null,
    finishReason: params.finishReason,
    reasoningTrace: combinedTrace || null,
    tokensPerSecond: telemetry.tokensPerSecond,
    costUsd: telemetry.costUsd,
    strippedReasoningChars: stripped.strippedChars,
  };
}
