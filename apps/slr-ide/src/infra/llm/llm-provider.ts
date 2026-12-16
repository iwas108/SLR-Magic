import type {
  ApiModelSummary,
  AuditEventRepositoryPort,
  BatchLlmProviderPort,
  BatchResultLine,
  BatchStatusResult,
  BatchSubmitParams,
  BatchSubmitResult,
  LlmGenerateRequest,
  LlmGenerateResponse,
  LlmProviderPort,
  VaultSessionPort,
} from '@/application/ports';
import { isSupportedSecretKey, type VaultSecretKey } from '@/domain/vault/vault-policy';
import {
  AnthropicAdapter,
  GeminiAdapter,
  OpenAiAdapter,
  OpenRouterCustomAdapter,
} from './cloud-adapters';
import { GeminiBatchProvider } from './gemini-batch-provider';
import { GeminiInteractionsProvider } from './gemini-interactions-provider';
import { LocalOpenAiAdapter } from './local-openai-adapter';
import { OllamaAdapter } from './ollama-adapter';

export {
  AnthropicAdapter,
  GeminiAdapter,
  GeminiBatchProvider,
  GeminiInteractionsProvider,
  LocalOpenAiAdapter,
  OllamaAdapter,
  OpenAiAdapter,
  OpenRouterCustomAdapter,
};

export interface CompositeLlmProviderOptions {
  readonly fetchFn?: typeof fetch;
  readonly defaultOllamaUrl?: string;
  readonly defaultLocalOpenAiUrl?: string;
}

export class CompositeLlmProvider implements LlmProviderPort {
  private readonly vaultSession: VaultSessionPort;
  private readonly geminiProvider: GeminiInteractionsProvider;
  private readonly ollamaAdapter: OllamaAdapter;
  private readonly localOpenAiAdapter: LocalOpenAiAdapter;
  private readonly openAiAdapter: OpenAiAdapter;
  private readonly anthropicAdapter: AnthropicAdapter;
  private readonly openRouterAdapter: OpenRouterCustomAdapter;

  constructor(
    vaultSession: VaultSessionPort,
    auditEvents?: AuditEventRepositoryPort,
    options?: CompositeLlmProviderOptions
  ) {
    this.vaultSession = vaultSession;
    this.geminiProvider = new GeminiInteractionsProvider(vaultSession, auditEvents);
    this.ollamaAdapter = new OllamaAdapter({
      defaultBaseUrl: options?.defaultOllamaUrl,
      fetchFn: options?.fetchFn,
    });
    this.localOpenAiAdapter = new LocalOpenAiAdapter({
      defaultBaseUrl: options?.defaultLocalOpenAiUrl,
      fetchFn: options?.fetchFn,
    });
    this.openAiAdapter = new OpenAiAdapter(vaultSession, options?.fetchFn);
    this.anthropicAdapter = new AnthropicAdapter(vaultSession, options?.fetchFn);
    this.openRouterAdapter = new OpenRouterCustomAdapter(vaultSession, options?.fetchFn);
  }

  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    switch (request.provider) {
      case 'OLLAMA':
        return this.ollamaAdapter.generate(request);
      case 'LOCAL_OPENAI': {
        const vaultKey =
          request.apiKeyVaultKey && isSupportedSecretKey(request.apiKeyVaultKey)
            ? (request.apiKeyVaultKey as VaultSecretKey)
            : undefined;
        const resolvedKey =
          request.apiKey ??
          (vaultKey ? this.vaultSession.getUnlockedSecrets()?.[vaultKey] : undefined);
        return this.localOpenAiAdapter.generate({
          ...request,
          ...(resolvedKey ? { apiKey: resolvedKey } : {}),
        });
      }
      case 'OPENAI':
        return this.openAiAdapter.generate(request);
      case 'ANTHROPIC':
        return this.anthropicAdapter.generate(request);
      case 'OPENROUTER':
        return this.openRouterAdapter.generate(request);
      case 'MOCK': {
        if (process.env.SLR_E2E === '1' || process.env.VITEST === 'true' || process.env.VITEST === '1') {
          const { MockLlmProvider } = await import('@/test-support/llm/mock-llm-provider');
          return new MockLlmProvider().generate(request);
        }
        throw new Error('Mock LLM provider is disabled outside E2E mode (SLR_E2E=1).');
      }
      case 'GEMINI':
        return this.geminiProvider.generate(request);
    }
  }

  async listApiModels(fetchFn?: typeof fetch): Promise<ApiModelSummary[]> {
    if (fetchFn) {
      return this.geminiProvider.listApiModels(fetchFn);
    }
    if (process.env.SLR_E2E === '1' || process.env.VITEST === 'true' || process.env.VITEST === '1') {
      const { MockLlmProvider } = await import('@/test-support/llm/mock-llm-provider');
      return new MockLlmProvider().listApiModels();
    }
    return this.geminiProvider.listApiModels();
  }
}

export class CompositeBatchLlmProvider implements BatchLlmProviderPort {
  private readonly geminiBatch: GeminiBatchProvider;
  private mockBatchPromise: Promise<BatchLlmProviderPort> | null = null;

  constructor(
    vaultSession: VaultSessionPort,
    private readonly useMock = false
  ) {
    this.geminiBatch = new GeminiBatchProvider(vaultSession);
  }

  private async getDelegate(): Promise<BatchLlmProviderPort> {
    if (this.useMock || process.env.SLR_E2E === '1') {
      if (!this.mockBatchPromise) {
        this.mockBatchPromise = import('@/test-support/llm/mock-batch-provider').then(
          (m) => new m.MockBatchProvider()
        );
      }
      return this.mockBatchPromise;
    }
    return this.geminiBatch;
  }

  async uploadPdfFile(input: {
    readonly filePath?: string;
    readonly base64Data?: string;
    readonly mimeType: 'application/pdf';
  }): Promise<{ readonly fileName: string; readonly fileUri: string }> {
    return (await this.getDelegate()).uploadPdfFile(input);
  }

  async submitBatch(params: BatchSubmitParams): Promise<BatchSubmitResult> {
    return (await this.getDelegate()).submitBatch(params);
  }

  async getBatchStatus(batchName: string): Promise<BatchStatusResult> {
    return (await this.getDelegate()).getBatchStatus(batchName);
  }

  async downloadBatchResults(outputFileName: string): Promise<readonly BatchResultLine[]> {
    return (await this.getDelegate()).downloadBatchResults(outputFileName);
  }

  async cancelBatch(batchName: string): Promise<void> {
    return (await this.getDelegate()).cancelBatch(batchName);
  }

  async deleteFile(fileName: string): Promise<void> {
    return (await this.getDelegate()).deleteFile(fileName);
  }
}
