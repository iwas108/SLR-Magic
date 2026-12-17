import type { ServiceTier } from './types';

export interface RetryEvaluationParams {
  readonly attemptNumber: number; // 1-based current attempt
  readonly maxAttempts?: number; // default 3 (or 4 for overload)
  readonly errorCodeOrStatus: string | number | undefined | null;
  readonly errorMessage?: string | null;
  readonly serviceTier?: ServiceTier;
  readonly randomValue?: number; // 0..1 for jitter determinism in tests
  readonly isOverload?: boolean;
}

export const LLM_PER_CALL_DEADLINE_MS = {
  standard: 5 * 60 * 1000, // 5 minutes
  flex: 30 * 60 * 1000,    // 30 minutes
  streaming: 30 * 60 * 1000, // 30 minutes for streaming calls
} as const;

export const STAGE_4_STREAM_TIMEOUT_MS = LLM_PER_CALL_DEADLINE_MS.streaming;

export function resolveLlmCallTimeoutMs(params: {
  readonly serviceTier?: ServiceTier | null;
  readonly stream?: boolean;
}): number {
  if (params.stream) {
    return LLM_PER_CALL_DEADLINE_MS.streaming;
  }
  return params.serviceTier === 'flex'
    ? LLM_PER_CALL_DEADLINE_MS.flex
    : LLM_PER_CALL_DEADLINE_MS.standard;
}

export const STALE_RECOVERY_BUFFER_MS = 60 * 1000; // 1 minute

export const STALE_TIMEOUT_STANDARD_MS =
  LLM_PER_CALL_DEADLINE_MS.standard + STALE_RECOVERY_BUFFER_MS; // 6 minutes (5 min + 1 min)
export const STALE_TIMEOUT_FLEX_MS =
  LLM_PER_CALL_DEADLINE_MS.flex + STALE_RECOVERY_BUFFER_MS; // 31 minutes (30 min + 1 min)
export const BATCH_POLL_INTERVAL_MS = 30 * 1000; // 30 seconds

export interface RetryDecision {
  readonly shouldRetry: boolean;
  readonly delayMs: number;
  readonly terminalReason: string | null;
  readonly isOverload?: boolean;
}

export function isOverloadErrorCode(
  codeOrStatus: string | number | undefined | null,
  errorMessage?: string | null
): boolean {
  const codeStr = codeOrStatus !== undefined && codeOrStatus !== null ? String(codeOrStatus).trim().toUpperCase() : '';
  const msgStr = errorMessage ? errorMessage.trim().toUpperCase() : '';
  const combined = `${codeStr} ${msgStr}`.trim();
  if (!combined) return false;

  if (
    /HIGH[\s_]DEMAND|OVERLOAD|WAITING_FOR_CAPACITY|PROVIDER CAPACITY|SERVICE_UNAVAILABLE|RESOURCE_EXHAUSTED/.test(combined)
  ) {
    return true;
  }
  if (
    codeStr === '429' &&
    /DEMAND|RATE|QUOTA|EXHAUST|RESOURCE|LIMIT/.test(msgStr)
  ) {
    return true;
  }
  return false;
}

export function isRetryableErrorCode(codeOrStatus: string | number | undefined | null): boolean {
  if (codeOrStatus === undefined || codeOrStatus === null) return false;
  const norm = String(codeOrStatus).trim().toUpperCase();
  return (
    norm === '429' ||
    norm === 'HTTP_429' ||
    norm === '500' ||
    norm === 'HTTP_500' ||
    norm === '502' ||
    norm === 'HTTP_502' ||
    norm === '503' ||
    norm === 'HTTP_503' ||
    norm === '504' ||
    norm === 'HTTP_504' ||
    norm === 'HTTP_5XX' ||
    norm === 'IDLE_TIMEOUT' ||
    norm === 'NETWORK_ERROR' ||
    norm === 'GATEWAY_TIMEOUT' ||
    norm === 'TIMEOUT' ||
    norm === 'UNAVAILABLE' ||
    norm === 'SERVICE_UNAVAILABLE' ||
    norm === 'RESOURCE_EXHAUSTED' ||
    norm === 'DEADLINE_EXCEEDED' ||
    norm === 'INCOMPLETE_RESPONSE' ||
    norm === 'CONTINUATION_TOKEN_MISSING' ||
    norm === 'UNEXPECTED_INTERACTION_STATUS' ||
    norm === 'WAITING_FOR_CAPACITY' ||
    isOverloadErrorCode(codeOrStatus)
  );
}

export function evaluateRetryDecision(params: RetryEvaluationParams): RetryDecision {
  const isOverload = Boolean(params.isOverload) || isOverloadErrorCode(params.errorCodeOrStatus, params.errorMessage);
  const maxAttempts = params.maxAttempts ?? (isOverload ? 4 : 3);
  const isRetryable = isRetryableErrorCode(params.errorCodeOrStatus) || isOverload;

  if (!isRetryable) {
    return {
      shouldRetry: false,
      delayMs: 0,
      terminalReason: `Non-retryable error: ${params.errorCodeOrStatus}`,
      isOverload: false,
    };
  }

  if (params.attemptNumber >= maxAttempts) {
    const isFlex = params.serviceTier === 'flex';
    const norm = String(params.errorCodeOrStatus).trim().toUpperCase();
    const isCapacity =
      isOverload ||
      norm === '503' ||
      norm === '504' ||
      norm === 'GATEWAY_TIMEOUT' ||
      norm === '429' ||
      norm === 'UNAVAILABLE';
    return {
      shouldRetry: false,
      delayMs: 0,
      terminalReason: isFlex && isCapacity
        ? 'Flex capacity unavailable'
        : isOverload
        ? `Provider capacity unavailable after retrying on error ${params.errorCodeOrStatus}`
        : `Max retry attempts reached (${maxAttempts}) on error ${params.errorCodeOrStatus}`,
      isOverload,
    };
  }

  if (isOverload) {
    const overloadDelays = [60_000, 120_000, 300_000];
    const baseDelayMs = overloadDelays[params.attemptNumber - 1] ?? 300_000;
    const randomFactor = params.randomValue ?? 0; // invariant-ok: deterministic jitter offset defaults to 0
    const jitter = Math.round(randomFactor * (baseDelayMs * 0.1));
    const totalDelayMs = baseDelayMs + jitter;

    return {
      shouldRetry: true,
      delayMs: totalDelayMs,
      terminalReason: null,
      isOverload: true,
    };
  }

  const baseDelayMs = params.serviceTier === 'flex' ? 30_000 : 2_000;
  const backoffFactor = Math.pow(2, Math.max(0, params.attemptNumber - 1));
  const rawDelay = baseDelayMs * backoffFactor;
  const randomFactor = params.randomValue ?? 0; // invariant-ok: deterministic jitter offset defaults to 0
  const jitter = Math.round(randomFactor * (baseDelayMs * 0.1));
  const totalDelayMs = rawDelay + jitter;

  return {
    shouldRetry: true,
    delayMs: totalDelayMs,
    terminalReason: null,
    isOverload: false,
  };
}
