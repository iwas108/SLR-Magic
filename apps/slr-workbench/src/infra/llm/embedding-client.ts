import type { ModelProfile } from '@slr-magic/contracts';
import type { EmbeddingRunnerPort, VaultSessionPort } from '@/application/ports';
import { getDefaultVaultKeyForProvider } from '@/domain/llm/model-profile-policy';
import { err, ok, type Result } from '@/domain/shared/result';
import { isSupportedSecretKey } from '@/domain/vault/vault-policy';
import { fetchWithTimeout, normalizeBaseUrl } from './http-llm-utils';

export class HttpEmbeddingRunner implements EmbeddingRunnerPort {
  private readonly fetchFn: typeof fetch;

  constructor(
    private readonly vaultSession: VaultSessionPort,
    fetchFn?: typeof fetch
  ) {
    this.fetchFn = fetchFn ?? fetch;
  }

  private resolveSecret(profile: ModelProfile): string | undefined {
    const key = profile.apiKeyVaultKey && isSupportedSecretKey(profile.apiKeyVaultKey)
      ? profile.apiKeyVaultKey
      : getDefaultVaultKeyForProvider(profile.provider);
    if (!key || !this.vaultSession.isUnlocked()) return undefined;
    return this.vaultSession.getUnlockedSecrets()?.[key]?.trim() || undefined;
  }

  async embedTexts(input: {
    readonly profile: ModelProfile;
    readonly texts: readonly string[];
    readonly timeoutMs?: number;
  }): Promise<Result<readonly (readonly number[])[]>> {
    const { profile, texts } = input;
    if (texts.length === 0) return ok([]);
    const timeoutMs = input.timeoutMs ?? 25_000;

    try {
      if (profile.provider === 'OLLAMA') {
        const base = normalizeBaseUrl(profile.baseUrl, 'http://127.0.0.1:11434');
        const { response, clearTimer } = await fetchWithTimeout(
          this.fetchFn,
          `${base}/api/embed`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: profile.modelId, input: texts }),
          },
          timeoutMs
        );
        try {
          if (!response.ok) {
            return err('VALIDATION_ERROR', `Ollama /api/embed returned HTTP ${response.status}.`);
          }
          const json = (await response.json()) as { embeddings?: unknown };
          if (!Array.isArray(json.embeddings) || json.embeddings.length !== texts.length) {
            return err('VALIDATION_ERROR', 'Ollama /api/embed returned mismatched embedding count.');
          }
          return ok(json.embeddings as number[][]);
        } finally {
          clearTimer();
        }
      }

      if (profile.provider === 'LOCAL_OPENAI' || profile.provider === 'OPENAI' || profile.provider === 'OPENROUTER') {
        const defaultUrl =
          profile.provider === 'OPENAI'
            ? 'https://api.openai.com/v1'
            : profile.provider === 'OPENROUTER'
              ? 'https://openrouter.ai/api/v1'
              : 'http://127.0.0.1:8080/v1';
        const base = normalizeBaseUrl(profile.baseUrl, defaultUrl);
        const secret = this.resolveSecret(profile);
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (secret) {
          const hdr = profile.customApiKeyHeader?.trim() || 'Authorization';
          headers[hdr] = hdr.toLowerCase() === 'authorization' ? `Bearer ${secret}` : secret;
        }
        const { response, clearTimer } = await fetchWithTimeout(
          this.fetchFn,
          `${base}/embeddings`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({ model: profile.modelId, input: texts }),
          },
          timeoutMs
        );
        try {
          if (!response.ok) {
            return err('VALIDATION_ERROR', `Embeddings endpoint returned HTTP ${response.status}.`);
          }
          const json = (await response.json()) as { data?: Array<{ embedding?: unknown }> };
          if (!Array.isArray(json.data) || json.data.length !== texts.length) {
            return err('VALIDATION_ERROR', 'Embeddings endpoint returned mismatched vector count.');
          }
          const vectors = json.data.map((d) => (Array.isArray(d.embedding) ? (d.embedding as number[]) : []));
          if (vectors.some((v) => v.length === 0)) {
            return err('VALIDATION_ERROR', 'Embeddings endpoint returned empty vectors.');
          }
          return ok(vectors);
        } finally {
          clearTimer();
        }
      }

      return err('VALIDATION_ERROR', `Provider ${profile.provider} does not support embeddings; using TF-IDF.`);
    } catch (e) {
      return err('VALIDATION_ERROR', e instanceof Error ? e.message : String(e));
    }
  }
}
