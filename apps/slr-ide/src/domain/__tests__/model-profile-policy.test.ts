import { describe, expect, it } from 'vitest';
import {
  formatProviderDisplayLabel,
  getDefaultVaultKeyForProvider,
  isLocalHostUrl,
  isLocalLlmProvider,
  PROVIDER_PRESETS,
  resolveModelProfileForRun,
  validateModelProfileInput,
} from '../llm/model-profile-policy';

describe('domain/llm/model-profile-policy', () => {
  it('provides presets for all local and cloud providers', () => {
    expect(PROVIDER_PRESETS.map((p) => p.id)).toEqual([
      'ollama',
      'llama_server',
      'lm_studio',
      'vllm',
      'custom_openai',
      'openai',
      'anthropic',
      'openrouter',
      'gemini',
    ]);
  });

  it('identifies local providers, localhost URLs, default vault keys, and display labels', () => {
    expect(isLocalLlmProvider('OLLAMA')).toBe(true);
    expect(isLocalLlmProvider('LOCAL_OPENAI')).toBe(true);
    expect(isLocalLlmProvider('OPENAI')).toBe(false);

    expect(isLocalHostUrl(undefined)).toBe(true);
    expect(isLocalHostUrl('http://127.0.0.1:11434')).toBe(true);
    expect(isLocalHostUrl('http://localhost:8080/v1')).toBe(true);
    expect(isLocalHostUrl('http://[::1]:8000/v1')).toBe(true);
    expect(isLocalHostUrl('https://api.openai.com/v1')).toBe(false);
    expect(isLocalHostUrl('not-a-url')).toBe(false);

    expect(getDefaultVaultKeyForProvider('GEMINI')).toBe('GEMINI_API_KEY');
    expect(getDefaultVaultKeyForProvider('OPENAI')).toBe('OPENAI_API_KEY');
    expect(getDefaultVaultKeyForProvider('ANTHROPIC')).toBe('ANTHROPIC_API_KEY');
    expect(getDefaultVaultKeyForProvider('OPENROUTER')).toBe('OPENROUTER_API_KEY');
    expect(getDefaultVaultKeyForProvider('LOCAL_OPENAI')).toBe('CUSTOM_OPENAI_API_KEY');
    expect(getDefaultVaultKeyForProvider('OLLAMA')).toBeNull();

    expect(formatProviderDisplayLabel('OLLAMA')).toBe('Ollama (Local)');
    expect(formatProviderDisplayLabel('LOCAL_OPENAI', 'llama_server')).toBe('llama-server (Local)');
    expect(formatProviderDisplayLabel('LOCAL_OPENAI', 'lm_studio')).toBe('LM Studio (Local)');
    expect(formatProviderDisplayLabel('LOCAL_OPENAI', 'vllm')).toBe('vLLM (Local)');
    expect(formatProviderDisplayLabel('LOCAL_OPENAI')).toBe('OpenAI-Compatible');
    expect(formatProviderDisplayLabel('OPENAI')).toBe('OpenAI');
    expect(formatProviderDisplayLabel('ANTHROPIC')).toBe('Anthropic');
    expect(formatProviderDisplayLabel('OPENROUTER')).toBe('OpenRouter');
    expect(formatProviderDisplayLabel('GEMINI')).toBe('Google Gemini');
    expect(formatProviderDisplayLabel('MOCK')).toBe('Mock (test)');
  });

  it('validates model profile inputs and forces $0 pricing on localhost endpoints', () => {
    expect(validateModelProfileInput(null).ok).toBe(false);
    expect(validateModelProfileInput([]).ok).toBe(false);
    expect(validateModelProfileInput({}).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: '' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'BAD' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'OLLAMA', modelId: '' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'OLLAMA', modelId: 'q', localFlavor: 'bad' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'OLLAMA', modelId: 'q', baseUrl: 'ftp://bad' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'OLLAMA', modelId: 'q' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'OLLAMA', modelId: 'q', baseUrl: 'http://127.0.0.1:11434', contextWindowTokens: 100 }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'OLLAMA', modelId: 'q', baseUrl: 'http://127.0.0.1:11434', maxOutputTokens: 10 }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'OLLAMA', modelId: 'q', baseUrl: 'http://127.0.0.1:11434', temperature: 3 }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'OPENAI', modelId: 'gpt-4o', apiKeyVaultKey: 'BAD_KEY' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'LOCAL_OPENAI', modelId: 'm', baseUrl: 'http://127.0.0.1:8080', customApiKeyHeader: 'bad header!' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p1', label: 'A', provider: 'OPENAI', modelId: 'gpt-4o', inputUsdPerMtok: -1 }).ok).toBe(false);

    const localRes = validateModelProfileInput(
      {
        label: 'Local Qwen',
        provider: 'OLLAMA',
        localFlavor: 'ollama',
        baseUrl: 'http://127.0.0.1:11434/',
        modelId: 'qwen3:8b',
        keepAlive: '10m',
        notes: 'Test note',
        inputUsdPerMtok: 99,
        outputUsdPerMtok: 99,
      },
      'fallback-id'
    );
    expect(localRes.ok).toBe(true);
    if (localRes.ok) {
      expect(localRes.value.id).toBe('fallback-id');
      expect(localRes.value.baseUrl).toBe('http://127.0.0.1:11434');
      expect(localRes.value.inputUsdPerMtok).toBe(0);
      expect(localRes.value.outputUsdPerMtok).toBe(0);
      expect(localRes.value.peerClass).toBe('ollama:qwen3:8b');
    }

    const cloudRes = validateModelProfileInput({
      id: 'cloud-1',
      label: 'Custom Remote',
      provider: 'LOCAL_OPENAI',
      baseUrl: 'https://llm.example.org/v1',
      modelId: 'llama-3.3-70b',
      peerClass: 'llama-70b',
      apiKeyVaultKey: 'CUSTOM_OPENAI_API_KEY',
      customApiKeyHeader: 'x-api-key',
      inputUsdPerMtok: 0.5,
      outputUsdPerMtok: 1.5,
    });
    expect(cloudRes.ok).toBe(true);
    if (cloudRes.ok) {
      expect(cloudRes.value.inputUsdPerMtok).toBe(0.5);
      expect(cloudRes.value.customApiKeyHeader).toBe('x-api-key');
    }
  });

  it('resolves model profile by explicit ID or provider+modelId fallback', () => {
    const p1 = validateModelProfileInput({
      id: 'p1',
      label: 'Ollama',
      provider: 'OLLAMA',
      baseUrl: 'http://127.0.0.1:11434',
      modelId: 'qwen3:8b',
    });
    if (!p1.ok) throw new Error('unexpected');
    expect(resolveModelProfileForRun([p1.value], { profileId: 'p1', provider: 'OLLAMA', modelId: 'other' })?.id).toBe('p1');
    expect(resolveModelProfileForRun([p1.value], { provider: 'OLLAMA', modelId: 'qwen3:8b' })?.id).toBe('p1');
    expect(resolveModelProfileForRun([p1.value], { provider: 'OPENAI', modelId: 'gpt-4o' })).toBeNull();
  });
});
