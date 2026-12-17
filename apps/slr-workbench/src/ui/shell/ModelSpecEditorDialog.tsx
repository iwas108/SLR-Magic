'use client';

import { useState } from 'react';
import type { ModelSpec, ThinkingMode } from '@/domain/screening/types';

interface ModelSpecEditorDialogProps {
  readonly open: boolean;
  readonly modelId: string;
  readonly existingSpec: ModelSpec | null;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}

export function ModelSpecEditorDialog({
  open,
  modelId,
  existingSpec,
  onClose,
  onSaved,
}: ModelSpecEditorDialogProps) {
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>(
    existingSpec?.thinkingMode ?? 'levels'
  );
  const [defaultThinkingLevel, setDefaultThinkingLevel] = useState<string>(
    existingSpec?.defaultThinkingLevel ?? 'medium'
  );
  const [allowedLevels, setAllowedLevels] = useState<string>(
    existingSpec?.allowedThinkingLevels?.join(', ') ?? 'low, medium, high'
  );
  const [flexSupported, setFlexSupported] = useState<'yes' | 'no' | 'unknown'>(
    existingSpec?.flexSupported ?? 'yes'
  );
  const [outputAllowanceTokens, setOutputAllowanceTokens] = useState<number>(
    existingSpec?.outputAllowanceTokens ?? 2048
  );
  const [sourceUrl, setSourceUrl] = useState<string>(
    existingSpec?.sourceUrl ?? 'Google documentation, retrieved 2026-10-22'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      const parsedAllowed =
        thinkingMode === 'levels'
          ? (allowedLevels
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean) as ('minimal' | 'low' | 'medium' | 'high')[])
          : null;

      const payload = {
        modelId,
        thinkingMode,
        allowedThinkingLevels: parsedAllowed,
        defaultThinkingLevel:
          thinkingMode === 'levels'
            ? (defaultThinkingLevel as 'minimal' | 'low' | 'medium' | 'high')
            : null,
        flexSupported,
        outputAllowanceTokens: Number(outputAllowanceTokens) || 1000,
        sourceUrl,
        retrievedAt: new Date().toISOString().slice(0, 10),
      };

      const res = await fetch('/api/system/models/spec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Save failed (${res.status})`);
      }

      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            Configure Model Spec: <span className="font-mono">{modelId}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="rounded border border-[var(--status-exclude-border)] bg-[var(--status-exclude-bg)]/20 p-2 text-xs text-[var(--status-exclude-fg)]">
            {error}
          </div>
        )}

        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-medium mb-1">Thinking Mode</label>
            <select
              value={thinkingMode}
              onChange={(e) => setThinkingMode(e.target.value as ThinkingMode)}
              className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5"
            >
              <option value="levels">Levels (minimal, low, medium, high)</option>
              <option value="none">None (thinking disabled)</option>
            </select>
          </div>

          {thinkingMode === 'levels' && (
            <>
              <div>
                <label className="block font-medium mb-1">Default Thinking Level</label>
                <select
                  value={defaultThinkingLevel}
                  onChange={(e) => setDefaultThinkingLevel(e.target.value)}
                  className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5"
                >
                  <option value="minimal">Minimal</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>

              <div>
                <label className="block font-medium mb-1">Allowed Levels (comma-separated)</label>
                <input
                  type="text"
                  value={allowedLevels}
                  onChange={(e) => setAllowedLevels(e.target.value)}
                  className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5 font-mono"
                />
              </div>
            </>
          )}

          <div>
            <label className="block font-medium mb-1">Flex Tier Supported</label>
            <select
              value={flexSupported}
              onChange={(e) => setFlexSupported(e.target.value as 'yes' | 'no' | 'unknown')}
              className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5"
            >
              <option value="yes">Yes</option>
              <option value="no">No</option>
              <option value="unknown">Unknown</option>
            </select>
          </div>

          <div>
            <label className="block font-medium mb-1">Output Allowance Tokens</label>
            <input
              type="number"
              value={outputAllowanceTokens}
              onChange={(e) => setOutputAllowanceTokens(Number(e.target.value))}
              className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">Source & Note</label>
            <input
              type="text"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-default)]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded border border-[var(--border-default)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-3 py-1.5 rounded bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save New Version'}
          </button>
        </div>
      </div>
    </div>
  );
}
