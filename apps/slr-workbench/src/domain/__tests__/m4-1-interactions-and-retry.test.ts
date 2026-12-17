import { describe, expect, it } from 'vitest';
import {
  buildInteractionsRequest,
  type InteractionsPdfInput,
} from '../screening/interactions-request-builder';
import {
  evaluateRetryDecision,
  isRetryableErrorCode,
} from '../screening/retry-policy';

describe('M4.1 Domain - Interactions Request Builder', () => {
  it('builds an interactions request without PDF (Stage 1)', () => {
    const built = buildInteractionsRequest({
      modelId: 'gemini-3.8-flash',
      systemPrompt: 'You are an SLR screening assistant.',
      userPrompt: 'Screen this record.',
      responseSchema: { type: 'object', properties: { decision: { type: 'string' } } },
      thinkingLevel: 'LOW',
      temperature: 0,
      maxOutputTokens: 4096,
      serviceTier: 'standard',
      pdfDocument: null,
    });

    const payload = built.wirePayload;
    expect(payload.model).toBe('gemini-3.8-flash');
    expect(payload.system_instruction).toBeDefined();
    expect(payload.generation_config).toEqual({
      temperature: 0,
      max_output_tokens: 4096,
      thinking_level: 'low',
      thinking_summaries: 'none',
    });
    expect(payload.response_format).toEqual({
      type: 'text',
      mime_type: 'application/json',
      schema: { type: 'object', properties: { decision: { type: 'string' } } },
    });
    expect(payload.service_tier).toBe('standard');
    expect(payload.input).toHaveLength(1);

    // No media_resolution anywhere
    expect(JSON.stringify(payload)).not.toContain('media_resolution');
    expect(built.sanitizedRequestJson).not.toContain('media_resolution');
  });

  it('builds an interactions request with inline PDF (Stages 2-4 <= 20MB)', () => {
    const dummyBase64 = Buffer.from('%PDF-1.4 test dummy').toString('base64');
    const pdf: InteractionsPdfInput = {
      mode: 'inline',
      mimeType: 'application/pdf',
      base64Data: dummyBase64,
      filePath: 'files/test.pdf',
      sha256Hex: 'abcd1234',
      sizeBytes: 1024,
    };

    const built = buildInteractionsRequest({
      modelId: 'gemini-3.8-pro',
      systemPrompt: 'System',
      userPrompt: 'User text',
      responseSchema: {},
      thinkingLevel: 'HIGH',
      temperature: 0.5,
      maxOutputTokens: 16384,
      serviceTier: 'flex',
      pdfDocument: pdf,
    });

    const payload = built.wirePayload;
    expect(payload.input).toHaveLength(2);
    expect(payload.input[0]).toEqual({
      type: 'document',
      mime_type: 'application/pdf',
      data: dummyBase64,
    });
    expect(payload.input[1]).toEqual({
      type: 'text',
      text: 'User text',
    });

    // Sanitized request JSON redacts inline base64
    expect(built.sanitizedRequestJson).toContain('[PDF_BYTES_OMITTED_SHA256:abcd1234,SIZE:1024]');
    expect(built.sanitizedRequestJson).not.toContain(dummyBase64);
    expect(built.sanitizedRequestJson).not.toContain('media_resolution');
  });

  it('builds an interactions request with Files API URI (> 20MB)', () => {
    const pdf: InteractionsPdfInput = {
      mode: 'files',
      mimeType: 'application/pdf',
      fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/abc123xyz',
      filePath: 'files/large.pdf',
      sha256Hex: 'ef5678',
      sizeBytes: 25 * 1024 * 1024,
    };

    const built = buildInteractionsRequest({
      modelId: 'gemini-3.8-flash',
      systemPrompt: 'System',
      userPrompt: 'User',
      responseSchema: {},
      thinkingLevel: 'MINIMAL',
      temperature: 0,
      maxOutputTokens: 2048,
      serviceTier: 'standard',
      pdfDocument: pdf,
    });

    const payload = built.wirePayload;
    expect(payload.input[0]).toEqual({
      type: 'document',
      mime_type: 'application/pdf',
      uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc123xyz',
    });
    expect(built.sanitizedRequestJson).toContain('abc123xyz');
    expect(built.sanitizedRequestJson).not.toContain('media_resolution');
  });

  it('handles optional base64Data or fileUri fallbacks gracefully', () => {
    // Files mode without fileUri yet
    const pdfNoUri: InteractionsPdfInput = {
      mode: 'files',
      mimeType: 'application/pdf',
      filePath: 'files/test.pdf',
      sha256Hex: '1234',
      sizeBytes: 30 * 1024 * 1024,
    };
    const builtNoUri = buildInteractionsRequest({
      modelId: 'gemini-3.8-flash',
      systemPrompt: 'System',
      userPrompt: 'User',
      responseSchema: {},
      thinkingLevel: 'LOW',
      temperature: 0,
      maxOutputTokens: 4096,
      serviceTier: 'standard',
      pdfDocument: pdfNoUri,
    });
    const payloadNoUri = builtNoUri.wirePayload;
    expect(payloadNoUri.input[0]?.uri).toBe('');

    // Inline mode without base64Data yet
    const pdfNoBase64: InteractionsPdfInput = {
      mode: 'inline',
      mimeType: 'application/pdf',
      filePath: 'files/test.pdf',
      sha256Hex: '1234',
      sizeBytes: 1024,
    };
    const builtNoBase64 = buildInteractionsRequest({
      modelId: 'gemini-3.8-flash',
      systemPrompt: 'System',
      userPrompt: 'User',
      responseSchema: {},
      thinkingLevel: 'LOW',
      temperature: 0,
      maxOutputTokens: 4096,
      serviceTier: 'standard',
      pdfDocument: pdfNoBase64,
    });
    const payloadNoBase64 = builtNoBase64.wirePayload;
    expect(payloadNoBase64.input[0]?.data).toBe('');
  });
});

describe('M4.1 Domain - Retry Policy', () => {
  it('detects retryable error codes', () => {
    expect(isRetryableErrorCode('429')).toBe(true);
    expect(isRetryableErrorCode(429)).toBe(true);
    expect(isRetryableErrorCode('503')).toBe(true);
    expect(isRetryableErrorCode('500')).toBe(true);
    expect(isRetryableErrorCode('TIMEOUT')).toBe(true);
    expect(isRetryableErrorCode('UNAVAILABLE')).toBe(true);
    expect(isRetryableErrorCode('DEADLINE_EXCEEDED')).toBe(true);

    // Non-retryable
    expect(isRetryableErrorCode('400')).toBe(false);
    expect(isRetryableErrorCode('403')).toBe(false);
    expect(isRetryableErrorCode('404')).toBe(false);
    expect(isRetryableErrorCode(undefined)).toBe(false);
    expect(isRetryableErrorCode(null)).toBe(false);
  });

  it('evaluates retry decisions for standard tier', () => {
    // Attempt 1 retryable 429 -> retry with backoff
    const r1 = evaluateRetryDecision({
      attemptNumber: 1,
      errorCodeOrStatus: '429',
      serviceTier: 'standard',
      randomValue: 0,
    });
    expect(r1.shouldRetry).toBe(true);
    expect(r1.delayMs).toBe(2000);

    // Attempt 2 retryable 500 -> retry with longer backoff
    const r2 = evaluateRetryDecision({
      attemptNumber: 2,
      errorCodeOrStatus: '500',
      serviceTier: 'standard',
      randomValue: 0,
    });
    expect(r2.shouldRetry).toBe(true);
    expect(r2.delayMs).toBe(4000);

    // Attempt 3 -> terminal
    const r3 = evaluateRetryDecision({
      attemptNumber: 3,
      errorCodeOrStatus: '500',
      serviceTier: 'standard',
      randomValue: 0,
    });
    expect(r3.shouldRetry).toBe(false);
    expect(r3.terminalReason).toContain('Max retry attempts reached');

    // Non-retryable error -> terminal immediately
    const nonRetry = evaluateRetryDecision({
      attemptNumber: 1,
      errorCodeOrStatus: '400',
      serviceTier: 'standard',
    });
    expect(nonRetry.shouldRetry).toBe(false);
    expect(nonRetry.terminalReason).toContain('Non-retryable');
  });

  it('evaluates retry decisions for flex tier (30s, 60s base backoff, terminal flex message)', () => {
    // Attempt 1 Flex 503 -> 30,000 ms delay
    const r1 = evaluateRetryDecision({
      attemptNumber: 1,
      errorCodeOrStatus: '503',
      serviceTier: 'flex',
      randomValue: 0,
    });
    expect(r1.shouldRetry).toBe(true);
    expect(r1.delayMs).toBe(30_000);

    // Attempt 2 Flex 503 -> 60,000 ms delay
    const r2 = evaluateRetryDecision({
      attemptNumber: 2,
      errorCodeOrStatus: '503',
      serviceTier: 'flex',
      randomValue: 0,
    });
    expect(r2.shouldRetry).toBe(true);
    expect(r2.delayMs).toBe(60_000);

    // Attempt 3 Flex 503 -> terminal reason "Flex capacity unavailable"
    const r3 = evaluateRetryDecision({
      attemptNumber: 3,
      errorCodeOrStatus: '503',
      serviceTier: 'flex',
      randomValue: 0,
    });
    expect(r3.shouldRetry).toBe(false);
    expect(r3.terminalReason).toBe('Flex capacity unavailable');
  });

  it('evaluates retry decisions with default attempts and jitter', () => {
    const res = evaluateRetryDecision({
      attemptNumber: 1,
      errorCodeOrStatus: '503',
      randomValue: 0.5,
    });
    expect(res.shouldRetry).toBe(true);
    expect(res.delayMs).toBeGreaterThanOrEqual(2000);
  });
});
