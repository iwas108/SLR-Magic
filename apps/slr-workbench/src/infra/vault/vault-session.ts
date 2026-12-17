import type { VaultSessionPort } from '@/application/ports';
import type { VaultSecretsMap } from '@/domain/vault/vault-policy';

export class InMemoryVaultSession implements VaultSessionPort {
  private unlocked = false;
  private password: string | null = null;
  private secrets: VaultSecretsMap | null = null;

  isUnlocked(): boolean {
    return this.unlocked;
  }

  getUnlockedSecrets(): VaultSecretsMap | null {
    return this.secrets ? { ...this.secrets } : null;
  }

  getSessionPassword(): string | null {
    return this.password;
  }

  setUnlocked(password: string, secrets: VaultSecretsMap): void {
    this.unlocked = true;
    this.password = password;
    this.secrets = { ...secrets };
  }

  clear(): void {
    this.unlocked = false;
    this.password = null;
    this.secrets = null;
  }
}
