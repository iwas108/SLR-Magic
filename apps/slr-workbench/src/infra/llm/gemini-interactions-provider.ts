import { GoogleGenAI } from '@google/genai';
import type {
  ApiModelSummary,
  AuditEventRepositoryPort,
  LlmGenerateRequest,
  LlmGenerateResponse,
  LlmProviderPort,
  VaultSessionPort,
} from '@/application/ports';
import { buildInteractionsRequest } from '@/domain/screening/interactions-request-builder';
import { resolveLlmCallTimeoutMs } from '@/domain/screening/retry-policy';
import { executeInteractionsStreamLoop } from './gemini-interactions-stream';
import { listApiModelsViaRest } from './gemini-models-api';
import { mapInteractionResponse, type InteractionResult, type InteractionUsage } from './gemini-interactions-mapper';

export { mapInteractionResponse, type InteractionResult, type InteractionUsage };

interface FileUploadSource {
  readonly file: Parameters<GoogleGenAI['files']['upload']>[0]['file'];
  readonly config?: { readonly mimeType: string };
}

async function uploadAndWaitForActiveFile(
  ai: GoogleGenAI,
  pdfDocument: NonNullable<LlmGenerateRequest['pdfDocument']>,
): Promise<{ uploadedFileName: string | null; activeFileUri: string }> {
  const uploadSource =
    pdfDocument.filePath ??
    (pdfDocument.base64Data
      ? new Blob([Buffer.from(pdfDocument.base64Data, 'base64')], { type: 'application/pdf' })
      : null);
  if (!uploadSource) throw new Error('Files API upload requires either filePath or base64Data.');

  const uploadParam: FileUploadSource = {
    file: uploadSource as Parameters<GoogleGenAI['files']['upload']>[0]['file'],
    config: { mimeType: 'application/pdf' },
  };
  const uploaded = await ai.files.upload(uploadParam);
  const uploadedFileName = uploaded.name ?? null;
  let fileStatus = uploaded.state;
  let activeFileUri = fileStatus === 'ACTIVE' ? (uploaded.uri ?? null) : null;

  if (fileStatus === 'PROCESSING') {
    const pollStart = Date.now();
    while (fileStatus === 'PROCESSING' && Date.now() - pollStart < 60_000) {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      if (!uploadedFileName) continue;
      const checked = await ai.files.get({ name: uploadedFileName });
      fileStatus = checked.state;
      if (fileStatus === 'ACTIVE') {
        activeFileUri = checked.uri ?? null;
        break;
      }
      if (fileStatus === 'FAILED') {
        throw new Error(`File processing failed: ${JSON.stringify(checked.error ?? 'unknown error')}`);
      }
    }
  }

  if (fileStatus !== 'ACTIVE' || !activeFileUri) throw new Error('file not ready');
  return { uploadedFileName, activeFileUri };
}

function buildErrorResponse(err: unknown, startedMs: number): LlmGenerateResponse {
  const durationMs = Math.max(1, Date.now() - startedMs);
  const errObj = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const statusCode = errObj?.status ?? errObj?.statusCode ?? errObj?.code ?? null;
  const message = err instanceof Error ? err.message : String(err);
  const isTimeout = /timeout|timed out|econnreset|fetch failed/i.test(message);
  return {
    status: 'error',
    errorCode: statusCode ? String(statusCode) : (isTimeout ? 'TIMEOUT' : 'UNKNOWN_ERROR'),
    errorMessage: message.slice(0, 500),
    rawResponseText: '',
    inputTokens: 0,
    outputTokens: 0,
    thinkingTokens: 0,
    durationMs,
    sdkVersion: '2.30.0',
  };
}

export class GeminiInteractionsProvider implements LlmProviderPort {
  constructor(
    private readonly vaultSession: VaultSessionPort,
    private readonly auditEvents?: AuditEventRepositoryPort,
    private readonly fetchFn?: typeof fetch,
  ) {}

  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    if (request.temperature === undefined || request.temperature === null) throw new Error('temperature is required for Gemini runs.');
    if (request.maxOutputTokens === undefined || request.maxOutputTokens === null) throw new Error('maxOutputTokens is required for Gemini runs.');
    if (!request.serviceTier) throw new Error('serviceTier is required for Gemini runs.');

    const apiKey = this.vaultSession.isUnlocked() ? this.vaultSession.getUnlockedSecrets()?.GEMINI_API_KEY : null;
    if (!apiKey || apiKey.trim().length === 0) {
      return {
        status: 'not_sent', errorCode: 'VAULT_LOCKED', errorMessage: 'Worker has no Gemini key (vault locked)',
        retryable: false, rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, durationMs: 0,
      };
    }

    if (process.env.VITEST || process.env.NODE_ENV === 'test' || process.env.SLR_TEST_ENV || process.env.PLAYWRIGHT_TEST) {
      throw new Error('network disabled in tests');
    }

    const isStreaming = Boolean(request.stream ?? (request.stage === 'STAGE_4'));
    const timeoutMs = resolveLlmCallTimeoutMs({ serviceTier: request.serviceTier, stream: isStreaming });
    const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: timeoutMs } });
    const startedMs = Date.now();
    let uploadedFileName: string | null = null;
    let activeFileUri: string | null = null;

    try {
      if (request.pdfDocument && request.pdfDocument.mode === 'files') {
        const uploaded = await uploadAndWaitForActiveFile(ai, request.pdfDocument);
        uploadedFileName = uploaded.uploadedFileName;
        activeFileUri = uploaded.activeFileUri;
      }

      const built = buildInteractionsRequest({
        modelId: request.modelId, systemPrompt: request.systemPrompt, userPrompt: request.userPrompt,
        responseSchema: request.responseSchema, thinkingLevel: request.thinkingLevel,
        temperature: request.temperature, maxOutputTokens: request.maxOutputTokens,
        serviceTier: request.serviceTier, stream: isStreaming,
        pdfDocument: request.pdfDocument ? { ...request.pdfDocument, fileUri: activeFileUri ?? request.pdfDocument.fileUri } : null,
      });

      if (isStreaming) {
        const streamResult = await executeInteractionsStreamLoop({
          request, timeoutMs, maxSegments: 2,
          createStreamFn: async (segPayload, callTimeoutMs) => {
            const raw = await ai.interactions.create(
              { ...built.wirePayload, ...segPayload } as unknown as Parameters<typeof ai.interactions.create>[0],
              { timeout_ms: callTimeoutMs } as Parameters<typeof ai.interactions.create>[1],
            );
            return raw as unknown as AsyncIterable<import('./gemini-interactions-stream').StreamEventPayload>;
          },
        });
        return {
          ...streamResult, durationMs: Math.max(1, Date.now() - startedMs), sdkVersion: '2.30.0',
          fileUri: activeFileUri ?? request.pdfDocument?.fileUri ?? null,
          pdfSha256: request.pdfDocument?.sha256Hex ?? null,
          inputMethod: request.pdfDocument ? request.pdfDocument.mode : 'text_only',
        };
      }

      const interactionRaw = await ai.interactions.create(
        built.wirePayload as unknown as Parameters<typeof ai.interactions.create>[0],
        { timeout_ms: timeoutMs } as Parameters<typeof ai.interactions.create>[1],
      );
      return mapInteractionResponse(interactionRaw as unknown as InteractionResult, request, built, activeFileUri, Math.max(1, Date.now() - startedMs));
    } catch (err: unknown) {
      return buildErrorResponse(err, startedMs);
    } finally {
      await this.cleanupUploadedFile(ai, uploadedFileName);
    }
  }

  private async cleanupUploadedFile(ai: GoogleGenAI, uploadedFileName: string | null): Promise<void> {
    if (!uploadedFileName) return;
    try {
      await ai.files.delete({ name: uploadedFileName });
    } catch (delErr: unknown) {
      try {
        this.auditEvents?.insertGlobal({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          eventType: 'FILE_DELETE_FAILED', entityType: 'gemini_file', entityId: uploadedFileName,
          payloadJson: JSON.stringify({ fileName: uploadedFileName, error: delErr instanceof Error ? delErr.message : String(delErr) }),
          createdAt: new Date().toISOString(),
        });
      } catch { /* Keep cleanup non-blocking */ }
    }
  }

  async listApiModels(fetchFn?: typeof fetch): Promise<ApiModelSummary[]> {
    const effectiveFetch = fetchFn ?? this.fetchFn ?? fetch;
    if (!fetchFn && !this.fetchFn && (process.env.VITEST || process.env.NODE_ENV === 'test' || process.env.SLR_TEST_ENV || process.env.PLAYWRIGHT_TEST)) {
      throw new Error('network disabled in tests');
    }
    if (!this.vaultSession.isUnlocked()) throw new Error('Vault is locked. Unlock the vault to refresh models.');
    const apiKey = this.vaultSession.getUnlockedSecrets()?.GEMINI_API_KEY;
    if (!apiKey?.trim()) throw new Error('Gemini API key is not configured in the vault.');
    return listApiModelsViaRest(apiKey, effectiveFetch);
  }
}
