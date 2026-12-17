'use client';

import React, { useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type { VaultStatusUiDto } from '@/ui/types';

interface VaultOptionalCitationKeysSectionProps {
  readonly vault: VaultStatusUiDto;
  readonly busy: boolean;
  readonly setBusy: (busy: boolean) => void;
  readonly setError: (error: string | null) => void;
  readonly setMessage: (msg: string | null) => void;
  readonly onVaultUpdated: (next: VaultStatusUiDto) => void;
}

export function VaultOptionalCitationKeysSection({
  vault,
  busy,
  setBusy,
  setError,
  setMessage,
  onVaultUpdated,
}: VaultOptionalCitationKeysSectionProps): React.ReactElement {
  const [openCitationsToken, setOpenCitationsToken] = useState('');
  const [s2ApiKey, setS2ApiKey] = useState('');

  const saveOptionalKey = async (
    key: 'OPENCITATIONS_TOKEN' | 'SEMANTIC_SCHOLAR_API_KEY',
    value: string,
    label: string,
    clearInput: () => void
  ): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SAVE_SECRET', key, value }),
      });
      const data = (await res.json()) as {
        vault?: VaultStatusUiDto;
        error?: string;
      };
      if (!res.ok || !data.vault) {
        setError(data.error ?? `Failed to save ${label}.`);
        return;
      }
      onVaultUpdated(data.vault);
      clearInput();
      setMessage(
        value.trim()
          ? `${label} encrypted and saved in local vault.`
          : `${label} cleared from local vault.`
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-[var(--border-default)] pt-4">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold">
          Optional Citation API Keys (Second-Source Snowballing)
        </span>
        <span className={themeTokens.classes.helperText}>
          OpenCitations Index v2 and Semantic Scholar Graph API work unauthenticated by default. Add optional keys here for higher rate limits.
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="vault-opencitations-token" className={themeTokens.classes.label}>
          OpenCitations access token (optional){' '}
          {vault.secrets.OPENCITATIONS_TOKEN?.configured && (
            <span className={themeTokens.classes.monoText}>
              ({vault.secrets.OPENCITATIONS_TOKEN.maskedPreview})
            </span>
          )}
        </label>
        <div className="flex gap-2">
          <input
            id="vault-opencitations-token"
            type="password"
            value={openCitationsToken}
            onChange={(e) => setOpenCitationsToken(e.target.value)}
            className={`${themeTokens.classes.input} flex-1`}
            placeholder="Enter OpenCitations token (optional)"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void saveOptionalKey(
                'OPENCITATIONS_TOKEN',
                openCitationsToken,
                'OpenCitations token',
                () => setOpenCitationsToken('')
              )
            }
            className={themeTokens.classes.buttonSecondary}
          >
            Save
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="vault-s2-key" className={themeTokens.classes.label}>
          Semantic Scholar API key (optional){' '}
          {vault.secrets.SEMANTIC_SCHOLAR_API_KEY?.configured && (
            <span className={themeTokens.classes.monoText}>
              ({vault.secrets.SEMANTIC_SCHOLAR_API_KEY.maskedPreview})
            </span>
          )}
        </label>
        <div className="flex gap-2">
          <input
            id="vault-s2-key"
            type="password"
            value={s2ApiKey}
            onChange={(e) => setS2ApiKey(e.target.value)}
            className={`${themeTokens.classes.input} flex-1`}
            placeholder="Enter Semantic Scholar API key (optional)"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void saveOptionalKey(
                'SEMANTIC_SCHOLAR_API_KEY',
                s2ApiKey,
                'Semantic Scholar API key',
                () => setS2ApiKey('')
              )
            }
            className={themeTokens.classes.buttonSecondary}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
