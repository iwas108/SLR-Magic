import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import {
  getVaultStatus,
  resetVault,
  saveVaultSecret,
  setVaultPassword,
  unlockVault,
} from '../use-cases/vault-use-cases';

describe('M4.1.2 Item 1: Vault Reset Use Cases', () => {
  it('resets the vault when typing RESET, clears stored keys, and allows setting a new password', async () => {
    const container = await createContainer({ dbPath: ':memory:' });

    // 1. Initial vault setup
    const pwd1 = 'first-vault-password-123';
    const initRes = setVaultPassword(container, { newPassword: pwd1 });
    expect(initRes.ok).toBe(true);

    const saveRes = saveVaultSecret(container, {
      key: 'GEMINI_API_KEY',
      value: 'AIzaSyTestSecretKey12345',
    });
    expect(saveRes.ok).toBe(true);

    let status = getVaultStatus(container);
    expect(status.initialized).toBe(true);
    expect(status.unlocked).toBe(true);
    expect(status.secrets.GEMINI_API_KEY.configured).toBe(true);

    // 2. Reject reset without typing 'RESET'
    const badReset = resetVault(container, { confirmation: 'cancel' });
    expect(badReset.ok).toBe(false);
    expect(!badReset.ok && badReset.error).toContain('Type RESET to confirm');

    // Vault remains unchanged
    expect(getVaultStatus(container).initialized).toBe(true);

    // 3. Confirm reset by typing 'RESET'
    const resetRes = resetVault(container, { confirmation: 'RESET' });
    expect(resetRes.ok).toBe(true);

    status = getVaultStatus(container);
    expect(status.initialized).toBe(false);
    expect(status.unlocked).toBe(false);
    expect(status.secrets.GEMINI_API_KEY.configured).toBe(false);

    // Check audit event contains no secrets and no password
    const audits = container.auditEvents.listGlobal();
    const resetAudit = audits.find((a) => a.eventType === 'VAULT_RESET');
    expect(resetAudit).toBeDefined();
    expect(resetAudit?.payloadJson).not.toContain(pwd1);
    expect(resetAudit?.payloadJson).not.toContain('AIzaSy');

    // 4. Old password no longer unlocks
    const oldUnlock = unlockVault(container, { password: pwd1 });
    expect(oldUnlock.ok).toBe(false);
    expect(!oldUnlock.ok && oldUnlock.error).toContain('Vault is not initialized');

    // 5. Set new password as on first use
    const pwd2 = 'second-vault-password-456';
    const newSetRes = setVaultPassword(container, { newPassword: pwd2 });
    expect(newSetRes.ok).toBe(true);

    const newSaveRes = saveVaultSecret(container, {
      key: 'GEMINI_API_KEY',
      value: 'AIzaSyNewSecretKey67890',
    });
    expect(newSaveRes.ok).toBe(true);

    // Lock and unlock with new password
    container.vaultSession.clear();
    expect(getVaultStatus(container).unlocked).toBe(false);

    // Old password still fails
    expect(unlockVault(container, { password: pwd1 }).ok).toBe(false);

    // New password unlocks successfully
    const newUnlock = unlockVault(container, { password: pwd2 });
    expect(newUnlock.ok).toBe(true);

    // Resetting again clears keys and locks vault idempotently
    const resetAgain = resetVault(container, { confirmation: 'RESET' });
    expect(resetAgain.ok).toBe(true);
    expect(getVaultStatus(container).unlocked).toBe(false);
    expect(getVaultStatus(container).initialized).toBe(false);
    expect(getVaultStatus(container).secrets.GEMINI_API_KEY.configured).toBe(false);

    container.close();
  });
});
