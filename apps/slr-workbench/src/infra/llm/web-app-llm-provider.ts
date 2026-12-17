import type {
  ApiModelSummary,
  LlmGenerateRequest,
  LlmGenerateResponse,
  LlmProviderPort,
} from '@/application/ports';

export class WebAppLlmProvider implements LlmProviderPort {
  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    if (request.provider === 'MOCK') {
      if (process.env.SLR_E2E === '1' || process.env.VITEST === 'true' || process.env.VITEST === '1') {
        const { MockLlmProvider } = await import('@/test-support/llm/mock-llm-provider');
        return new MockLlmProvider().generate(request);
      }
      throw new Error('Mock LLM provider is disabled outside E2E mode (SLR_E2E=1).');
    }
    throw new Error(
      'Gemini requests cannot be executed directly by the web app container. All Gemini requests must be enqueued and processed by the background worker.'
    );
  }

  async listApiModels(): Promise<ApiModelSummary[]> {
    if (process.env.SLR_E2E === '1' || process.env.VITEST === 'true' || process.env.VITEST === '1') {
      const { MockLlmProvider } = await import('@/test-support/llm/mock-llm-provider');
      return new MockLlmProvider().listApiModels();
    }
    return [];
  }
}
