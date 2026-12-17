'use client';

import React, { useEffect, useState } from 'react';
import { AppShell } from '@/ui/shell/AppShell';
import { safeStorageGet } from '@/ui/lib/workbench-mode';
import { ModelsSettingsPanel } from '@/ui/shell/ModelsSettingsPanel';
import { StageSettingsPanel } from '@/ui/shell/StageSettingsPanel';

export function ModelsScreen(): React.ReactElement {
  const [tab, setTab] = useState<'providers' | 'stages'>('providers');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProjectName, setActiveProjectName] = useState<string | null>(null);

  useEffect(() => {
    const syncProject = () => {
      const storedId = safeStorageGet('slr.activeProjectId');
      fetch('/api/projects')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { projects?: Array<{ id: string; name: string }> } | null) => {
          const list = data?.projects ?? [];
          const match = (storedId ? list.find((p) => p.id === storedId) : null) ?? list[0] ?? null;
          setActiveProjectId(match?.id ?? null);
          setActiveProjectName(match?.name ?? null);
        })
        .catch(() => {
          // Ignore offline/test fetch errors
        });
    };
    syncProject();
    window.addEventListener('slr:project-changed', syncProject);
    return () => window.removeEventListener('slr:project-changed', syncProject);
  }, []);

  return (
    <AppShell activeNavId="models" activeProjectName={activeProjectName}>
      <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-6xl mx-auto w-full">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-default)] pb-4">
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Providers, Models &amp; Stage Defaults
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Connect local LLM engines or cloud vendors, test sample prompts directly, and assign stage defaults.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('providers')}
              className={`px-3 py-1.5 rounded text-xs font-medium border ${
                tab === 'providers'
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
              }`}
            >
              Providers &amp; Models
            </button>
            <button
              type="button"
              onClick={() => setTab('stages')}
              className={`px-3 py-1.5 rounded text-xs font-medium border ${
                tab === 'stages'
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
              }`}
            >
              Stage Assignments
            </button>
          </div>
        </div>

        {tab === 'providers' ? (
          <ModelsSettingsPanel />
        ) : activeProjectId ? (
          <StageSettingsPanel projectId={activeProjectId} />
        ) : (
          <div className="rounded border border-dashed border-[var(--border-default)] p-6 text-xs text-[var(--text-secondary)]">
            No project selected yet. Create or select a project on the Projects screen before configuring per-project stage assignments.
          </div>
        )}
      </div>
    </AppShell>
  );
}
