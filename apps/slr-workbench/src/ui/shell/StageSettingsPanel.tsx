'use client';

import React from 'react';
import { formatProviderDisplayLabel } from '@/domain/llm/model-profile-policy';
import type { RunThinkingLevel, ServiceTier } from '@/domain/screening/types';
import { StageSettingsHistoryTable } from './StageSettingsHistoryTable';
import { formatStageGroupHeading, useStageSettings } from './useStageSettings';
import type { StageGroupKey } from './stageSettingsApi';

export function StageSettingsPanel({
  projectId,
}: {
  readonly projectId?: string;
}): React.ReactElement {
  const s = useStageSettings(projectId);

  if (s.loading) {
    return <div className="p-4 text-xs text-[var(--text-secondary)]">Loading stage group settings...</div>;
  }

  if (!s.resolvedProjectId) {
    return (
      <div className="p-4 text-xs text-[var(--text-secondary)] border border-[var(--border-default)] rounded bg-[var(--bg-subtle)]">
        Select or create a project first to view and customize per-stage model defaults.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 text-xs">
      <div>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Project Stage Settings {s.projectName ? `· ${s.projectName}` : '(Versioned)'}
        </h3>
        <p className="text-[var(--text-secondary)]">
          Assign any local or cloud model profile, service tier, thinking level, and token limit per stage group.
        </p>
      </div>

      {s.error && (
        <div className="rounded border border-[var(--status-exclude-border)] bg-[var(--status-exclude-bg)]/20 p-2 text-xs text-[var(--status-exclude-text)]">
          {s.error}
        </div>
      )}
      {s.savedNotice && (
        <div className="rounded border border-[var(--status-include-border)] bg-[var(--status-include-bg)]/20 p-2 text-xs text-[var(--status-include-text)]">
          {s.savedNotice}
        </div>
      )}

      {(!s.stage1 || !s.stages24) && (
        <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 flex items-center justify-between">
          <span className="text-[var(--text-primary)]">Stage settings are not yet stored.</span>
          <button
            type="button"
            onClick={() => void s.handleInitDefaults()}
            disabled={s.saving}
            className="px-3 py-1 bg-[var(--accent-primary)] text-[var(--accent-contrast)] rounded font-medium hover:opacity-90 cursor-pointer"
          >
            Initialize Version 1 Defaults
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {(['STAGE_1', 'STAGES_2_4', 'STAGE_4'] as const).map((grp: StageGroupKey) => {
          const cfg = s.getGroupSettings(grp);
          const assigned = s.stageProfiles[grp];
          const isAct = s.activeGroup === grp;
          return (
            <div
              key={grp}
              onClick={() => s.handleSelectGroup(grp)}
              className={`cursor-pointer rounded border p-3 space-y-1.5 transition-colors ${
                isAct ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-default)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">{formatStageGroupHeading(grp)}</span>
                <span className="text-xs text-[var(--text-secondary)] font-mono">v{cfg?.version ?? 0}</span>
              </div>
              <div className="font-mono text-xs">{cfg?.modelId ?? 'Not configured'}</div>
              <div className="text-xs text-[var(--accent-primary)] font-medium">
                {assigned ? `${assigned.label} (${formatProviderDisplayLabel(assigned.provider, assigned.localFlavor)})` : 'Google Gemini Registry'}
              </div>
              <div className="text-[var(--text-secondary)]">
                Tier: <span className="font-medium uppercase">{cfg?.serviceTier ?? 'flex'}</span> • Think: <span className="font-medium">{cfg?.thinkingLevel ?? 'HIGH'}</span> • Max: <span className="font-medium">{cfg?.maxOutputTokens ?? (grp === 'STAGE_4' ? 65536 : grp === 'STAGE_1' ? 16384 : 32768)}</span>
                {grp === 'STAGE_4' && <> • Stream: <span className="font-medium">{cfg?.stream ? 'ON' : 'OFF'}</span></>}
              </div>
            </div>
          );
        })}
      </div>

      <form onSubmit={s.handleSave} className="rounded border border-[var(--border-default)] p-4 space-y-3 bg-[var(--bg-subtle)]">
        <h4 className="font-semibold text-xs text-[var(--text-primary)]">
          Edit Settings for {formatStageGroupHeading(s.activeGroup)}
        </h4>

        <div>
          <label htmlFor="stage-profile-select" className="block mb-1 font-medium">Configured Model Profile</label>
          <select
            id="stage-profile-select"
            value={s.selectedProfileId}
            onChange={(e) => s.handleSelectProfile(e.target.value)}
            className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5"
          >
            <option value="">Custom / Gemini Registry Model ID</option>
            {s.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} — {formatProviderDisplayLabel(p.provider, p.localFlavor)} ({p.modelId})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="stage-model-id" className="block mb-1 font-medium">Model ID</label>
            <input id="stage-model-id" type="text" value={s.editModelId} onChange={(e) => s.setEditModelId(e.target.value)} className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5 font-mono" />
          </div>
          <div>
            <label htmlFor="stage-tier-select" className="block mb-1 font-medium">Service Tier</label>
            <select id="stage-tier-select" value={s.editTier} onChange={(e) => s.setEditTier(e.target.value as ServiceTier)} className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5">
              <option value="standard">Standard</option>
              <option value="flex">Flex</option>
              <option value="batch">Batch (24h async, 50% off)</option>
            </select>
          </div>
          <div>
            <label htmlFor="stage-thinking-select" className="block mb-1 font-medium">Thinking Level</label>
            <select id="stage-thinking-select" value={s.editThinking} onChange={(e) => s.setEditThinking(e.target.value as RunThinkingLevel)} className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5">
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
              <option value="MINIMAL">Minimal</option>
            </select>
          </div>
          <div>
            <label htmlFor="stage-max-tokens" className="block mb-1 font-medium">Max Output Tokens</label>
            <input id="stage-max-tokens" type="number" value={s.editTokens} onChange={(e) => s.setEditTokens(Number(e.target.value))} className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5" />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            id="edit-stream-check"
            checked={s.editTier === 'batch' ? false : s.editStream}
            disabled={s.editTier === 'batch'}
            onChange={(e) => s.setEditStream(e.target.checked)}
            className="rounded border-[var(--border-default)]"
          />
          <label htmlFor="edit-stream-check" className="font-medium cursor-pointer">
            {s.editTier === 'batch'
              ? 'Stream output disabled in Batch mode (32,768 max tokens; Stage 4 cutoffs fall back to live streaming)'
              : 'Stream output (recommended for large Stage 4 extraction payloads)'}
          </label>
        </div>

        <div>
          <label htmlFor="stage-change-reason" className="block mb-1 font-medium">Change Reason (Saved to version record)</label>
          <input id="stage-change-reason" type="text" value={s.changeReason} onChange={(e) => s.setChangeReason(e.target.value)} placeholder="e.g. Assigning local Ollama model for Stage 1 pilot" className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5" />
        </div>

        <div className="flex justify-end pt-2">
          <button type="submit" disabled={s.saving} className="px-3 py-1.5 rounded bg-[var(--accent-primary)] text-[var(--accent-contrast)] font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer">
            {s.saving ? 'Saving...' : 'Save New Stage Settings Version'}
          </button>
        </div>
      </form>

      <StageSettingsHistoryTable heading={formatStageGroupHeading(s.activeGroup)} history={s.history} />
    </div>
  );
}
