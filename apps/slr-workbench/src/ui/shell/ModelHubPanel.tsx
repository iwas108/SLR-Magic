'use client';

import React, { useState } from 'react';
import {
  formatProviderDisplayLabel,
  isLocalHostUrl,
  isLocalLlmProvider,
} from '@/domain/llm/model-profile-policy';
import { themeTokens } from '@/ui/theme/tokens';
import { ModelProfileForm } from './ModelProfileForm';
import { ModelProfileTestCard } from './ModelProfileTestCard';
import { useModelHub } from './useModelHub';

export function ModelHubPanel(): React.ReactElement {
  const {
    profiles,
    loading,
    busy,
    error,
    message,
    showForm,
    editingProfile,
    selectedTestId,
    draftTestResult,
    setSelectedTestId,
    openCreateForm,
    openEditForm,
    closeForm,
    handleSaveProfile,
    handleTestDraft,
    handleDeleteProfile,
  } = useModelHub();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="p-4 text-xs text-[var(--text-secondary)]">
        Loading configured model profiles...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Providers &amp; Model Profiles
          </h3>
          <p className="text-[var(--text-secondary)]">
            Configure local engines (Ollama, llama-server, LM Studio, vLLM) and cloud vendors (OpenAI, Anthropic, OpenRouter, Gemini).
          </p>
        </div>
        <button type="button" onClick={openCreateForm} className={themeTokens.classes.buttonPrimary}>
          Add Model Profile
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-3 text-[var(--status-error-text)]">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded border border-[var(--status-include-border)] bg-[var(--status-include-bg)]/20 p-3 text-[var(--status-include-fg)]">
          {message}
        </div>
      )}

      {showForm && (
        <ModelProfileForm
          key={editingProfile?.id ?? 'new'}
          initialProfile={editingProfile}
          busy={busy}
          onSave={handleSaveProfile}
          onTestDraft={handleTestDraft}
          onCancel={closeForm}
        />
      )}

      {profiles.length === 0 ? (
        <div className="rounded border border-dashed border-[var(--border-default)] p-5 text-center text-[var(--text-secondary)]">
          No custom or local model profiles configured yet. Click &ldquo;Add Model Profile&rdquo; to connect Ollama, llama-server, LM Studio, vLLM, or a cloud provider.
        </div>
      ) : (
        <div className="overflow-x-auto rounded border border-[var(--border-default)]">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-medium">
                <th className="p-2">Profile</th>
                <th className="p-2">Provider</th>
                <th className="p-2">Model ID</th>
                <th className="p-2">Endpoint</th>
                <th className="p-2">Cost</th>
                <th className="p-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {profiles.map((p) => {
                const isLocal = isLocalLlmProvider(p.provider) && isLocalHostUrl(p.baseUrl);
                return (
                  <tr key={p.id} className="hover:bg-[var(--bg-subtle)]">
                    <td className="p-2 font-medium text-[var(--text-primary)]">{p.label}</td>
                    <td className="p-2">{formatProviderDisplayLabel(p.provider, p.localFlavor)}</td>
                    <td className="p-2 font-mono">{p.modelId}</td>
                    <td className="p-2 font-mono text-xs text-[var(--text-secondary)]">
                      {p.baseUrl ?? 'Default Cloud API'}
                    </td>
                    <td className="p-2">
                      {isLocal ? (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--status-include-bg)]/20 text-[var(--status-include-fg)] border border-[var(--status-include-border)]">
                          $0 (Local)
                        </span>
                      ) : (
                        <span className="font-mono text-xs">
                          ${p.inputUsdPerMtok} / ${p.outputUsdPerMtok}
                        </span>
                      )}
                    </td>
                    <td className="p-2 text-right space-x-1">
                      <button type="button" onClick={() => setSelectedTestId(p.id)} className="px-2 py-0.5 rounded border border-[var(--border-default)] hover:bg-[var(--bg-subtle)]">
                        Select
                      </button>
                      <button type="button" onClick={() => openEditForm(p)} className="px-2 py-0.5 rounded border border-[var(--border-default)] hover:bg-[var(--bg-subtle)]">
                        Edit
                      </button>
                      {confirmDeleteId === p.id ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              void handleDeleteProfile(p.id);
                            }}
                            className="px-2 py-0.5 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] font-semibold"
                          >
                            Confirm?
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-0.5 rounded border border-[var(--border-default)] hover:bg-[var(--bg-subtle)]"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(p.id)}
                          className="px-2 py-0.5 rounded border border-[var(--status-error-border)] text-[var(--status-error-text)] hover:bg-[var(--status-error-bg)]"
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ModelProfileTestCard
        profiles={profiles}
        selectedProfileId={selectedTestId}
        onSelectProfileId={setSelectedTestId}
        externalResult={draftTestResult}
      />
    </div>
  );
}
