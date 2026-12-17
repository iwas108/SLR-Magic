'use client';

import React, { useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type { VaultStatusUiDto } from '@/ui/types';

export interface VaultResetSectionProps {
  readonly busy: boolean;
  readonly setBusy: (busy: boolean) => void;
  readonly setError: (err: string | null) => void;
  readonly setMessage: (msg: string | null) => void;
  readonly onVaultUpdated: (next: VaultStatusUiDto) => void;
}

export function VaultResetSection({
  busy,
  setBusy,
  setError,
  setMessage,
  onVaultUpdated,
}: VaultResetSectionProps): React.ReactElement {
  const [resetConfirm, setResetConfirm] = useState('');

  const handleReset = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (resetConfirm !== 'RESET') {
      setError('Type RESET to confirm vault reset.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RESET', confirmation: resetConfirm }),
      });
      const data = (await res.json()) as { vault?: VaultStatusUiDto; error?: string };
      if (!res.ok || !data.vault) {
        setError(data.error ?? 'Failed to reset vault.');
        return;
      }
      onVaultUpdated(data.vault);
      setResetConfirm('');
      setMessage('Vault has been reset. All stored keys were deleted. You can now set a new password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleReset} className="flex flex-col gap-3 border-t border-[var(--border-default)] pt-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-[var(--status-exclude-fg)]">
          Reset vault
        </h3>
        <p className="text-xs text-[var(--text-secondary)]">
          Use this if you forgot the vault password. All stored keys are deleted; you will enter them again.
        </p>
      </div>
      <div>
        <label htmlFor="vault-reset-confirm" className={themeTokens.classes.label}>
          Type RESET to confirm
        </label>
        <input
          id="vault-reset-confirm"
          type="text"
          value={resetConfirm}
          onChange={(e) => setResetConfirm(e.target.value)}
          className={themeTokens.classes.input}
          placeholder="RESET"
          required
        />
      </div>
      <button
        type="submit"
        disabled={busy || resetConfirm !== 'RESET'}
        className={themeTokens.classes.buttonSecondary}
      >
        Reset vault
      </button>
    </form>
  );
}
