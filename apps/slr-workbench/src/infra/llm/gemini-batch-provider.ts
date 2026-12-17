import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type {
  BatchLlmProviderPort,
  BatchResultLine,
  BatchStatusResult,
  BatchSubmitParams,
  BatchSubmitResult,
  RemoteBatchState,
  VaultSessionPort,
} from '@/application/ports';

function assertNetworkAllowed(): void {
  if (
    process.env.VITEST ||
    process.env.NODE_ENV === 'test' ||
    process.env.SLR_TEST_ENV ||
    process.env.PLAYWRIGHT_TEST
  ) {
    throw new Error('network disabled in tests');
  }
}

function mapRemoteState(state: string | undefined): RemoteBatchState {
  switch (state) {
    case 'JOB_STATE_RUNNING':
      return 'JOB_STATE_RUNNING';
    case 'JOB_STATE_SUCCEEDED':
      return 'JOB_STATE_SUCCEEDED';
    case 'JOB_STATE_FAILED':
      return 'JOB_STATE_FAILED';
    case 'JOB_STATE_CANCELLED':
      return 'JOB_STATE_CANCELLED';
    case 'JOB_STATE_EXPIRED':
      return 'JOB_STATE_EXPIRED';
    default:
      return 'JOB_STATE_PENDING';
  }
}

export class GeminiBatchProvider implements BatchLlmProviderPort {
  constructor(private readonly vaultSession: VaultSessionPort) {}

  private getClient(): GoogleGenAI {
    assertNetworkAllowed();
    const apiKey = this.vaultSession.isUnlocked()
      ? this.vaultSession.getUnlockedSecrets()?.GEMINI_API_KEY
      : null;
    if (!apiKey || apiKey.trim().length === 0) {
      throw new Error('VAULT_LOCKED: Worker has no Gemini key (vault locked)');
    }
    return new GoogleGenAI({ apiKey });
  }

  async uploadPdfFile(input: {
    readonly filePath?: string;
    readonly base64Data?: string;
    readonly mimeType: 'application/pdf';
  }): Promise<{ readonly fileName: string; readonly fileUri: string }> {
    const ai = this.getClient();
    const source = input.filePath ?? (input.base64Data ? new Blob([Buffer.from(input.base64Data, 'base64')], { type: input.mimeType }) : null);
    if (!source) {
      throw new Error('Files API upload requires either filePath or base64Data.');
    }
    const uploaded = await ai.files.upload({
      file: source as Parameters<GoogleGenAI['files']['upload']>[0]['file'],
      config: { mimeType: input.mimeType },
    });
    const fileName = uploaded.name ?? '';
    let fileUri = uploaded.uri ?? '';
    let state = uploaded.state;

    if (state === 'PROCESSING' && fileName) {
      const deadline = Date.now() + 60_000;
      while (state === 'PROCESSING' && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2000));
        const checked = await ai.files.get({ name: fileName });
        state = checked.state;
        if (state === 'ACTIVE') {
          fileUri = checked.uri ?? fileUri;
          break;
        }
        if (state === 'FAILED') {
          throw new Error(`File processing failed: ${JSON.stringify(checked.error ?? 'unknown error')}`);
        }
      }
    }
    if (state !== 'ACTIVE' || !fileName || !fileUri) {
      throw new Error('Files API upload did not reach ACTIVE state.');
    }
    return { fileName, fileUri };
  }

  async submitBatch(params: BatchSubmitParams): Promise<BatchSubmitResult> {
    const ai = this.getClient();
    const jsonlContent = params.requests
      .map((r) => JSON.stringify({ key: r.key, request: r.request }))
      .join('\n');
    const tmpPath = path.join(os.tmpdir(), `slr-batch-${Date.now()}-${Math.random().toString(36).slice(2)}.jsonl`);
    fs.writeFileSync(tmpPath, jsonlContent, 'utf-8');
    let inputFileName = '';
    try {
      params.onPhaseChange?.('UPLOADING_JSONL');
      const uploaded = await ai.files.upload({
        file: tmpPath,
        config: { mimeType: 'text/plain', displayName: params.displayName },
      });
      inputFileName = uploaded.name ?? '';
    } finally {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore temp cleanup error
      }
    }
    if (!inputFileName) {
      throw new Error('Failed to upload batch JSONL input file.');
    }

    params.onPhaseChange?.('CREATING_BATCH');
    const job = await ai.batches.create({
      model: params.modelId,
      src: inputFileName,
      config: { displayName: params.displayName },
    });
    return {
      batchName: job.name ?? '',
      inputFileName,
      state: mapRemoteState(job.state),
    };
  }

  async getBatchStatus(batchName: string): Promise<BatchStatusResult> {
    const ai = this.getClient();
    const job = await ai.batches.get({ name: batchName });
    const stats = job.completionStats;
    const succeededCount =
      stats?.successfulCount !== undefined && stats.successfulCount !== null ? Number(stats.successfulCount) : undefined;
    const failedCount =
      stats?.failedCount !== undefined && stats.failedCount !== null ? Number(stats.failedCount) : undefined;
    const requestCount =
      succeededCount !== undefined && failedCount !== undefined
        ? succeededCount + failedCount
        : undefined;
    return {
      state: mapRemoteState(job.state),
      outputFileName: job.dest?.fileName ?? null,
      requestCount,
      succeededCount,
      failedCount,
      errorMessage: job.error?.message ?? null,
    };
  }

  async downloadBatchResults(outputFileName: string): Promise<readonly BatchResultLine[]> {
    const ai = this.getClient();
    const tmpPath = path.join(os.tmpdir(), `slr-batch-out-${Date.now()}-${Math.random().toString(36).slice(2)}.jsonl`);
    try {
      await ai.files.download({ file: outputFileName, downloadPath: tmpPath });
      const raw = fs.readFileSync(tmpPath, 'utf-8');
      const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
      return lines.map((line) => {
        const parsed = JSON.parse(line) as {
          key?: string;
          error?: { code?: number | string; message?: string };
          response?: {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string; thought?: boolean }> };
              finishReason?: string;
            }>;
            usageMetadata?: {
              promptTokenCount?: number;
              candidatesTokenCount?: number;
              thoughtsTokenCount?: number;
              cachedContentTokenCount?: number;
            };
          };
        };
        if (parsed.error) {
          return {
            key: String(parsed.key ?? ''),
            error: {
              code: parsed.error.code ?? 'BATCH_ITEM_ERROR',
              message: parsed.error.message ?? 'Batch item failed',
            },
          };
        }
        const cand = parsed.response?.candidates?.[0];
        const rawResponseText = (cand?.content?.parts ?? [])
          .filter((p) => p.thought !== true)
          .map((p) => p.text ?? '')
          .join('');
        const usage = parsed.response?.usageMetadata;
        return {
          key: String(parsed.key ?? ''),
          response: {
            rawResponseText,
            finishReason: cand?.finishReason ?? null,
            inputTokens: usage?.promptTokenCount ?? 0,
            outputTokens: usage?.candidatesTokenCount ?? 0,
            thinkingTokens: usage?.thoughtsTokenCount ?? 0,
            cachedTokens: usage?.cachedContentTokenCount ?? 0,
            usageJson: usage ? JSON.stringify(usage) : null,
          },
        };
      });
    } finally {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore temp cleanup error
      }
    }
  }

  async cancelBatch(batchName: string): Promise<void> {
    const ai = this.getClient();
    await ai.batches.cancel({ name: batchName });
  }

  async deleteFile(fileName: string): Promise<void> {
    const ai = this.getClient();
    await ai.files.delete({ name: fileName });
  }
}
