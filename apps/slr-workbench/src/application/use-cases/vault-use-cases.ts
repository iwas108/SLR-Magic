import { generateUlid } from '@/domain/shared/ulid';
import type { ValidationResult } from '@/domain/project/project';
import {
  summarizeSecrets,
  validateVaultPassword,
  type VaultSecretKey,
  type VaultSecretsMap,
} from '@/domain/vault/vault-policy';
import type {
  AuditEventRepositoryPort,
  ClockPort,
  VaultCryptoPort,
  VaultRepositoryPort,
  VaultSessionPort,
} from '../ports';

export interface VaultUseCaseDeps {
  readonly clock: ClockPort;
  readonly vaultRepo: VaultRepositoryPort;
  readonly vaultCrypto: VaultCryptoPort;
  readonly vaultSession: VaultSessionPort;
  readonly auditEvents: AuditEventRepositoryPort;
}

export interface VaultStatusDto {
  readonly initialized: boolean;
  readonly unlocked: boolean;
  readonly webUnlocked?: boolean;
  readonly workerUnlocked?: boolean;
  readonly updatedAt: string | null;
  readonly secrets: Record<
    VaultSecretKey,
    { readonly configured: boolean; readonly maskedPreview: string }
  >;
}

export function getVaultStatus(deps: VaultUseCaseDeps): VaultStatusDto {
  const row = deps.vaultRepo.getRow();
  const unlockedSecrets = deps.vaultSession.getUnlockedSecrets();
  const webUnlocked = row !== null && deps.vaultSession.isUnlocked();
  return {
    initialized: row !== null,
    unlocked: webUnlocked,
    webUnlocked,
    updatedAt: row?.updatedAt ?? null,
    secrets: summarizeSecrets(unlockedSecrets ?? {}),
  };
}

export function setVaultPassword(
  deps: VaultUseCaseDeps,
  input: {
    readonly currentPassword?: string;
    readonly newPassword: string;
  }
): ValidationResult<VaultStatusDto> {
  const passwordCheck = validateVaultPassword(input.newPassword);
  if (!passwordCheck.ok) {
    return passwordCheck;
  }

  const existingRow = deps.vaultRepo.getRow();
  let secretsToPreserve: VaultSecretsMap = {};

  if (existingRow) {
    const currentPwd =
      input.currentPassword ?? deps.vaultSession.getSessionPassword() ?? '';
    const unlocked = deps.vaultCrypto.unlockSecrets(currentPwd, existingRow);
    if (!unlocked.ok) {
      return {
        ok: false,
        error:
          'Current vault password is required or incorrect to change the vault password.',
      };
    }
    secretsToPreserve = unlocked.secrets;
  }

  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const newRow = deps.vaultCrypto.initializeVault(
    passwordCheck.value,
    secretsToPreserve,
    nowIso
  );
  deps.vaultRepo.saveRow(newRow);
  deps.vaultSession.setUnlocked(passwordCheck.value, secretsToPreserve);

  deps.auditEvents.insertGlobal({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: existingRow ? 'VAULT_PASSWORD_CHANGED' : 'VAULT_INITIALIZED',
    entityType: 'vault',
    entityId: newRow.id,
    payloadJson: JSON.stringify({ kdfIterations: newRow.kdfIterations }),
    createdAt: nowIso,
  });

  return { ok: true, value: getVaultStatus(deps) };
}

export function unlockVault(
  deps: VaultUseCaseDeps,
  input: { readonly password: string }
): ValidationResult<VaultStatusDto> {
  const row = deps.vaultRepo.getRow();
  if (!row) {
    return {
      ok: false,
      error: 'Vault is not initialized yet. Set a vault password first.',
    };
  }
  const unlocked = deps.vaultCrypto.unlockSecrets(input.password, row);
  if (!unlocked.ok) {
    return unlocked;
  }
  deps.vaultSession.setUnlocked(input.password, unlocked.secrets);
  return { ok: true, value: getVaultStatus(deps) };
}

export function lockVault(deps: VaultUseCaseDeps): VaultStatusDto {
  deps.vaultSession.clear();
  return getVaultStatus(deps);
}

export function saveVaultSecret(
  deps: VaultUseCaseDeps,
  input: {
    readonly key: VaultSecretKey;
    readonly value: string;
    readonly password?: string;
  }
): ValidationResult<VaultStatusDto> {
  const row = deps.vaultRepo.getRow();
  if (!row) {
    return {
      ok: false,
      error: 'Vault is not initialized. Set a vault password before saving keys.',
    };
  }
  const password = input.password ?? deps.vaultSession.getSessionPassword();
  if (!password) {
    return {
      ok: false,
      error: 'Vault is locked. Unlock the vault with your password first.',
    };
  }

  const unlocked = deps.vaultCrypto.unlockSecrets(password, row);
  if (!unlocked.ok) {
    return unlocked;
  }

  const nextSecrets: VaultSecretsMap = {
    ...unlocked.secrets,
    [input.key]: input.value.trim(),
  };

  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const encrypted = deps.vaultCrypto.encryptSecretsWithPassword(
    password,
    row,
    nextSecrets,
    nowIso
  );
  if (!encrypted.ok) {
    return encrypted;
  }

  deps.vaultRepo.saveRow(encrypted.updatedRow);
  deps.vaultSession.setUnlocked(password, nextSecrets);

  deps.auditEvents.insertGlobal({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'VAULT_SECRET_UPDATED',
    entityType: 'vault',
    entityId: row.id,
    payloadJson: JSON.stringify({
      secretKey: input.key,
      configured: input.value.trim().length > 0,
    }),
    createdAt: nowIso,
  });

  return { ok: true, value: getVaultStatus(deps) };
}

export function resetVault(
  deps: VaultUseCaseDeps,
  input: { readonly confirmation: string }
): ValidationResult<VaultStatusDto> {
  if (input.confirmation !== 'RESET') {
    return {
      ok: false,
      error: 'Type RESET to confirm vault reset.',
    };
  }

  const existingRow = deps.vaultRepo.getRow();
  deps.vaultRepo.deleteRow();
  deps.vaultSession.clear();

  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  deps.auditEvents.insertGlobal({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'VAULT_RESET',
    entityType: 'vault',
    entityId: existingRow?.id ?? 'default',
    payloadJson: JSON.stringify({ resetAt: nowIso }),
    createdAt: nowIso,
  });

  return { ok: true, value: getVaultStatus(deps) };
}
