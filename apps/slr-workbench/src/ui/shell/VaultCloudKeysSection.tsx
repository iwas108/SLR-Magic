'use client';

import React, { useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type { VaultStatusUiDto } from '@/ui/types';

type CloudKeyName =
  | 'GEMINI_API_KEY'
  | 'OPENAI_API_KEY'
  | 'ANTHROPIC_API_KEY'
  | 'OPENROUTER_API_KEY'
  | 'CUSTOM_OPENAI_API_KEY';

const CLOUD_KEY_FIELDS: ReadonlyArray<{
  readonly key: CloudKeyName;
  readonly inputId: string;
  readonly label: string;
  readonly placeholder: string;
}> = [
  {
    key: 'GEMINI_API_KEY',
    inputId: 'vault-gemini-key',
    label: 'Google Gemini API key',
    placeholder: 'Enter Gemini API key',
  },
  {
    key: 'OPENAI_API_KEY',
    inputId: 'vault-openai-key',
    label: 'OpenAI API key',
    placeholder: 'Enter OpenAI API key',
  },
  {
    key: 'ANTHROPIC_API_KEY',
    inputId: 'vault-anthropic-key',
    label: 'Anthropic API key',
    placeholder: 'Enter Anthropic API key',
  },
  {
    key: 'OPENROUTER_API_KEY',
    inputId: 'vault-openrouter-key',
    label: 'OpenRouter API key',
    placeholder: 'Enter OpenRouter API key',
  },
  {
    key: 'CUSTOM_OPENAI_API_KEY',
    inputId: 'vault-custom-openai-key',
    label: 'Custom OpenAI-compatible API key',
    placeholder: 'Enter custom endpoint bearer or header key',
  },
];

export interface VaultCloudKeysSectionProps {
  readonly vault: VaultStatusUiDto;
  readonly busy: boolean;
  readonly setBusy: (busy: boolean) => void;
  readonly setError: (msg: string | null) => void;
  readonly setMessage: (msg: string | null) => void;
  readonly onVaultUpdated: (next: VaultStatusUiDto) => void;
  readonly onLock: () => Promise<void>;
}

export function VaultCloudKeysSection({
  vault,
  busy,
  setBusy,
  setError,
  setMessage,
  onVaultUpdated,
  onLock,
}: VaultCloudKeysSectionProps): React.ReactElement {
  const [values, setValues] = useState<Record<CloudKeyName, string>>({
    GEMINI_API_KEY: '',
    OPENAI_API_KEY: '',
    ANTHROPIC_API_KEY: '',
    OPENROUTER_API_KEY: '',
    CUSTOM_OPENAI_API_KEY: '',
  });

  const handleSaveCloudKey = async (
    key: CloudKeyName,
    label: string
  ): Promise<void> => {
    const val = values[key].trim();
    if (!val) {
      setError(`Enter a value for ${label} before saving.`);
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SAVE_SECRET',
          key,
          value: val,
        }),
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
      setValues((prev) => ({ ...prev, [key]: '' }));
      setMessage(`${label} encrypted and saved in local vault.`);
    } finally {
      setBusy(false);
    }
  };

  const handleClearCloudKey = async (
    key: CloudKeyName,
    label: string
  ): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SAVE_SECRET', key, value: '' }),
      });
      const data = (await res.json()) as { vault?: VaultStatusUiDto; error?: string };
      if (!res.ok || !data.vault) {
        setError(data.error ?? `Failed to clear ${label}.`);
        return;
      }
      onVaultUpdated(data.vault);
      setValues((prev) => ({ ...prev, [key]: '' }));
      setMessage(`${label} cleared from local vault.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-[var(--border-default)] pt-4">
      <div className="flex items-center justify-between">
        <div>
          <span className="text-sm font-semibold">Cloud LLM Provider Keys</span>
          <p className={themeTokens.classes.helperText}>
            Configure only the cloud providers you intend to call. Local engines require no keys.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onLock()}
          disabled={busy}
          className={themeTokens.classes.buttonSecondary}
        >
          Lock vault
        </button>
      </div>

      <div className="flex flex-col gap-2.5">
        {CLOUD_KEY_FIELDS.map((field) => {
          const info = vault.secrets[field.key];
          return (
            <div key={field.key} className="flex flex-col gap-1">
              <label htmlFor={field.inputId} className={themeTokens.classes.label}>
                {field.label}{' '}
                {info?.configured && (
                  <span className={themeTokens.classes.monoText}>
                    ({info.maskedPreview || 'Configured'})
                  </span>
                )}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id={field.inputId}
                  type="password"
                  value={values[field.key]}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                  }
                  className={themeTokens.classes.input}
                  placeholder={field.placeholder}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveCloudKey(field.key, field.label)}
                  className={themeTokens.classes.buttonSecondary}
                >
                  Save
                </button>
                {info?.configured && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleClearCloudKey(field.key, field.label)}
                    className={themeTokens.classes.buttonSecondary}
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
