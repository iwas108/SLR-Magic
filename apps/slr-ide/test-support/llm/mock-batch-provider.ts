import type {
  BatchLlmProviderPort,
  BatchResultLine,
  BatchStatusResult,
  BatchSubmitParams,
  BatchSubmitResult,
  RemoteBatchState,
} from '@/application/ports';

export interface MockBatchItemOverride {
  readonly rawResponseText?: string;
  readonly finishReason?: string | null;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly thinkingTokens?: number;
  readonly cachedTokens?: number;
  readonly error?: { readonly code: number | string; readonly message: string };
}

interface StoredMockBatch {
  readonly batchName: string;
  readonly inputFileName: string;
  readonly outputFileName: string;
  readonly modelId: string;
  readonly requests: BatchSubmitParams['requests'];
  state: RemoteBatchState;
  pollCount: number;
}

export class MockBatchProvider implements BatchLlmProviderPort {
  private fileSeq = 0;
  private batchSeq = 0;
  private readonly batches = new Map<string, StoredMockBatch>();
  public readonly uploadedFiles = new Set<string>();
  public readonly deletedFiles: string[] = [];
  public readonly cancelledBatches: string[] = [];
  public pollsBeforeSucceed = 1;
  public nextSubmitError: Error | null = null;
  public nextUploadError: Error | null = null;
  public onBeforeUploadPdf?: (seq: number) => Promise<void> | void;
  public onAfterUploadPdf?: (seq: number) => Promise<void> | void;
  public onBeforeSubmitBatch?: () => Promise<void> | void;
  public onAfterPhaseChange?: (phase: 'UPLOADING_JSONL' | 'CREATING_BATCH') => Promise<void> | void;
  public readonly itemOverridesByKey = new Map<string, MockBatchItemOverride>();
  public readonly itemOverridesByIndex = new Map<number, MockBatchItemOverride>();

  async uploadPdfFile(_input: {
    readonly filePath?: string;
    readonly base64Data?: string;
    readonly mimeType: 'application/pdf';
  }): Promise<{ readonly fileName: string; readonly fileUri: string }> {
    if (this.nextUploadError) {
      const err = this.nextUploadError;
      this.nextUploadError = null;
      throw err;
    }
    this.fileSeq += 1;
    const seq = this.fileSeq;
    await this.onBeforeUploadPdf?.(seq);
    const fileName = `files/mock-pdf-${seq}`;
    this.uploadedFiles.add(fileName);
    await this.onAfterUploadPdf?.(seq);
    return {
      fileName,
      fileUri: `https://generativelanguage.googleapis.com/v1beta/${fileName}`,
    };
  }

  async submitBatch(params: BatchSubmitParams): Promise<BatchSubmitResult> {
    await this.onBeforeSubmitBatch?.();
    params.onPhaseChange?.('UPLOADING_JSONL');
    await this.onAfterPhaseChange?.('UPLOADING_JSONL');
    if (this.nextSubmitError) {
      const err = this.nextSubmitError;
      this.nextSubmitError = null;
      throw err;
    }
    this.fileSeq += 1;
    const inputFileName = `files/mock-batch-in-${this.fileSeq}`;
    this.uploadedFiles.add(inputFileName);
    this.fileSeq += 1;
    const outputFileName = `files/mock-batch-out-${this.fileSeq}`;
    this.uploadedFiles.add(outputFileName);
    params.onPhaseChange?.('CREATING_BATCH');
    await this.onAfterPhaseChange?.('CREATING_BATCH');
    this.batchSeq += 1;
    const batchName = `batches/mock-batch-${this.batchSeq}`;
    this.batches.set(batchName, {
      batchName,
      inputFileName,
      outputFileName,
      modelId: params.modelId,
      requests: params.requests,
      state: 'JOB_STATE_PENDING',
      pollCount: 0,
    });
    return {
      batchName,
      inputFileName,
      state: 'JOB_STATE_PENDING',
    };
  }

  async getBatchStatus(batchName: string): Promise<BatchStatusResult> {
    const batch = this.batches.get(batchName);
    if (!batch) {
      return { state: 'JOB_STATE_FAILED', errorMessage: `Unknown mock batch: ${batchName}` };
    }
    if (batch.state === 'JOB_STATE_CANCELLED' || batch.state === 'JOB_STATE_FAILED') {
      return { state: batch.state, requestCount: batch.requests.length };
    }
    batch.pollCount += 1;
    if (batch.pollCount >= this.pollsBeforeSucceed) {
      batch.state = 'JOB_STATE_SUCCEEDED';
      return {
        state: 'JOB_STATE_SUCCEEDED',
        outputFileName: batch.outputFileName,
        requestCount: batch.requests.length,
        succeededCount: batch.requests.length,
        failedCount: 0,
      };
    }
    batch.state = 'JOB_STATE_RUNNING';
    return {
      state: 'JOB_STATE_RUNNING',
      requestCount: batch.requests.length,
    };
  }

  async downloadBatchResults(outputFileName: string): Promise<readonly BatchResultLine[]> {
    const batch = Array.from(this.batches.values()).find((b) => b.outputFileName === outputFileName);
    if (!batch) {
      return [];
    }
    return batch.requests.map((req, index) => {
      const override = this.itemOverridesByKey.get(req.key) ?? this.itemOverridesByIndex.get(index);
      if (override?.error) {
        return { key: req.key, error: override.error };
      }
      const userText = String(req.request.contents[0]?.parts.find((p) => 'text' in p)?.text ?? '');
      const defaultPayload = buildDefaultMockJsonForPrompt(userText);
      return {
        key: req.key,
        response: {
          rawResponseText: override?.rawResponseText ?? defaultPayload,
          finishReason: override?.finishReason ?? 'STOP',
          inputTokens: override?.inputTokens ?? 200,
          outputTokens: override?.outputTokens ?? 120,
          thinkingTokens: override?.thinkingTokens ?? 40,
          cachedTokens: override?.cachedTokens ?? 0,
          usageJson: JSON.stringify({
            promptTokenCount: override?.inputTokens ?? 200,
            candidatesTokenCount: override?.outputTokens ?? 120,
            thoughtsTokenCount: override?.thinkingTokens ?? 40,
          }),
        },
      };
    });
  }

  async cancelBatch(batchName: string): Promise<void> {
    this.cancelledBatches.push(batchName);
    const batch = this.batches.get(batchName);
    if (batch) {
      batch.state = 'JOB_STATE_CANCELLED';
    }
  }

  async deleteFile(fileName: string): Promise<void> {
    this.deletedFiles.push(fileName);
    this.uploadedFiles.delete(fileName);
  }
}

function buildDefaultMockJsonForPrompt(userText: string): string {
  if (/QA1|quality appraisal/i.test(userText)) {
    return JSON.stringify({
      items: {
        QA1: { reasoning: 'Clear aim', score: '1.0', quotes: [{ quote: 'aim of this study', location: 'Intro' }] },
        QA2: { reasoning: 'Context clear', score: '1.0', quotes: [{ quote: 'context', location: 'Intro' }] },
        QA3: { reasoning: 'Design clear', score: '1.0', quotes: [{ quote: 'design', location: 'Methods' }] },
        QA4: { reasoning: 'Data clear', score: '1.0', quotes: [{ quote: 'data', location: 'Methods' }] },
        QA5: { reasoning: 'Analysis clear', score: '1.0', quotes: [{ quote: 'analysis', location: 'Results' }] },
        QA6: { reasoning: 'Findings clear', score: '1.0', quotes: [{ quote: 'findings', location: 'Results' }] },
        QA7: { reasoning: 'Value clear', score: '1.0', quotes: [{ quote: 'value', location: 'Discussion' }] },
        QA8: { reasoning: 'Limitations clear', score: '1.0', quotes: [{ quote: 'limitations', location: 'Discussion' }] },
      },
    });
  }
  if (/EC4|full text/i.test(userText)) {
    return JSON.stringify({
      criteria: {
        EC1: { reasoning: 'Primary study', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC4: { reasoning: 'Has DT', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC5: { reasoning: 'Has edge', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC6: { reasoning: 'Evaluated', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC7: { reasoning: 'Relevant domain', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC8: { reasoning: 'English', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC9: { reasoning: 'Full text available', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
      },
      twin_label: 'DT_SELF',
      hil: false,
    });
  }
  return JSON.stringify({
    criteria: {
      EC1: { reasoning: 'Empirical', status: 'NOT_VIOLATED', quote: '' },
      EC2: { reasoning: 'Digital twin', status: 'NOT_VIOLATED', quote: '' },
      EC3: { reasoning: 'Edge computing', status: 'NOT_VIOLATED', quote: '' },
    },
    twin_label: 'DT_SELF',
    abstract_missing: false,
    confidence: 'HIGH',
  });
}
