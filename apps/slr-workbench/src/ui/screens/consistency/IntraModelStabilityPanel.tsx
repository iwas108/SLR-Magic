'use client';

import React, { useEffect, useState } from 'react';
import type { ModelProfile } from '@slr-magic/contracts';
import type { BenchSourceKind, ConsistencyBenchRun } from '@/domain/consistency/consistency-bench';
import {
  formatGroundTruthStageLabel,
  type GroundTruthDataset,
  type GroundTruthStage,
} from '@/domain/prompt-lab/ground-truth-types';
import { themeTokens } from '@/ui/theme/tokens';
import { downloadConsistencyJson, exportIntraRunCsv } from './consistencyCsvExport';

const STAGES: readonly GroundTruthStage[] = ['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4'];

export interface IntraModelStabilityPanelProps {
  readonly runs: readonly ConsistencyBenchRun[];
  readonly modelProfiles: readonly ModelProfile[];
  readonly datasets: readonly GroundTruthDataset[];
  readonly benchBusy: boolean;
  readonly isReadOnly?: boolean;
  readonly onRunIntra: (input: { name: string; stage: GroundTruthStage; sourceKind: BenchSourceKind; datasetId?: string; modelProfileId: string; repeatCount: number; temperatureOverride?: number }) => Promise<unknown>;
  readonly onDeleteRun: (runId: string) => Promise<unknown>;
}

export function IntraModelStabilityPanel({
  runs, modelProfiles, datasets, benchBusy, isReadOnly = false, onRunIntra, onDeleteRun,
}: IntraModelStabilityPanelProps): React.ReactElement {
  const intraRuns = runs.filter((r): r is Extract<ConsistencyBenchRun, { kind: 'INTRA_STABILITY' }> => r.kind === 'INTRA_STABILITY');
  const [name, setName] = useState('');
  const [stage, setStage] = useState<GroundTruthStage>('STAGE_1');
  const [sourceKind, setSourceKind] = useState<BenchSourceKind>('GROUND_TRUTH');
  const [datasetId, setDatasetId] = useState(datasets[0]?.id ?? '');
  const [profileId, setProfileId] = useState(modelProfiles[0]?.id ?? '');
  const [repeatCount, setRepeatCount] = useState(3);
  const [temperature, setTemperature] = useState('0.2');
  const [selectedRunId, setSelectedRunId] = useState(intraRuns[0]?.id ?? '');

  useEffect(() => {
    if (!datasetId && datasets[0]) setDatasetId(datasets[0].id);
  }, [datasets, datasetId]);
  useEffect(() => {
    if (!profileId && modelProfiles[0]) setProfileId(modelProfiles[0].id);
  }, [modelProfiles, profileId]);
  useEffect(() => {
    if (intraRuns.length > 0 && !intraRuns.some((r) => r.id === selectedRunId)) {
      setSelectedRunId(intraRuns[0]!.id);
    }
  }, [intraRuns, selectedRunId]);

  const activeRun = intraRuns.find((r) => r.id === selectedRunId) ?? intraRuns[0] ?? null;

  async function handleRun(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!profileId) return;
    const tempNum = Number.parseFloat(temperature);
    await onRunIntra({
      name: name.trim() || `Intra ${repeatCount}x Stability`,
      stage,
      sourceKind,
      datasetId: sourceKind === 'GROUND_TRUTH' ? datasetId : undefined,
      modelProfileId: profileId,
      repeatCount,
      temperatureOverride: Number.isFinite(tempNum) ? tempNum : undefined,
    });
    setName('');
  }

  return (
    <div className="space-y-6 text-xs">
      <form onSubmit={(e) => void handleRun(e)} className={`${themeTokens.classes.surfaceCard} space-y-3`}>
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Same-Model R-Run Stability Benchmark</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <input aria-label="Intra-model run name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Run name (optional)" className={themeTokens.classes.input} />
          <select aria-label="Intra-model stage" value={stage} onChange={(e) => setStage(e.target.value as GroundTruthStage)} className={themeTokens.classes.input}>
            {STAGES.map((s) => <option key={s} value={s}>{formatGroundTruthStageLabel(s)}</option>)}
          </select>
          <select aria-label="Intra-model source" value={sourceKind} onChange={(e) => setSourceKind(e.target.value as BenchSourceKind)} className={themeTokens.classes.input}>
            <option value="GROUND_TRUTH">Source: Ground Truth</option>
            <option value="EDGE_CASES">Source: Edge Cases</option>
          </select>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
          {sourceKind === 'GROUND_TRUTH' && (
            <label className="block">
              <span className={themeTokens.classes.label}>Dataset</span>
              <select value={datasetId} onChange={(e) => setDatasetId(e.target.value)} className={themeTokens.classes.input}>
                {datasets.length === 0 ? <option value="">No datasets</option> : datasets.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.items.length})</option>)}
              </select>
            </label>
          )}
          <label className="block">
            <span className={themeTokens.classes.label}>Model profile</span>
            <select aria-label="Intra-model profile" value={profileId} onChange={(e) => setProfileId(e.target.value)} className={themeTokens.classes.input}>
              {modelProfiles.length === 0 ? <option value="">No profiles</option> : modelProfiles.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.modelId})</option>)}
            </select>
          </label>
          <label className="block">
            <span className={themeTokens.classes.label}>Repeats (R = 2–10)</span>
            <input aria-label="Repeat count R" type="number" min={2} max={10} value={repeatCount} onChange={(e) => setRepeatCount(Number(e.target.value) || 2)} className={themeTokens.classes.input} />
          </label>
          <label className="block">
            <span className={themeTokens.classes.label}>Temperature</span>
            <input aria-label="Temperature override" type="number" step="0.1" min={0} max={2} value={temperature} onChange={(e) => setTemperature(e.target.value)} className={themeTokens.classes.input} />
          </label>
        </div>
        <button type="submit" disabled={isReadOnly || benchBusy || !profileId || (sourceKind === 'GROUND_TRUTH' && !datasetId)} className={themeTokens.classes.buttonPrimary}>
          {benchBusy ? 'Running R-Run Bench...' : 'Run Stability Bench'}
        </button>
      </form>

      {intraRuns.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {intraRuns.map((r) => (
            <button key={r.id} type="button" onClick={() => setSelectedRunId(r.id)} className={`px-3 py-1.5 rounded border ${activeRun?.id === r.id ? 'border-[var(--primary)] bg-[var(--primary)]/10 font-semibold' : 'border-[var(--border-default)] bg-[var(--bg-surface)]'}`}>
              {r.name} · {(r.intraReport.exactStabilityRate * 100).toFixed(1)}% stable
            </button>
          ))}
        </div>
      )}

      {activeRun && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">{activeRun.name} — {activeRun.intraReport.modelLabel}</h3>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => exportIntraRunCsv(activeRun)} className={themeTokens.classes.buttonSecondary}>Export CSV</button>
              <button type="button" onClick={() => downloadConsistencyJson(`intra-stability-${activeRun.id}.json`, activeRun)} className={themeTokens.classes.buttonSecondary}>Export JSON</button>
              {!isReadOnly && (
                <button type="button" onClick={() => void onDeleteRun(activeRun.id)} className="text-[var(--status-error-text)] hover:underline">Delete Run</button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Exact Stability</div><div className="font-mono font-semibold text-base">{(activeRun.intraReport.exactStabilityRate * 100).toFixed(1)}%</div></div>
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Mean Pairwise</div><div className="font-mono font-semibold text-base">{(activeRun.intraReport.meanPairwiseAgreement * 100).toFixed(1)}%</div></div>
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Fleiss&apos; kappa</div><div className="font-mono font-semibold text-base">{activeRun.intraReport.fleissKappa ?? '—'}</div></div>
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Krippendorff&apos;s alpha</div><div className="font-mono font-semibold text-base">{activeRun.intraReport.krippendorffAlpha ?? '—'}</div></div>
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Unstable Items</div><div className="font-mono font-semibold text-base">{activeRun.intraReport.unstableItemIds.length}</div></div>
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Cost</div><div className="font-mono font-semibold text-base">${activeRun.intraReport.totalCostUsd.toFixed(4)}</div></div>
          </div>
          <div className="overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <th className="py-2 px-3">Paper</th>
                  <th className="py-2 px-3">Votes (R={activeRun.intraReport.repeatCount})</th>
                  <th className="py-2 px-3">Majority</th>
                  <th className="py-2 px-3">Flips</th>
                  <th className="py-2 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {activeRun.intraReport.items.map((it) => (
                  <tr key={it.itemId}>
                    <td className="py-2 px-3 font-medium text-[var(--text-primary)]">{it.title}</td>
                    <td className="py-2 px-3 font-mono">{it.votes.map((v) => (v === 'INCLUDE' ? 'Inc' : v === 'EXCLUDE' ? 'Exc' : 'Err')).join(' / ')}</td>
                    <td className="py-2 px-3 font-mono">{it.majorityDecision === 'INCLUDE' ? 'Include' : it.majorityDecision === 'EXCLUDE' ? 'Exclude' : 'Unparseable'}</td>
                    <td className="py-2 px-3 font-mono">{it.flipCount}</td>
                    <td className="py-2 px-3">
                      <span className={`px-2 py-0.5 rounded font-medium ${it.isUnstable ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'}`}>
                        {it.isUnstable ? 'Unstable' : 'Stable'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
