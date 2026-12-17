import fs from 'node:fs';
import path from 'node:path';
import type {
  ApiModelSummary,
  LlmGenerateRequest,
  LlmGenerateResponse,
  LlmProviderPort,
} from '@/application/ports';
import { buildMockStage1Payload } from './mock-stage1-builder';
import {
  buildMockStage2Payload,
  buildMockStage3Payload,
  isStage2Schema,
  isStage3Schema,
} from './mock-stage23-builder';
import {
  buildMockStage4Payload,
  isStage4Schema,
} from './mock-stage4-builder';

const ALLOWED_E2E_DBS = new Set([
  path.resolve(process.cwd(), 'data/e2e-test.db'),
  path.resolve(process.cwd(), 'data/e2e-test-0.db'),
  path.resolve(process.cwd(), 'data/e2e-test-1.db'),
  path.resolve(process.cwd(), 'data/e2e-realistic.db'),
]);

export function isAllowedE2eDbPath(dbPath?: string | null): boolean {
  if (!dbPath) return false;
  return ALLOWED_E2E_DBS.has(path.resolve(process.cwd(), dbPath));
}

let mockSeedLogged = false;

function getDeterministicHash(seed: number, recordId: string, attempt: number): number {
  let h = seed ^ (attempt * 31);
  for (let i = 0; i < recordId.length; i += 1) h = (Math.imul(31, h) + recordId.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export class MockLlmProvider implements LlmProviderPort {
  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    const isRealisticRequested = process.env.MOCK_REALISTIC === '1';
    if (isRealisticRequested) {
      if ((process.env.SLR_E2E !== '1' && process.env.PLAYWRIGHT !== '1') || !isAllowedE2eDbPath(process.env.SLR_DB_PATH)) {
        throw new Error(
          'Realistic mock mode is only permitted when SLR_E2E=1 and SLR_DB_PATH points to an isolated e2e database (data/e2e-test.db or data/e2e-realistic.db).'
        );
      }
    }

    if (isRealisticRequested) {
      const seed = Number(process.env.MOCK_SEED || '123456789');
      if (!mockSeedLogged) {
        mockSeedLogged = true;
        console.log(`[MockLlmProvider] Realistic mode active: seed=${seed}`);
      }
      const hash = getDeterministicHash(seed, request.recordId, request.attemptNumber);
      const isFull = process.env.MOCK_REALISTIC_FULL === '1';
      const defaultMin = isFull ? '5000' : '100';
      const defaultMax = isFull ? '90000' : '1200';
      const minLatency = Number(process.env.MOCK_MIN_LATENCY_MS || defaultMin);
      const maxLatency = Number(process.env.MOCK_MAX_LATENCY_MS || defaultMax);
      const range = Math.max(100, maxLatency - minLatency);
      const latencyMs = minLatency + (hash % range);
      await new Promise((r) => setTimeout(r, latencyMs));

      const rand100 = hash % 100;
      if (request.attemptNumber === 1 && rand100 < 20) {
        return {
          status: 'error', errorCode: '503', errorMessage: 'The model is overloaded. Please try again later.',
          retryable: true, rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, durationMs: latencyMs, sdkVersion: '2.30.0',
        };
      }
      if (request.attemptNumber === 1 && rand100 >= 20 && rand100 < 25) {
        return {
          status: 'error', errorCode: '504', errorMessage: 'Gateway Timeout.',
          retryable: true, rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, durationMs: latencyMs, sdkVersion: '2.30.0',
        };
      }
    }
    if (
      request.stage &&
      (request.stage === 'STAGE_2' ||
        request.stage === 'STAGE_3' ||
        request.stage === 'STAGE_4') &&
      !request.pdfDocument
    ) {
      throw new Error(
        `Stage ${request.stage} requires a PDF document, but none was provided.`
      );
    }

    if (request.userPrompt.includes('[SIMULATE_LLM_503]')) {
      return { status: 'error', errorCode: '503', errorMessage: 'The service is temporarily unavailable.', retryable: true, rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, durationMs: 10, sdkVersion: '2.30.0' };
    }
    if (request.userPrompt.includes('[SIMULATE_LLM_504]')) {
      return { status: 'error', errorCode: '504', errorMessage: 'Gateway Timeout.', retryable: true, rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, durationMs: 10, sdkVersion: '2.30.0' };
    }
    if (request.userPrompt.includes('[SIMULATE_LLM_429]')) {
      return { status: 'error', errorCode: '429', errorMessage: 'Resource has been exhausted (e.g. check quota).', retryable: true, rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, durationMs: 10, sdkVersion: '2.30.0' };
    }
    if (request.userPrompt.includes('[SIMULATE_LLM_400]')) {
      return { status: 'error', errorCode: '400', errorMessage: 'Invalid request argument.', retryable: false, rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, durationMs: 10, sdkVersion: '2.30.0' };
    }
    if (request.userPrompt.includes('[SIMULATE_MAX_TOKENS]')) {
      return {
        status: 'incomplete', finishReason: 'MAX_TOKENS',
        rawResponseText: '{"partial": "output token limit reached"}',
        inputTokens: 500, outputTokens: 250, thinkingTokens: 100, cachedTokens: 0, durationMs: 15,
        interactionId: `mock-interaction-${request.recordId}-${request.attemptNumber}`,
        inputMethod: request.pdfDocument ? request.pdfDocument.mode : 'text_only',
        pdfSha256: request.pdfDocument?.sha256Hex ?? null, sdkVersion: '2.30.0',
      };
    }
    if (request.userPrompt.includes('[SIMULATE_INCOMPLETE]')) {
      return {
        status: 'incomplete', rawResponseText: '{"partial": "output stream truncated"}',
        inputTokens: 500, outputTokens: 250, thinkingTokens: 100, cachedTokens: 0, durationMs: 15,
        interactionId: `mock-interaction-${request.recordId}-${request.attemptNumber}`,
        inputMethod: request.pdfDocument ? request.pdfDocument.mode : 'text_only',
        pdfSha256: request.pdfDocument?.sha256Hex ?? null, sdkVersion: '2.30.0',
      };
    }
    if (
      request.userPrompt.includes('[SIMULATE_ALWAYS_MALFORMED]') ||
      (request.userPrompt.includes('[SIMULATE_MALFORMED_ATTEMPT_1]') && request.attemptNumber === 1)
    ) {
      return {
        status: 'completed', rawResponseText: '{"criteria": "invalid_schema_payload"}',
        inputTokens: 420, outputTokens: 45, thinkingTokens: 30, cachedTokens: 0, durationMs: 12,
        interactionId: `mock-interaction-${request.recordId}-${request.attemptNumber}`,
        inputMethod: request.pdfDocument ? request.pdfDocument.mode : 'text_only',
        pdfSha256: request.pdfDocument?.sha256Hex ?? null, sdkVersion: '2.30.0',
      };
    }

    const effectivePromptForPayload = request.pdfDocument?.extractedText
      ? `${request.userPrompt}\n\nFull text:\n${request.pdfDocument.extractedText}`
      : request.userPrompt;
    const payload = isStage4Schema(request.responseSchema)
      ? buildMockStage4Payload(effectivePromptForPayload, request.responseSchema)
      : isStage3Schema(request.responseSchema)
        ? buildMockStage3Payload(effectivePromptForPayload)
        : isStage2Schema(request.responseSchema)
          ? buildMockStage2Payload(effectivePromptForPayload)
          : buildMockStage1Payload(effectivePromptForPayload);
    const rawResponseText = JSON.stringify(payload);

    if (request.userPrompt.includes('[SIMULATE_MISSING_USAGE]')) {
      return {
        status: 'completed', rawResponseText,
        inputTokens: null, outputTokens: null, thinkingTokens: null, cachedTokens: null, usageJson: null, durationMs: 15,
        interactionId: `mock-interaction-${request.recordId}-${request.attemptNumber}`,
        inputMethod: request.pdfDocument ? request.pdfDocument.mode : 'text_only',
        pdfSha256: request.pdfDocument?.sha256Hex ?? null, sdkVersion: '2.30.0',
      };
    }

    const inputTokens = Math.max(120, Math.ceil((request.systemPrompt.length + request.userPrompt.length) / 4));
    const outputTokens = Math.ceil(rawResponseText.length / 4);

    return {
      status: 'completed',
      rawResponseText,
      inputTokens,
      outputTokens,
      thinkingTokens:
        request.thinkingLevel === 'HIGH'
          ? 240
          : request.thinkingLevel === 'MEDIUM'
            ? 120
            : 40,
      cachedTokens: 0,
      usageJson: JSON.stringify({
        promptTokens: inputTokens,
        candidatesTokenCount: outputTokens,
        totalTokenCount: inputTokens + outputTokens,
      }),
      durationMs: 15,
      streamed: Boolean(request.stream ?? (request.stage === 'STAGE_4')),
      segments: 1,
      interactionId: `mock-interaction-${request.recordId}-${request.attemptNumber}`,
      inputMethod: request.pdfDocument ? request.pdfDocument.mode : 'text_only',
      pdfSha256: request.pdfDocument?.sha256Hex ?? null,
      sdkVersion: '2.30.0',
    };
  }

  async listApiModels(): Promise<ApiModelSummary[]> {
    const candidatePaths = [
      path.join(process.cwd(), 'app', 'config', 'gemini-models-api.json'),
      path.join(process.cwd(), 'config', 'gemini-models-api.json'),
    ];
    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        try {
          return JSON.parse(fs.readFileSync(p, 'utf8')) as ApiModelSummary[];
        } catch {
          // ignore parsing error, try next
        }
      }
    }
    return [];
  }
}
