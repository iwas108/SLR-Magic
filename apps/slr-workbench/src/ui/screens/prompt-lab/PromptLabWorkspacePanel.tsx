'use client';

import React from 'react';
import type { ModelProfile } from '@slr-magic/contracts';
import type { CriticLoopConfig, PromptLabCandidateVersion, PromptLabExperiment } from '@/domain/prompt-lab/critic-loop-policy';
import { formatGroundTruthStageLabel, type GroundTruthDataset, type GroundTruthStage } from '@/domain/prompt-lab/ground-truth-types';
import type { GroundTruthSplitMode } from '@/domain/prompt-lab/prompt-lab-evaluator';
import { WorkbenchLink } from '@/ui/lib/workbench-mode';
import { themeTokens } from '@/ui/theme/tokens';
import { PromptDiffViewer } from './PromptDiffViewer';
import { PromptFailureInspector } from './PromptFailureInspector';
import { PromptLabCriticAndPromoteCards } from './PromptLabCriticAndPromoteCards';
import type { CriticLoopSummary, ProtocolSummaryItem } from './promptLabApi';
import { usePromptLabWorkspacePanelState } from './usePromptLabWorkspacePanelState';

const STAGE_OPTIONS: readonly GroundTruthStage[] = ['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4'];

export interface PromptLabWorkspacePanelProps {
  readonly datasets: readonly GroundTruthDataset[];
  readonly experiments: readonly PromptLabExperiment[];
  readonly activeExperiment: PromptLabExperiment | null;
  readonly activeCandidate: PromptLabCandidateVersion | null;
  readonly modelProfiles: readonly ModelProfile[];
  readonly protocolVersions: readonly ProtocolSummaryItem[];
  readonly lastCriticRun?: CriticLoopSummary | null;
  readonly busy: boolean;
  readonly evalBusy: boolean;
  readonly onSelectExperiment: (id: string) => void;
  readonly onSelectCandidate: (id: string) => void;
  readonly onCreateExperiment: (input: { name: string; stage: GroundTruthStage; groundTruthDatasetId: string; protocolVersionId?: string }) => Promise<unknown>;
  readonly onDeleteExperiment: (experimentId: string) => Promise<unknown>;
  readonly onAddCandidate: (experimentId: string, input: { label: string; systemPrompt: string; userPrompt: string; parentVersionId?: string | null }) => Promise<unknown>;
  readonly onEvaluate: (experimentId: string, candidateId: string, modelProfileId: string, maxItems?: number, splitMode?: GroundTruthSplitMode) => Promise<unknown>;
  readonly onRunCriticLoop: (experimentId: string, input: { baseCandidateId: string; evaluatorProfileId: string; criticProfileId?: string; config: CriticLoopConfig; maxItems?: number; splitMode?: GroundTruthSplitMode }) => Promise<unknown>;
  readonly onPromote: (experimentId: string, candidateId: string, changeNote?: string, bumpKind?: 'patch' | 'minor' | 'major') => Promise<unknown>;
}

export function PromptLabWorkspacePanel(props: PromptLabWorkspacePanelProps): React.ReactElement {
  const {
    datasets, experiments, activeExperiment, activeCandidate, modelProfiles, protocolVersions, lastCriticRun,
    busy, evalBusy, onSelectExperiment, onSelectCandidate,
    onCreateExperiment, onDeleteExperiment, onAddCandidate, onEvaluate, onRunCriticLoop, onPromote,
  } = props;

  const s = usePromptLabWorkspacePanelState({ datasets, modelProfiles, activeCandidate });

  function handleSafeSelectCandidate(nextId: string): void {
    if (s.isDirty && typeof window !== 'undefined' && !window.confirm('Discard unsaved prompt edits on the current candidate?')) {
      return;
    }
    onSelectCandidate(nextId);
  }

  async function handleCreateExp(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!s.expName.trim() || !s.expDatasetId) return;
    await onCreateExperiment({ name: s.expName.trim(), stage: s.expStage, groundTruthDatasetId: s.expDatasetId });
    s.setExpName('');
  }

  return (
    <div className="space-y-6 text-xs">
      {protocolVersions.length === 0 && (
        <div className="rounded border border-dashed border-[var(--border-default)] p-4 text-xs text-[var(--text-secondary)]">
          No protocol version exists yet. Create or initialize a protocol on the Protocol screen before starting Prompt Lab experiments.
        </div>
      )}
      <form onSubmit={(e) => void handleCreateExp(e)} className={`${themeTokens.classes.surfaceCard} grid grid-cols-1 md:grid-cols-4 gap-3 items-end`}>
        <div>
          <label htmlFor="pl-exp-name" className={themeTokens.classes.label}>New experiment name</label>
          <input id="pl-exp-name" value={s.expName} onChange={(e) => s.setExpName(e.target.value)} placeholder="e.g. Stage 1 Precision Tuning" className={themeTokens.classes.input} required />
        </div>
        <div>
          <label htmlFor="pl-exp-stage" className={themeTokens.classes.label}>Stage</label>
          <select id="pl-exp-stage" value={s.expStage} onChange={(e) => s.setExpStage(e.target.value as GroundTruthStage)} className={themeTokens.classes.input}>
            {STAGE_OPTIONS.map((st) => <option key={st} value={st}>{formatGroundTruthStageLabel(st)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="pl-exp-ds" className={themeTokens.classes.label}>Ground-truth dataset</label>
          <select id="pl-exp-ds" value={s.expDatasetId} onChange={(e) => s.setExpDatasetId(e.target.value)} className={themeTokens.classes.input}>
            {s.stageDatasets.length === 0 ? (
              datasets.length === 0 ? <option value="">No datasets available</option> : datasets.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.items.length})</option>)
            ) : (
              s.stageDatasets.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.items.length})</option>)
            )}
          </select>
        </div>
        <button type="submit" disabled={busy || !s.expName.trim() || !s.expDatasetId || protocolVersions.length === 0} className={themeTokens.classes.buttonPrimary}>
          Create Experiment
        </button>
      </form>

      {experiments.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {experiments.map((exp) => (
              <button
                key={exp.id}
                type="button"
                onClick={() => { s.setConfirmDeleteExp(false); onSelectExperiment(exp.id); }}
                className={`px-3 py-1.5 rounded border ${
                  activeExperiment?.id === exp.id
                    ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text-primary)] font-semibold'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                {exp.name} · {formatGroundTruthStageLabel(exp.stage)} ({exp.candidates.length} versions)
              </button>
            ))}
          </div>
          {activeExperiment && (
            s.confirmDeleteExp ? (
              <div className="flex items-center gap-1.5">
                <button type="button" disabled={busy} onClick={() => { s.setConfirmDeleteExp(false); void onDeleteExperiment(activeExperiment.id); }} className="px-2.5 py-1 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-xs font-semibold text-[var(--status-error-text)]">
                  Confirm Delete Experiment
                </button>
                <button type="button" onClick={() => s.setConfirmDeleteExp(false)} className="px-2.5 py-1 rounded border border-[var(--border-default)] text-xs">
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" disabled={busy} onClick={() => s.setConfirmDeleteExp(true)} className="px-2.5 py-1 rounded border border-[var(--status-error-border)] text-xs text-[var(--status-error-text)]">
                Delete Experiment
              </button>
            )
          )}
        </div>
      )}

      {activeExperiment && activeCandidate && (
        <div className="space-y-4">
          <div className={`${themeTokens.classes.surfaceCard} grid grid-cols-1 lg:grid-cols-5 gap-3 items-end`}>
            <div>
              <label htmlFor="pl-eval-model" className={themeTokens.classes.label}>Evaluator model profile</label>
              <select id="pl-eval-model" value={s.evalProfileId} onChange={(e) => s.setEvalProfileId(e.target.value)} className={themeTokens.classes.input}>
                {modelProfiles.length === 0 ? <option value="">No model profiles</option> : modelProfiles.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.modelId})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="pl-critic-model" className={themeTokens.classes.label}>Critic model profile (optional)</label>
              <select id="pl-critic-model" value={s.criticProfileId} onChange={(e) => s.setCriticProfileId(e.target.value)} className={themeTokens.classes.input}>
                <option value="">Same as evaluator</option>
                {modelProfiles.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.modelId})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="pl-split-mode" className={themeTokens.classes.label}>Dataset split</label>
              <select id="pl-split-mode" value={s.splitMode} onChange={(e) => s.setSplitMode(e.target.value as GroundTruthSplitMode)} className={themeTokens.classes.input}>
                <option value="ALL">All items (100%)</option>
                <option value="TRAIN">Calibration split (~80%)</option>
                <option value="HOLDOUT">Hold-out split (~20%)</option>
              </select>
            </div>
            <div>
              <label htmlFor="pl-sample-limit" className={themeTokens.classes.label}>Sample limit (optional)</label>
              <input id="pl-sample-limit" type="number" min={1} value={s.sampleLimit} onChange={(e) => s.setSampleLimit(e.target.value)} placeholder="All items" className={themeTokens.classes.input} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={evalBusy || !s.evalProfileId} onClick={() => { const n = Number.parseInt(s.sampleLimit, 10); void onEvaluate(activeExperiment.id, activeCandidate.versionId, s.evalProfileId, Number.isFinite(n) && n > 0 ? n : undefined, s.splitMode); }} className={themeTokens.classes.buttonPrimary}>
                {evalBusy ? 'Evaluating...' : 'Evaluate Candidate'}
              </button>
              {modelProfiles.length === 0 && (
                <WorkbenchLink href="/?screen=models" className={themeTokens.classes.buttonSecondary}>Configure Model</WorkbenchLink>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {activeExperiment.candidates.map((c) => (
              <button
                key={c.versionId}
                type="button"
                onClick={() => handleSafeSelectCandidate(c.versionId)}
                className={`px-3 py-1.5 rounded border text-left ${
                  activeCandidate.versionId === c.versionId
                    ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text-primary)] font-semibold'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                v{c.versionNumber}: {c.label} · {c.author === 'CRITIC_PROPOSAL' ? 'Critic proposal' : 'Human'}
                {c.metrics ? ` · F1 ${(c.metrics.f1Score * 100).toFixed(1)}%` : ''}
                {c.promotedToProtocolVersionId ? ' · Promoted' : ''}
              </button>
            ))}
          </div>

          {activeCandidate.metrics && (
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Recall</div><div className="font-mono font-semibold text-base">{(activeCandidate.metrics.recall * 100).toFixed(1)}%</div></div>
              <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Precision</div><div className="font-mono font-semibold text-base">{(activeCandidate.metrics.precision * 100).toFixed(1)}%</div></div>
              <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">F1 Score</div><div className="font-mono font-semibold text-base">{(activeCandidate.metrics.f1Score * 100).toFixed(1)}%</div></div>
              <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Cohen&apos;s kappa</div><div className="font-mono font-semibold text-base">{activeCandidate.metrics.cohensKappa ?? '—'}</div></div>
              <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">TP / FP / TN / FN</div><div className="font-mono font-semibold text-sm">{activeCandidate.metrics.tp}/{activeCandidate.metrics.fp}/{activeCandidate.metrics.tn}/{activeCandidate.metrics.fn}</div></div>
              <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Eval cost</div><div className="font-mono font-semibold text-base">${activeCandidate.metrics.totalCostUsd.toFixed(4)}</div></div>
            </div>
          )}

          <div className="flex items-center gap-2 border-b border-[var(--border-default)] pb-2">
            <button type="button" onClick={() => s.setSubTab('editor')} className={`px-3 py-1 rounded border ${s.subTab === 'editor' ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border-default)]'}`}>
              Editor &amp; Failures
            </button>
            <button type="button" onClick={() => s.setSubTab('diff')} className={`px-3 py-1 rounded border ${s.subTab === 'diff' ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border-default)]'}`}>
              Side-by-Side Diff
            </button>
          </div>

          {s.subTab === 'diff' ? (
            <PromptDiffViewer candidates={activeExperiment.candidates} defaultCompareId={activeCandidate.versionId} />
          ) : (
            <div className="space-y-4">
              <div className={`${themeTokens.classes.surfaceCard} space-y-3`}>
                {activeCandidate.criticSummary && (
                  <p className="p-2 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)]">Critic note: {activeCandidate.criticSummary}</p>
                )}
                <div>
                  <label htmlFor="pl-sys-prompt" className={themeTokens.classes.label}>System prompt</label>
                  <textarea id="pl-sys-prompt" rows={6} value={s.sysPrompt} onChange={(e) => s.setSysPrompt(e.target.value)} className={`${themeTokens.classes.input} font-mono`} />
                </div>
                <div>
                  <label htmlFor="pl-usr-prompt" className={themeTokens.classes.label}>User prompt template</label>
                  <textarea id="pl-usr-prompt" rows={3} value={s.usrPrompt} onChange={(e) => s.setUsrPrompt(e.target.value)} className={`${themeTokens.classes.input} font-mono`} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input aria-label="New candidate label" value={s.candLabel} onChange={(e) => s.setCandLabel(e.target.value)} placeholder="Revision label (e.g. Stricter inclusion)" className={`${themeTokens.classes.input} max-w-xs`} />
                  <button
                    type="button"
                    disabled={busy || !s.sysPrompt.trim()}
                    onClick={() => void onAddCandidate(activeExperiment.id, { label: s.candLabel.trim() || `Manual Edit v${activeExperiment.candidates.length + 1}`, systemPrompt: s.sysPrompt, userPrompt: s.usrPrompt, parentVersionId: activeCandidate.versionId }).then(() => s.setCandLabel(''))}
                    className={themeTokens.classes.buttonSecondary}
                  >
                    Save as New Candidate
                  </button>
                </div>
              </div>

              <PromptLabCriticAndPromoteCards
                activeExperiment={activeExperiment}
                activeCandidate={activeCandidate}
                evalProfileId={s.evalProfileId}
                criticProfileId={s.criticProfileId}
                sampleLimit={s.sampleLimit}
                splitMode={s.splitMode}
                maxIterations={s.maxIterations}
                targetRecall={s.targetRecall}
                targetF1={s.targetF1}
                allowRecallRegression={s.allowRecallRegression}
                promoteNote={s.promoteNote}
                bumpKind={s.bumpKind}
                lastCriticRun={lastCriticRun ?? null}
                busy={busy}
                evalBusy={evalBusy}
                onMaxIterationsChange={s.setMaxIterations}
                onTargetRecallChange={s.setTargetRecall}
                onTargetF1Change={s.setTargetF1}
                onAllowRecallRegressionChange={s.setAllowRecallRegression}
                onPromoteNoteChange={s.setPromoteNote}
                onBumpKindChange={s.setBumpKind}
                onRunCriticLoop={onRunCriticLoop}
                onPromote={onPromote}
              />

              <PromptFailureInspector predictions={activeCandidate.predictions ?? []} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
