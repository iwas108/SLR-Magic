import type { LlmBackendKind, LocalEngineFlavor } from '@slr-magic/contracts';
import type { VaultSecretKey } from '@/domain/vault/vault-policy';

export interface ProviderPreset {
  readonly id:
    | 'ollama'
    | 'llama_server'
    | 'lm_studio'
    | 'vllm'
    | 'custom_openai'
    | 'openai'
    | 'anthropic'
    | 'openrouter'
    | 'gemini';
  readonly label: string;
  readonly provider: LlmBackendKind;
  readonly localFlavor?: LocalEngineFlavor;
  readonly baseUrl?: string;
  readonly isLocal: boolean;
  readonly apiKeyVaultKey?: VaultSecretKey;
  readonly modelIdHint: string;
}

export const PROVIDER_PRESETS: ReadonlyArray<ProviderPreset> = [
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    provider: 'OLLAMA',
    localFlavor: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    isLocal: true,
    modelIdHint: 'qwen3:8b',
  },
  {
    id: 'llama_server',
    label: 'llama-server (Local)',
    provider: 'LOCAL_OPENAI',
    localFlavor: 'llama_server',
    baseUrl: 'http://127.0.0.1:8080/v1',
    isLocal: true,
    modelIdHint: 'local-model',
  },
  {
    id: 'lm_studio',
    label: 'LM Studio (Local)',
    provider: 'LOCAL_OPENAI',
    localFlavor: 'lm_studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    isLocal: true,
    modelIdHint: 'local-model',
  },
  {
    id: 'vllm',
    label: 'vLLM (Local)',
    provider: 'LOCAL_OPENAI',
    localFlavor: 'vllm',
    baseUrl: 'http://127.0.0.1:8000/v1',
    isLocal: true,
    modelIdHint: 'meta-llama/Llama-3.1-8B-Instruct',
  },
  {
    id: 'custom_openai',
    label: 'Custom OpenAI-Compatible',
    provider: 'LOCAL_OPENAI',
    baseUrl: 'http://127.0.0.1:8080/v1',
    isLocal: false,
    apiKeyVaultKey: 'CUSTOM_OPENAI_API_KEY',
    modelIdHint: 'custom-model',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    provider: 'OPENAI',
    baseUrl: 'https://api.openai.com/v1',
    isLocal: false,
    apiKeyVaultKey: 'OPENAI_API_KEY',
    modelIdHint: 'gpt-4o-mini',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    provider: 'ANTHROPIC',
    baseUrl: 'https://api.anthropic.com',
    isLocal: false,
    apiKeyVaultKey: 'ANTHROPIC_API_KEY',
    modelIdHint: 'claude-3-5-sonnet-latest',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    provider: 'OPENROUTER',
    baseUrl: 'https://openrouter.ai/api/v1',
    isLocal: false,
    apiKeyVaultKey: 'OPENROUTER_API_KEY',
    modelIdHint: 'anthropic/claude-3.5-sonnet',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    provider: 'GEMINI',
    isLocal: false,
    apiKeyVaultKey: 'GEMINI_API_KEY',
    modelIdHint: '',
  },
];
