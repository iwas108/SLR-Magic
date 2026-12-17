'use client';

import React, { useState } from 'react';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { Badge } from '@/ui/components/Badge';
import { WorkbenchLink } from '@/ui/lib/workbench-mode';
import { themeTokens } from '@/ui/theme/tokens';
import { GroundTruthManagerPanel } from './prompt-lab/GroundTruthManagerPanel';
import { PromptLabWorkspacePanel } from './prompt-lab/PromptLabWorkspacePanel';
import { usePromptLabWorkbench } from './prompt-lab/usePromptLabWorkbench';

export function PromptLabScreen(): React.ReactElement {
  const wb = usePromptLabWorkbench();
  const [tab, setTab] = useState<'datasets' | 'lab'>('datasets');

  return (
    <AppShell
      activeNavId="prompt-lab"
      activeProjectName={wb.activeProject?.name ?? null}
      onDataRestored={() => void wb.reload()}
    >
      <ScreenLayout
        title="Ground-Truth & Prompt Lab"
        badge={
          <Badge variant="outline" className="text-xs">
            {wb.datasets.length} datasets · {wb.experiments.length} experiments
          </Badge>
        }
        description="Curate gold-standard benchmarks, test stage prompts on local or cloud models, run bounded critic loops, and promote validated prompts."
        primaryAction={
          <WorkbenchLink href="/?screen=consistency" className={themeTokens.classes.buttonSecondary}>
            Consistency &amp; QC
          </WorkbenchLink>
        }
      >
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {wb.error && (
            <div role="alert" className="p-3 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs">
              {wb.error}
            </div>
          )}
          {wb.notice && (
            <div className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs">
              {wb.notice}
            </div>
          )}

          {!wb.activeProject ? (
            <div className={themeTokens.classes.surfaceCard}>
              <p className="text-sm text-[var(--text-secondary)]">Create or select a project on the Projects screen first.</p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b border-[var(--border-default)] pb-3">
                <button
                  type="button"
                  onClick={() => setTab('datasets')}
                  className={`px-3 py-1.5 rounded text-xs font-medium border ${
                    tab === 'datasets'
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                  }`}
                >
                  Ground Truth Datasets
                </button>
                <button
                  type="button"
                  onClick={() => setTab('lab')}
                  className={`px-3 py-1.5 rounded text-xs font-medium border ${
                    tab === 'lab'
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                  }`}
                >
                  Prompt Lab &amp; Critic Loop
                </button>
              </div>

              {tab === 'datasets' ? (
                <GroundTruthManagerPanel
                  datasets={wb.datasets}
                  activeDataset={wb.activeDataset}
                  onSelectDataset={wb.setSelectedDatasetId}
                  busy={wb.busy}
                  onCreateDataset={wb.createDataset}
                  onSyncHuman={wb.syncHumanLabels}
                  onAddItem={wb.addItemToDataset}
                  onRemoveItem={wb.removeItemFromDataset}
                  onDeleteDataset={wb.deleteDataset}
                />
              ) : (
                <PromptLabWorkspacePanel
                  datasets={wb.datasets}
                  experiments={wb.experiments}
                  activeExperiment={wb.activeExperiment}
                  activeCandidate={wb.activeCandidate}
                  modelProfiles={wb.modelProfiles}
                  protocolVersions={wb.protocolVersions}
                  lastCriticRun={wb.lastCriticRun}
                  busy={wb.busy}
                  evalBusy={wb.evalBusy}
                  onSelectExperiment={wb.selectExperiment}
                  onSelectCandidate={wb.setSelectedCandidateId}
                  onCreateExperiment={wb.createExperiment}
                  onDeleteExperiment={wb.deleteExperiment}
                  onAddCandidate={wb.addCandidate}
                  onEvaluate={wb.evaluateCandidate}
                  onRunCriticLoop={wb.runCriticLoop}
                  onPromote={wb.promoteCandidate}
                />
              )}
            </>
          )}
        </div>
      </ScreenLayout>
    </AppShell>
  );
}
