'use client';

import React from 'react';
import { DEFAULT_CRITIC_LOOP_CONFIG, type CriticLoopConfig, type PromptLabCandidateVersion, type PromptLabExperiment } from '@/domain/prompt-lab/critic-loop-policy';
import type { GroundTruthSplitMode } from '@/domain/prompt-lab/prompt-lab-evaluator';
import { WorkbenchLink } from '@/ui/lib/workbench-mode';
import { themeTokens } from '@/ui/theme/tokens';
import type { CriticLoopSummary } from './promptLabApi';

export interface PromptLabCriticAndPromoteCardsProps {
  readonly activeExperiment: PromptLabExperiment;
  readonly activeCandidate: PromptLabCandidateVersion;
  readonly evalProfileId: string;
  readonly criticProfileId: string;
  readonly sampleLimit: string;
  readonly splitMode: GroundTruthSplitMode;
  readonly maxIterations: number;
  readonly targetRecall: number;
  readonly targetF1: number;
  readonly allowRecallRegression: boolean;
  readonly promoteNote: string;
  readonly bumpKind: 'patch' | 'minor' | 'major';
  readonly lastCriticRun: CriticLoopSummary | null;
  readonly busy: boolean;
  readonly evalBusy: boolean;
  readonly onMaxIterationsChange: (v: number) => void;
  readonly onTargetRecallChange: (v: number) => void;
  readonly onTargetF1Change: (v: number) => void;
  readonly onAllowRecallRegressionChange: (v: boolean) => void;
  readonly onPromoteNoteChange: (v: string) => void;
  readonly onBumpKindChange: (v: 'patch' | 'minor' | 'major') => void;
  readonly onRunCriticLoop: (experimentId: string, input: { baseCandidateId: string; evaluatorProfileId: string; criticProfileId?: string; config: CriticLoopConfig; maxItems?: number; splitMode?: GroundTruthSplitMode }) => Promise<unknown>;
  readonly onPromote: (experimentId: string, candidateId: string, changeNote?: string, bumpKind?: 'patch' | 'minor' | 'major') => Promise<unknown>;
}

export function PromptLabCriticAndPromoteCards(p: PromptLabCriticAndPromoteCardsProps): React.ReactElement {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className={`${themeTokens.classes.surfaceCard} space-y-3`}>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Bounded Critic Auto-Loop</h3>
        <div className="grid grid-cols-3 gap-2">
          <label className="block"><span className={themeTokens.classes.label}>Max iterations</span><input type="number" min={1} max={5} value={p.maxIterations} onChange={(e) => p.onMaxIterationsChange(Number(e.target.value) || 1)} className={themeTokens.classes.input} /></label>
          <label className="block"><span className={themeTokens.classes.label}>Target recall</span><input type="number" step="0.05" min={0} max={1} value={p.targetRecall} onChange={(e) => p.onTargetRecallChange(Number(e.target.value) || 0)} className={themeTokens.classes.input} /></label>
          <label className="block"><span className={themeTokens.classes.label}>Target F1</span><input type="number" step="0.05" min={0} max={1} value={p.targetF1} onChange={(e) => p.onTargetF1Change(Number(e.target.value) || 0)} className={themeTokens.classes.input} /></label>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={!p.allowRecallRegression} onChange={(e) => p.onAllowRecallRegressionChange(!e.target.checked)} />
          <span>Block proposals that regress recall</span>
        </label>
        <button
          type="button"
          disabled={p.evalBusy || !p.evalProfileId}
          onClick={() => {
            const n = Number.parseInt(p.sampleLimit, 10);
            void p.onRunCriticLoop(p.activeExperiment.id, {
              baseCandidateId: p.activeCandidate.versionId,
              evaluatorProfileId: p.evalProfileId,
              criticProfileId: p.criticProfileId || undefined,
              config: { maxIterations: p.maxIterations, targetRecall: p.targetRecall, targetF1: p.targetF1, targetKappa: DEFAULT_CRITIC_LOOP_CONFIG.targetKappa, allowRecallRegression: p.allowRecallRegression },
              ...(Number.isFinite(n) && n > 0 ? { maxItems: n } : {}),
              splitMode: p.splitMode,
            });
          }}
          className={themeTokens.classes.buttonPrimary}
        >
          {p.evalBusy ? 'Running Critic Loop...' : 'Run Critic Auto-Loop'}
        </button>
        {p.lastCriticRun && (
          <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 space-y-1 text-xs">
            <div className="font-semibold text-[var(--text-primary)]">
              Stop reason: {p.lastCriticRun.stoppedReason} ({p.lastCriticRun.iterationsRun} iterations)
            </div>
            {p.lastCriticRun.iterationLog?.map((entry) => (
              <div key={entry.iteration} className="text-[var(--text-secondary)]">
                Iter {entry.iteration}: {entry.improved ? 'Improved' : 'No gain'} — {entry.reason}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={`${themeTokens.classes.surfaceCard} space-y-3`}>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Promote Candidate to Protocol Draft (Human Gate)</h3>
        <p className="text-[var(--text-secondary)]">Critic proposals never auto-edit your protocol. Promote a validated candidate explicitly when ready.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input aria-label="Protocol promotion change note" value={p.promoteNote} onChange={(e) => p.onPromoteNoteChange(e.target.value)} placeholder="Promotion note (optional)" className={`${themeTokens.classes.input} sm:col-span-2`} />
          <select aria-label="Protocol semver bump" value={p.bumpKind} onChange={(e) => p.onBumpKindChange(e.target.value as 'patch' | 'minor' | 'major')} className={themeTokens.classes.input}>
            <option value="patch">Patch bump</option>
            <option value="minor">Minor bump</option>
            <option value="major">Major bump</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={p.busy} onClick={() => void p.onPromote(p.activeExperiment.id, p.activeCandidate.versionId, p.promoteNote.trim() || undefined, p.bumpKind)} className={themeTokens.classes.buttonPrimary}>
            Promote to Protocol Draft
          </button>
          <WorkbenchLink href="/?screen=protocol&tab=prompts" className={themeTokens.classes.buttonSecondary}>View in Protocol</WorkbenchLink>
        </div>
      </div>
    </div>
  );
}
