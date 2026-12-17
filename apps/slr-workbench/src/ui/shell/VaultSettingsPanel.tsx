'use client';

import React, { useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import type { VaultStatusUiDto } from '@/ui/types';

import { VaultCloudKeysSection } from './VaultCloudKeysSection';
import { VaultOptionalCitationKeysSection } from './VaultOptionalCitationKeysSection';
import { VaultResetSection } from './VaultResetSection';

export interface VaultSettingsPanelProps {
  readonly vault: VaultStatusUiDto;
  readonly onVaultUpdated: (next: VaultStatusUiDto) => void;
}

export function VaultSettingsPanel({
  vault,
  onVaultUpdated,
}: VaultSettingsPanelProps): React.ReactElement {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSetPassword = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SET_PASSWORD',
          currentPassword: currentPassword || undefined,
          newPassword,
        }),
      });
      const data = (await res.json()) as {
        vault?: VaultStatusUiDto;
        error?: string;
      };
      if (!res.ok || !data.vault) {
        setError(data.error ?? 'Failed to set vault password.');
        return;
      }
      onVaultUpdated(data.vault);
      setCurrentPassword('');
      setNewPassword('');
      setMessage('Vault password saved and unlocked for this session.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'UNLOCK', password: unlockPassword }),
      });
      const data = (await res.json()) as {
        vault?: VaultStatusUiDto;
        error?: string;
      };
      if (!res.ok || !data.vault) {
        setError(data.error ?? 'Failed to unlock vault.');
        return;
      }
      onVaultUpdated(data.vault);
      setUnlockPassword('');
      setMessage('Vault unlocked.');
    } finally {
      setBusy(false);
    }
  };

  const handleLock = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'LOCK' }),
      });
      const data = (await res.json()) as { vault?: VaultStatusUiDto };
      if (data.vault) {
        onVaultUpdated(data.vault);
        setMessage('Vault locked.');
      }
    } finally {
      setBusy(false);
    }
  };

  const canEditSecrets = vault.webUnlocked ?? vault.unlocked;
  const splitBrainLocked = Boolean(vault.initialized && !canEditSecrets && vault.workerUnlocked);

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded border border-[var(--status-include-border)] bg-[var(--status-include-bg)]/15 p-3 text-xs text-[var(--text-secondary)]">
        <strong className="text-[var(--text-primary)]">Local-First Mode:</strong> Local models (Ollama, llama-server, LM Studio, vLLM) run with zero API keys. Unlock the vault only when storing cloud provider or citation keys.
      </div>

      <div className="flex items-center justify-between p-4 border border-[var(--border-default)] rounded bg-[var(--bg-subtle)]">
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">Local Encrypted Vault</span>
          <span className={themeTokens.classes.helperText}>
            AES-256-GCM (PBKDF2-HMAC-SHA256). Password is never written to disk.
          </span>
        </div>
        <StatusBadge
          status={!vault.initialized ? 'needs_review' : canEditSecrets ? 'include' : splitBrainLocked ? 'needs_review' : 'neutral'}
          label={!vault.initialized ? 'Not initialized' : canEditSecrets ? 'Unlocked' : splitBrainLocked ? 'Worker Unlocked (Web Locked)' : 'Locked'}
        />
      </div>

      {splitBrainLocked && (
        <div role="status" className="p-3 text-xs rounded border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300">
          The background worker still holds keys in memory, but this web server session is locked after a restart. Enter your vault password below to view or edit keys.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-3 text-sm rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)]"
        >
          {error}
        </div>
      )}
      {message && (
        <div
          role="status"
          className="p-3 text-sm rounded border border-[var(--status-include-border)] bg-[var(--status-include-bg)] text-[var(--status-include-text)]"
        >
          {message}
        </div>
      )}

      {vault.initialized && !canEditSecrets && (
        <form onSubmit={handleUnlock} className="flex flex-col gap-3">
          <div>
            <label htmlFor="vault-unlock-password" className={themeTokens.classes.label}>
              Unlock vault password
            </label>
            <input
              id="vault-unlock-password"
              type="password"
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              className={themeTokens.classes.input}
              placeholder="Enter vault password"
              required
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className={themeTokens.classes.buttonPrimary}
          >
            Unlock vault
          </button>
        </form>
      )}

      {canEditSecrets && (
        <VaultCloudKeysSection
          vault={vault}
          busy={busy}
          setBusy={setBusy}
          setError={setError}
          setMessage={setMessage}
          onVaultUpdated={onVaultUpdated}
          onLock={handleLock}
        />
      )}

      {canEditSecrets && (
        <VaultOptionalCitationKeysSection vault={vault} busy={busy} setBusy={setBusy} setError={setError} setMessage={setMessage} onVaultUpdated={onVaultUpdated} />
      )}

      <form onSubmit={handleSetPassword} className="flex flex-col gap-3 border-t border-[var(--border-default)] pt-4">
        <h3 className="text-sm font-semibold">
          {vault.initialized ? 'Change vault password' : 'Set vault password'}
        </h3>
        {vault.initialized && !canEditSecrets && (
          <div>
            <label htmlFor="vault-current-password" className={themeTokens.classes.label}>
              Current vault password
            </label>
            <input id="vault-current-password" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={themeTokens.classes.input} required />
          </div>
        )}
        <div>
          <label htmlFor="vault-new-password" className={themeTokens.classes.label}>
            {vault.initialized ? 'New vault password (min 8 chars)' : 'Vault password (min 8 chars)'}
          </label>
          <input id="vault-new-password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={themeTokens.classes.input} placeholder="Minimum 8 characters" required />
        </div>
        <button type="submit" disabled={busy} className={themeTokens.classes.buttonPrimary}>
          {vault.initialized ? 'Update vault password' : 'Set vault password'}
        </button>
      </form>

      {vault.initialized && (
        <VaultResetSection busy={busy} setBusy={setBusy} setError={setError} setMessage={setMessage} onVaultUpdated={onVaultUpdated} />
      )}
    </div>
  );
}
