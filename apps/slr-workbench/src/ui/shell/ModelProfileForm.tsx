'use client';

import React, { useReducer } from 'react';
import type { LlmBackendKind, ModelProfile } from '@slr-magic/contracts';
import {
  isLocalHostUrl,
  isLocalLlmProvider,
  PROVIDER_PRESETS,
} from '@/domain/llm/model-profile-policy';
import { themeTokens } from '@/ui/theme/tokens';
import {
  buildModelProfileDraftPayload,
  createInitialModelProfileState,
  discoverModelsAtEndpoint,
  modelProfileFormReducer,
  type ModelProfileFormState,
} from './modelProfileFormState';

export interface ModelProfileFormProps {
  readonly initialProfile?: ModelProfile | null;
  readonly busy: boolean;
  readonly onSave: (draft: Record<string, unknown>) => Promise<void>;
  readonly onTestDraft: (draft: Record<string, unknown>) => Promise<void>;
  readonly onCancel: () => void;
}

export function ModelProfileForm({
  initialProfile,
  busy,
  onSave,
  onTestDraft,
  onCancel,
}: ModelProfileFormProps): React.ReactElement {
  const [state, dispatch] = useReducer(
    modelProfileFormReducer,
    initialProfile,
    createInitialModelProfileState
  );
  const patch = (p: Partial<ModelProfileFormState>): void => dispatch({ type: 'PATCH', patch: p });

  const handleDiscover = async (): Promise<void> => {
    patch({ discoverBusy: true, discoverError: null });
    try {
      const outcome = await discoverModelsAtEndpoint({
        provider: state.provider,
        baseUrl: state.baseUrl,
        apiKeyVaultKey: state.apiKeyVaultKey,
        customApiKeyHeader: state.customApiKeyHeader,
      });
      if (!outcome.ok) {
        patch({ discoverError: outcome.error });
        return;
      }
      patch({
        discoveredModels: outcome.models,
        ...(outcome.models.length > 0 && !state.modelId.trim() ? { modelId: outcome.models[0]!.modelId } : {}),
      });
    } catch (err: unknown) {
      patch({ discoverError: err instanceof Error ? err.message : 'Discovery request failed.' });
    } finally {
      patch({ discoverBusy: false });
    }
  };

  const buildPayload = () => buildModelProfileDraftPayload(state, initialProfile?.id);
  const isLocalEndpoint = isLocalLlmProvider(state.provider) && isLocalHostUrl(state.baseUrl);

  return (
    <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[var(--text-primary)]">
          {initialProfile ? `Edit Profile: ${initialProfile.label}` : 'Add Model Profile'}
        </span>
        <span className="text-xs text-[var(--text-secondary)]">
          Choose a preset or configure any OpenAI-compatible endpoint
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {PROVIDER_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => dispatch({ type: 'APPLY_PRESET', preset })}
            className="px-2 py-1 rounded border border-[var(--border-default)] bg-[var(--bg-base)] hover:bg-[var(--bg-subtle)] text-xs font-medium"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label htmlFor="mp-label" className="block font-medium mb-1">Display Name</label>
          <input id="mp-label" type="text" value={state.label} onChange={(e) => patch({ label: e.target.value })} className={themeTokens.classes.input} />
        </div>
        <div>
          <label htmlFor="mp-provider" className="block font-medium mb-1">Provider Backend</label>
          <select id="mp-provider" value={state.provider} onChange={(e) => dispatch({ type: 'SWITCH_PROVIDER', provider: e.target.value as LlmBackendKind })} className={themeTokens.classes.input}>
            <option value="OLLAMA">Ollama (Local)</option>
            <option value="LOCAL_OPENAI">OpenAI-Compatible (Local / Custom)</option>
            <option value="OPENAI">OpenAI</option>
            <option value="ANTHROPIC">Anthropic</option>
            <option value="OPENROUTER">OpenRouter</option>
            <option value="GEMINI">Google Gemini</option>
          </select>
        </div>
        {state.provider !== 'GEMINI' && (
          <div>
            <label htmlFor="mp-base-url" className="block font-medium mb-1">Base URL</label>
            <input id="mp-base-url" type="url" value={state.baseUrl} onChange={(e) => patch({ baseUrl: e.target.value })} className={`${themeTokens.classes.input} font-mono`} placeholder="http://127.0.0.1:11434" />
          </div>
        )}
        <div>
          <label htmlFor="mp-model-id" className="block font-medium mb-1">Model ID</label>
          <div className="flex items-center gap-2">
            <input id="mp-model-id" type="text" value={state.modelId} onChange={(e) => patch({ modelId: e.target.value })} className={`${themeTokens.classes.input} font-mono`} placeholder="e.g. qwen3:8b or gpt-4o-mini" />
            <button type="button" disabled={state.discoverBusy} onClick={() => void handleDiscover()} className={themeTokens.classes.buttonSecondary}>
              {state.discoverBusy ? 'Scanning...' : 'Discover'}
            </button>
          </div>
        </div>
      </div>

      {state.discoverError && (
        <div className="rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-2 text-[var(--status-error-text)]">
          {state.discoverError}
        </div>
      )}
      {state.discoveredModels.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">Discovered models (click to select):</div>
          <div className="flex flex-wrap gap-1.5">
            {state.discoveredModels.map((m) => (
              <button
                key={m.modelId}
                type="button"
                onClick={() => patch({ modelId: m.modelId })}
                className={`px-2 py-0.5 rounded border font-mono text-xs ${state.modelId === m.modelId ? 'border-[var(--primary)] bg-[var(--primary)]/10 font-semibold' : 'border-[var(--border-default)] bg-[var(--bg-base)]'}`}
              >
                {m.modelId}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div>
          <label htmlFor="mp-ctx" className="block font-medium mb-1">Context Window</label>
          <input id="mp-ctx" type="number" min={512} value={state.contextWindowTokens} onChange={(e) => patch({ contextWindowTokens: e.target.value })} className={themeTokens.classes.input} />
        </div>
        <div>
          <label htmlFor="mp-max-out" className="block font-medium mb-1">Max Output Tokens</label>
          <input id="mp-max-out" type="number" min={128} max={131072} value={state.maxOutputTokens} onChange={(e) => patch({ maxOutputTokens: e.target.value })} className={themeTokens.classes.input} />
        </div>
        <div>
          <label htmlFor="mp-temp" className="block font-medium mb-1">Temperature</label>
          <input id="mp-temp" type="number" step="0.1" min={0} max={2} value={state.temperature} onChange={(e) => patch({ temperature: e.target.value })} className={themeTokens.classes.input} />
        </div>
        <div>
          <label htmlFor="mp-peer" className="block font-medium mb-1">Peer Class</label>
          <input id="mp-peer" type="text" value={state.peerClass} onChange={(e) => patch({ peerClass: e.target.value })} className={themeTokens.classes.input} placeholder="Auto from model" />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label htmlFor="mp-vault-key" className="block font-medium mb-1">Vault Key (Optional)</label>
          <select id="mp-vault-key" value={state.apiKeyVaultKey} onChange={(e) => patch({ apiKeyVaultKey: e.target.value })} className={themeTokens.classes.input}>
            <option value="">None (Local / No Auth)</option>
            <option value="OPENAI_API_KEY">OpenAI Vault Key</option>
            <option value="ANTHROPIC_API_KEY">Anthropic Vault Key</option>
            <option value="OPENROUTER_API_KEY">OpenRouter Vault Key</option>
            <option value="GEMINI_API_KEY">Gemini Vault Key</option>
            <option value="CUSTOM_OPENAI_API_KEY">Custom Endpoint Vault Key</option>
          </select>
        </div>
        <div>
          <label htmlFor="mp-header" className="block font-medium mb-1">Custom Auth Header</label>
          <input id="mp-header" type="text" value={state.customApiKeyHeader} onChange={(e) => patch({ customApiKeyHeader: e.target.value })} className={themeTokens.classes.input} placeholder="Bearer default (or api-key)" />
        </div>
        <div className="flex items-end pb-1.5">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={state.supportsVision} onChange={(e) => patch({ supportsVision: e.target.checked })} />
            <span>Supports Vision Pages</span>
          </label>
        </div>
      </div>

      {!isLocalEndpoint && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="mp-in-price" className="block font-medium mb-1">Input USD / 1M tokens</label>
            <input id="mp-in-price" type="number" step="0.01" min={0} value={state.inputUsdPerMtok} onChange={(e) => patch({ inputUsdPerMtok: e.target.value })} className={themeTokens.classes.input} />
          </div>
          <div>
            <label htmlFor="mp-out-price" className="block font-medium mb-1">Output USD / 1M tokens</label>
            <input id="mp-out-price" type="number" step="0.01" min={0} value={state.outputUsdPerMtok} onChange={(e) => patch({ outputUsdPerMtok: e.target.value })} className={themeTokens.classes.input} />
          </div>
        </div>
      )}

      {state.provider === 'OLLAMA' && (
        <div>
          <label htmlFor="mp-keep-alive" className="block font-medium mb-1">Ollama Keep-Alive (Optional)</label>
          <input id="mp-keep-alive" type="text" value={state.keepAlive} onChange={(e) => patch({ keepAlive: e.target.value })} className={themeTokens.classes.input} placeholder="e.g. 10m" />
        </div>
      )}

      <div>
        <label htmlFor="mp-notes" className="block font-medium mb-1">Notes (Optional)</label>
        <input id="mp-notes" type="text" value={state.notes} onChange={(e) => patch({ notes: e.target.value })} className={themeTokens.classes.input} placeholder="Hardware host, quantization, or benchmark notes" />
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className={themeTokens.classes.buttonSecondary}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void onTestDraft(buildPayload())} className={themeTokens.classes.buttonSecondary}>Test Draft</button>
        <button type="button" disabled={busy} onClick={() => void onSave(buildPayload())} className={themeTokens.classes.buttonPrimary}>
          {busy ? 'Saving...' : 'Save Profile'}
        </button>
      </div>
    </div>
  );
}
