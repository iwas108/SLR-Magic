'use client';

import React from 'react';
import { ConfirmDialog } from '@/ui/primitives/ConfirmDialog';
import { themeTokens } from '@/ui/theme/tokens';
import { ConnectionTestsHistory } from './ConnectionTestsHistory';
import { ModelHubPanel } from './ModelHubPanel';
import { ModelSpecEditorDialog } from './ModelSpecEditorDialog';
import { useModelsSettings } from './useModelsSettings';

export function ModelsSettingsPanel(): React.ReactElement {
  const m = useModelsSettings();

  if (m.subTab === 'hub') {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 border-b border-[var(--border-default)] pb-2">
          <button type="button" onClick={() => m.setSubTab('hub')} className={themeTokens.classes.buttonPrimary}>Providers &amp; Models (Local &amp; Cloud)</button>
          <button type="button" onClick={() => m.setSubTab('gemini')} className={themeTokens.classes.buttonSecondary}>Gemini Registry &amp; Pricing</button>
        </div>
        <ModelHubPanel />
      </div>
    );
  }
  if (m.loading) {
    return <div className="p-4 text-xs text-[var(--text-secondary)]">Loading model specifications and pricing...</div>;
  }
  const allModelIds = Array.from(new Set([...m.apiModels.map((a) => a.modelId), ...m.specs.map((s) => s.modelId)]));

  return (
    <div className="flex flex-col gap-5 text-xs">
      <div className="flex items-center gap-2 border-b border-[var(--border-default)] pb-2">
        <button type="button" onClick={() => m.setSubTab('hub')} className={themeTokens.classes.buttonSecondary}>Providers &amp; Models (Local &amp; Cloud)</button>
        <button type="button" onClick={() => m.setSubTab('gemini')} className={themeTokens.classes.buttonPrimary}>Gemini Registry &amp; Pricing</button>
      </div>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Gemini Models &amp; Pricing</h3>
          <p className="text-[var(--text-secondary)]">Configurations loaded from Google snapshot and local spec registry.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <span className="text-xs text-[var(--text-secondary)]">Tier:</span>
            <select value={m.testTier} onChange={(e) => m.setTestTier(e.target.value as 'standard' | 'flex')} className="rounded border border-[var(--border-default)] bg-[var(--bg-base)] px-2 py-1 text-xs">
              <option value="standard">Standard</option>
              <option value="flex">Flex</option>
            </select>
          </div>
          <button type="button" disabled={m.refreshBusy || !m.workerOnline} onClick={() => void m.handleRefreshModels()} className={themeTokens.classes.buttonSecondary}>
            {m.refreshBusy ? 'Refreshing...' : !m.workerOnline ? 'Start the worker first' : 'Refresh models from Google'}
          </button>
          <button type="button" disabled={m.testBusy || !m.workerOnline} onClick={() => m.setConfirmOpen(true)} className={themeTokens.classes.buttonSecondary}>
            {m.testBusy ? 'Testing connection...' : !m.workerOnline ? 'Start the worker first' : `Test ${m.selectedModelId} (${m.testTier})`}
          </button>
        </div>
      </div>

      {m.testTier === 'flex' && (
        <div className="px-3 py-1.5 rounded bg-blue-500/10 border border-blue-500/30 text-blue-600 text-xs">
          Flex tier: may take minutes (15-minute timeout enabled).
        </div>
      )}

      {m.testResult && (
        <div
          className={`p-3 rounded border text-xs leading-relaxed ${
            m.testResult.ok
              ? 'border-[var(--status-include-border)] bg-[var(--status-include-bg)]/20 text-[var(--status-include-fg)]'
              : 'border-[var(--status-exclude-border)] bg-[var(--status-exclude-bg)]/20 text-[var(--status-exclude-fg)]'
          }`}
        >
          <div className="font-semibold">
            {m.testResult.ok ? 'Connection Verified' : `Connection Test Failed (Stage: ${m.testResult.stage ?? 'unknown'})`}
          </div>
          <div>{m.testResult.message}</div>
        </div>
      )}

      <div className="overflow-x-auto rounded border border-[var(--border-default)]">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-medium">
              <th className="p-2">Model ID</th>
              <th className="p-2">Thinking Mode</th>
              <th className="p-2">Supported Methods</th>
              <th className="p-2">Pricing</th>
              <th className="p-2">Status</th>
              <th className="p-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {allModelIds.map((mId) => {
              const spec = m.specs.find((s) => s.modelId === mId);
              const apiModel = m.apiModels.find((a) => a.modelId === mId);
              const modelPrices = m.prices.filter((p) => p.modelId === mId);
              const stdPrices = modelPrices.filter((p) => p.tier === 'standard');
              const flexPrices = modelPrices.filter((p) => p.tier === 'flex');
              const batchPrices = modelPrices.filter((p) => p.tier === 'batch');
              const isUnlisted = m.apiModels.length > 0 && !apiModel;
              const needsData = !spec || (spec.thinkingMode === 'levels' && (!spec.allowedThinkingLevels || spec.allowedThinkingLevels.length === 0)) || modelPrices.length === 0;

              return (
                <tr key={mId} className="hover:bg-[var(--bg-subtle)]">
                  <td className="p-2 font-mono font-medium text-[var(--text-primary)]">
                    {mId}
                    {apiModel?.displayName && <div className="text-xs font-sans text-[var(--text-secondary)]">{apiModel.displayName}</div>}
                  </td>
                  <td className="p-2">
                    {spec ? (spec.thinkingMode === 'none' ? 'None' : spec.allowedThinkingLevels?.join(', ') ?? 'unknown') : apiModel?.thinking ? <span className="text-[var(--text-secondary)] italic">Thinking supported (needs config)</span> : <span className="text-[var(--text-secondary)] italic">Not configured</span>}
                  </td>
                  <td className="p-2 font-mono text-xs text-[var(--text-secondary)]">{apiModel?.supportedGenerationMethods?.join(', ') || 'n/a'}</td>
                  <td className="p-2">
                    {stdPrices.length > 0 ? (
                      <div className="space-y-0.5">
                        {stdPrices.map((p) => (
                          <div key={`std-${p.effectiveFrom}`}>Std: ${p.inputUsdPerMtok} / ${p.outputUsdPerMtok}{p.effectiveFrom > '2026-10-21' ? ` (from ${p.effectiveFrom})` : ''}</div>
                        ))}
                        {flexPrices[0] && (
                          <div className="text-xs text-[var(--text-secondary)]">Flex: ${flexPrices[0].inputUsdPerMtok} / ${flexPrices[0].outputUsdPerMtok}</div>
                        )}
                        {batchPrices[0] && (
                          <div className="text-xs text-[var(--text-secondary)]">Batch: ${batchPrices[0].inputUsdPerMtok} / ${batchPrices[0].outputUsdPerMtok}</div>
                        )}
                      </div>
                    ) : <span className="text-[var(--text-secondary)] italic">No pricing</span>}
                  </td>
                  <td className="p-2">
                    {isUnlisted ? (
                      <span className="px-1.5 py-0.5 rounded text-xs bg-red-500/20 text-red-600 border border-red-500/30">Unlisted (Blocked)</span>
                    ) : needsData ? (
                      <span className="px-1.5 py-0.5 rounded text-xs bg-amber-500/20 text-amber-600 border border-amber-500/30">Needs data (Blocked)</span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded text-xs bg-[var(--status-include-bg)]/20 text-[var(--status-include-fg)] border border-[var(--status-include-border)]">Active</span>
                    )}
                  </td>
                  <td className="p-2 text-right space-x-1">
                    <button type="button" onClick={() => m.setSelectedModelId(mId)} className={`px-2 py-0.5 rounded border text-xs ${m.selectedModelId === mId ? 'border-[var(--primary)] text-[var(--primary)] font-semibold' : 'border-[var(--border-default)] text-[var(--text-secondary)]'}`}>
                      {m.selectedModelId === mId ? 'Selected' : 'Select'}
                    </button>
                    <button type="button" onClick={() => m.setEditingModelId(mId)} className="px-2 py-0.5 rounded border border-[var(--border-default)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]">Configure</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ConnectionTestsHistory tests={m.recentTests} />

      <ConfirmDialog
        open={m.confirmOpen}
        title="Test Gemini API Connection"
        description={`This will test both token counting (REST) and generation (Interactions API) using the API key in the unlocked vault.\n• Model: ${m.selectedModelId}\n• Service tier: ${m.testTier} (${m.testTier === 'flex' ? '15-min timeout, may take minutes' : '5-min timeout'})\n• Temperature: 1.0, Max tokens: 1,024\n• Request: ~15 tokens\n• Estimated cost: < $0.001 USD\nThe test is saved to connection_tests and does not depend on any project.`}
        confirmLabel={`Run Connection Test (${m.testTier})`}
        tone="danger"
        onConfirm={() => { m.setConfirmOpen(false); void m.handleRunTest(); }}
        onCancel={() => m.setConfirmOpen(false)}
      />

      {m.editingModelId && (
        <ModelSpecEditorDialog open={Boolean(m.editingModelId)} modelId={m.editingModelId} existingSpec={m.specs.find((s) => s.modelId === m.editingModelId) ?? null} onClose={() => m.setEditingModelId(null)} onSaved={() => void m.loadData()} />
      )}
    </div>
  );
}
