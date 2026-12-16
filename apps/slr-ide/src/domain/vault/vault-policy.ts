import type { ValidationResult } from '../project/project';

export const VAULT_SECRET_KEYS = [
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'OPENROUTER_API_KEY',
  'CUSTOM_OPENAI_API_KEY',
  'UNPAYWALL_EMAIL',
  'OPENCITATIONS_TOKEN',
  'SEMANTIC_SCHOLAR_API_KEY',
] as const;
export type VaultSecretKey = (typeof VAULT_SECRET_KEYS)[number];

export type VaultSecretsMap = Partial<Record<VaultSecretKey, string>>;

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 256;

export function validateVaultPassword(password: string): ValidationResult<string> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `Vault password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `Vault password must be at most ${MAX_PASSWORD_LENGTH} characters.`,
    };
  }
  return { ok: true, value: password };
}

export function isSupportedSecretKey(key: string): key is VaultSecretKey {
  return (VAULT_SECRET_KEYS as readonly string[]).includes(key);
}

export function maskSecretValue(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.length < 8) {
    return '••••••••';
  }
  return `••••••••${trimmed.slice(-4)}`;
}

export function summarizeSecrets(
  secrets: VaultSecretsMap
): Record<VaultSecretKey, { configured: boolean; maskedPreview: string }> {
  const out = {} as Record<VaultSecretKey, { configured: boolean; maskedPreview: string }>;
  for (const key of VAULT_SECRET_KEYS) {
    const raw = secrets[key] ?? '';
    out[key] = {
      configured: raw.trim().length > 0,
      maskedPreview: maskSecretValue(raw),
    };
  }
  return out;
}
