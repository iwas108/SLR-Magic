import crypto from 'node:crypto';
import type { VaultCryptoPort, VaultStorageRow } from '@/application/ports';
import type { VaultSecretsMap } from '@/domain/vault/vault-policy';

const KDF_ITERATIONS = 210_000;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const VERIFIER_PLAINTEXT = 'SLR_WORKBENCH_V2_VAULT_VERIFIER';

function deriveKey(
  password: string,
  saltHex: string,
  iterations: number
): Buffer {
  return crypto.pbkdf2Sync(
    password,
    Buffer.from(saltHex, 'hex'),
    iterations,
    KEY_BYTES,
    'sha256'
  );
}

function encryptAesGcm(
  key: Buffer,
  plaintext: string
): {
  readonly ivHex: string;
  readonly ciphertextHex: string;
  readonly authTagHex: string;
} {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return {
    ivHex: iv.toString('hex'),
    ciphertextHex: encrypted.toString('hex'),
    authTagHex: authTag.toString('hex'),
  };
}

function decryptAesGcm(
  key: Buffer,
  ivHex: string,
  ciphertextHex: string,
  authTagHex: string
): string {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export class AesGcmVaultCrypto implements VaultCryptoPort {
  initializeVault(
    password: string,
    initialSecrets: VaultSecretsMap,
    nowIso: string
  ): VaultStorageRow {
    const saltHex = crypto.randomBytes(SALT_BYTES).toString('hex');
    const key = deriveKey(password, saltHex, KDF_ITERATIONS);
    try {
      const verifier = encryptAesGcm(key, VERIFIER_PLAINTEXT);
      const secretsEnc = encryptAesGcm(key, JSON.stringify(initialSecrets));
      return {
        id: 'default',
        kdfSaltHex: saltHex,
        kdfIterations: KDF_ITERATIONS,
        verifierIvHex: verifier.ivHex,
        verifierCiphertextHex: verifier.ciphertextHex,
        verifierAuthTagHex: verifier.authTagHex,
        secretsIvHex: secretsEnc.ivHex,
        secretsCiphertextHex: secretsEnc.ciphertextHex,
        secretsAuthTagHex: secretsEnc.authTagHex,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    } finally {
      key.fill(0);
    }
  }

  unlockSecrets(
    password: string,
    row: VaultStorageRow
  ):
    | { readonly ok: true; readonly secrets: VaultSecretsMap }
    | { readonly ok: false; readonly error: string } {
    if (!password) {
      return { ok: false, error: 'Vault password is required.' };
    }
    const key = deriveKey(password, row.kdfSaltHex, row.kdfIterations);
    try {
      const verifierText = decryptAesGcm(
        key,
        row.verifierIvHex,
        row.verifierCiphertextHex,
        row.verifierAuthTagHex
      );
      if (verifierText !== VERIFIER_PLAINTEXT) {
        return { ok: false, error: 'Invalid vault password.' };
      }
      const secretsJson = decryptAesGcm(
        key,
        row.secretsIvHex,
        row.secretsCiphertextHex,
        row.secretsAuthTagHex
      );
      const parsed = JSON.parse(secretsJson) as VaultSecretsMap;
      return { ok: true, secrets: parsed };
    } catch {
      return {
        ok: false,
        error: 'Invalid vault password or corrupted ciphertext.',
      };
    } finally {
      key.fill(0);
    }
  }

  encryptSecretsWithPassword(
    password: string,
    row: VaultStorageRow,
    secrets: VaultSecretsMap,
    nowIso: string
  ):
    | { readonly ok: true; readonly updatedRow: VaultStorageRow }
    | { readonly ok: false; readonly error: string } {
    const check = this.unlockSecrets(password, row);
    if (!check.ok) {
      return check;
    }
    const key = deriveKey(password, row.kdfSaltHex, row.kdfIterations);
    try {
      const secretsEnc = encryptAesGcm(key, JSON.stringify(secrets));
      return {
        ok: true,
        updatedRow: {
          ...row,
          secretsIvHex: secretsEnc.ivHex,
          secretsCiphertextHex: secretsEnc.ciphertextHex,
          secretsAuthTagHex: secretsEnc.authTagHex,
          updatedAt: nowIso,
        },
      };
    } finally {
      key.fill(0);
    }
  }
}
