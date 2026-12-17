import { describe, expect, it } from 'vitest';
import {
  evaluateRetryDecision,
  isOverloadErrorCode,
  isRetryableErrorCode,
} from '../screening/retry-policy';

describe('m5-35 overload backoff retry policy', () => {
  it('detects overload error codes and error messages correctly', () => {
    expect(isOverloadErrorCode('503', 'high demand')).toBe(true);
    expect(isOverloadErrorCode('503', 'gemini-4-argon is currently experiencing high demand. Please try again later.')).toBe(true);
    expect(isOverloadErrorCode('503 "high demand"')).toBe(true);
    expect(isOverloadErrorCode('503', 'overloaded')).toBe(true);
    expect(isOverloadErrorCode('service_unavailable')).toBe(true);
    expect(isOverloadErrorCode('SERVICE_UNAVAILABLE')).toBe(true);
    expect(isOverloadErrorCode('service_unavailable', 'gemini-4-argon is currently experiencing high demand...')).toBe(true);
    expect(isOverloadErrorCode('resource_exhausted')).toBe(true);
    expect(isOverloadErrorCode('RESOURCE_EXHAUSTED')).toBe(true);
    expect(isOverloadErrorCode('429', 'resource exhausted (rate limit)')).toBe(true);
    expect(isOverloadErrorCode('429', 'quota exceeded')).toBe(true);
    expect(isOverloadErrorCode('429', 'high demand')).toBe(true);
    expect(isOverloadErrorCode(null, 'Gemini 503 high demand')).toBe(true);
    expect(isOverloadErrorCode(null, 'HIGH_DEMAND')).toBe(true);
    expect(isOverloadErrorCode(null, 'PROVIDER CAPACITY')).toBe(true);
    expect(isOverloadErrorCode(undefined, 'Model overloaded')).toBe(true);
    expect(isOverloadErrorCode('WAITING_FOR_CAPACITY')).toBe(true);
    expect(isOverloadErrorCode('429', '')).toBe(false);
    expect(isOverloadErrorCode('500')).toBe(false);
    expect(isOverloadErrorCode('TIMEOUT')).toBe(false);
    expect(isOverloadErrorCode(null, null)).toBe(false);
  });

  it('recognizes overload as retryable error code', () => {
    expect(isRetryableErrorCode('WAITING_FOR_CAPACITY')).toBe(true);
    expect(isRetryableErrorCode('SERVICE_UNAVAILABLE')).toBe(true);
    expect(isRetryableErrorCode('service_unavailable')).toBe(true);
    expect(isRetryableErrorCode('RESOURCE_EXHAUSTED')).toBe(true);
    expect(isRetryableErrorCode('resource_exhausted')).toBe(true);
    expect(isRetryableErrorCode('503')).toBe(true);
    expect(isRetryableErrorCode('503 high demand')).toBe(true);
  });

  it('applies 60s, 120s, 300s overload backoff for exact observed live shapes (503 + high demand, service_unavailable + message, and code-only)', () => {
    // 1. Observed shape: 503 + "gemini-4-argon is currently experiencing high demand..."
    const obs503 = evaluateRetryDecision({
      attemptNumber: 1,
      errorCodeOrStatus: '503',
      errorMessage: 'gemini-4-argon is currently experiencing high demand. Spikes in demand are usually temporary.',
      randomValue: 0,
    });
    expect(obs503.shouldRetry).toBe(true);
    expect(obs503.delayMs).toBe(60_000);
    expect(obs503.isOverload).toBe(true);

    // 2. Observed shape: "service_unavailable" + "gemini-4-argon is currently experiencing high demand..."
    const obsSvc1 = evaluateRetryDecision({
      attemptNumber: 1,
      errorCodeOrStatus: 'service_unavailable',
      errorMessage: 'gemini-4-argon is currently experiencing high demand. Spikes in demand are usually temporary.',
      randomValue: 0,
    });
    expect(obsSvc1.shouldRetry).toBe(true);
    expect(obsSvc1.delayMs).toBe(60_000);
    expect(obsSvc1.isOverload).toBe(true);

    const obsSvc2 = evaluateRetryDecision({
      attemptNumber: 2,
      errorCodeOrStatus: 'service_unavailable',
      errorMessage: 'gemini-4-argon is currently experiencing high demand. Spikes in demand are usually temporary.',
      randomValue: 0,
    });
    expect(obsSvc2.shouldRetry).toBe(true);
    expect(obsSvc2.delayMs).toBe(120_000);
    expect(obsSvc2.isOverload).toBe(true);

    const obsSvc3 = evaluateRetryDecision({
      attemptNumber: 3,
      errorCodeOrStatus: 'service_unavailable',
      errorMessage: 'gemini-4-argon is currently experiencing high demand. Spikes in demand are usually temporary.',
      randomValue: 0,
    });
    expect(obsSvc3.shouldRetry).toBe(true);
    expect(obsSvc3.delayMs).toBe(300_000);
    expect(obsSvc3.isOverload).toBe(true);

    const obsSvc4 = evaluateRetryDecision({
      attemptNumber: 4,
      errorCodeOrStatus: 'service_unavailable',
      errorMessage: 'gemini-4-argon is currently experiencing high demand. Spikes in demand are usually temporary.',
    });
    expect(obsSvc4.shouldRetry).toBe(false);
    expect(obsSvc4.terminalReason).toContain('Provider capacity unavailable after retrying on error service_unavailable');

    // 3. Code-only (no message passed): SERVICE_UNAVAILABLE and RESOURCE_EXHAUSTED still get 60/120/300s backoff
    for (const code of ['service_unavailable', 'SERVICE_UNAVAILABLE', 'resource_exhausted', 'RESOURCE_EXHAUSTED']) {
      const a1 = evaluateRetryDecision({ attemptNumber: 1, errorCodeOrStatus: code, randomValue: 0 });
      const a2 = evaluateRetryDecision({ attemptNumber: 2, errorCodeOrStatus: code, randomValue: 0 });
      const a3 = evaluateRetryDecision({ attemptNumber: 3, errorCodeOrStatus: code, randomValue: 0 });
      expect([a1.delayMs, a2.delayMs, a3.delayMs]).toEqual([60_000, 120_000, 300_000]);
      expect(a1.isOverload && a2.isOverload && a3.isOverload).toBe(true);
    }
  });

  it('applies 60s, 120s, 300s overload backoff sequence with jitter', () => {
    // Attempt 1: 60s without jitter
    const r1 = evaluateRetryDecision({
      attemptNumber: 1,
      errorCodeOrStatus: '503',
      errorMessage: 'high demand',
      randomValue: 0,
    });
    expect(r1.shouldRetry).toBe(true);
    expect(r1.delayMs).toBe(60_000);
    expect(r1.isOverload).toBe(true);

    // Attempt 1 with 10% jitter (randomValue = 1) -> 60_000 + 6_000 = 66_000
    const r1Jitter = evaluateRetryDecision({
      attemptNumber: 1,
      errorCodeOrStatus: '503',
      errorMessage: 'high demand',
      randomValue: 1,
    });
    expect(r1Jitter.delayMs).toBe(66_000);

    // Attempt 2: 120s without jitter
    const r2 = evaluateRetryDecision({
      attemptNumber: 2,
      errorCodeOrStatus: '503',
      errorMessage: 'high demand',
      randomValue: 0,
    });
    expect(r2.shouldRetry).toBe(true);
    expect(r2.delayMs).toBe(120_000);
    expect(r2.isOverload).toBe(true);

    // Attempt 3: 300s without jitter
    const r3 = evaluateRetryDecision({
      attemptNumber: 3,
      errorCodeOrStatus: '503',
      errorMessage: 'high demand',
      randomValue: 0,
    });
    expect(r3.shouldRetry).toBe(true);
    expect(r3.delayMs).toBe(300_000);
    expect(r3.isOverload).toBe(true);

    // Attempt 4: terminal failure after 3 retries
    const r4 = evaluateRetryDecision({
      attemptNumber: 4,
      errorCodeOrStatus: '503',
      errorMessage: 'high demand',
    });
    expect(r4.shouldRetry).toBe(false);
    expect(r4.delayMs).toBe(0);
    expect(r4.terminalReason).toContain('Provider capacity unavailable after retrying on error 503');
  });

  it('respects isOverload flag directly when set by caller', () => {
    const r1 = evaluateRetryDecision({
      attemptNumber: 1,
      errorCodeOrStatus: 'LLM_HTTP_ERROR',
      isOverload: true,
      randomValue: 0,
    });
    expect(r1.shouldRetry).toBe(true);
    expect(r1.delayMs).toBe(60_000);
    expect(r1.isOverload).toBe(true);
  });

  it('falls back to 300s default for attempt > 3 when maxAttempts permits and defaults randomValue to 0', () => {
    const r = evaluateRetryDecision({
      attemptNumber: 4,
      maxAttempts: 5,
      errorCodeOrStatus: '503',
      errorMessage: 'high demand',
    });
    expect(r.shouldRetry).toBe(true);
    expect(r.delayMs).toBe(300_000);
    expect(r.isOverload).toBe(true);

    const rStd = evaluateRetryDecision({
      attemptNumber: 1,
      errorCodeOrStatus: '500',
    });
    expect(rStd.shouldRetry).toBe(true);
    expect(rStd.delayMs).toBe(2_000);
  });
});
