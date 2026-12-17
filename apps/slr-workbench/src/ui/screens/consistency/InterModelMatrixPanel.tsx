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
import { downloadConsistencyJson, exportInterRunCsv } from './consistencyCsvExport';

const STAGES: readonly GroundTruthStage[] = ['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4'];

export interface InterModelMatrixPanelProps {
  readonly runs: readonly ConsistencyBenchRun[];
  readonly modelProfiles: readonly ModelProfile[];
  readonly datasets: readonly GroundTruthDataset[];
  readonly benchBusy: boolean;
  readonly isReadOnly?: boolean;
  readonly onRunInter: (input: { name: string; stage: GroundTruthStage; sourceKind: BenchSourceKind; datasetId?: string; modelProfileIds: readonly string[]; enforceSamePeerClass: boolean }) => Promise<unknown>;
  readonly onDeleteRun: (runId: string) => Promise<unknown>;
  readonly onPinEdgeCase?: (item: { title: string; abstract: string; stage: GroundTruthStage; expectedDecision?: 'INCLUDE' | 'EXCLUDE' | null; source?: 'CONSISTENCY_DISAGREEMENT'; severity?: 'HIGH'; reason?: string; recordId?: string | null }) => Promise<unknown>;
}

export function InterModelMatrixPanel({
  runs, modelProfiles, datasets, benchBusy, isReadOnly = false, onRunInter, onDeleteRun, onPinEdgeCase,
}: InterModelMatrixPanelProps): React.ReactElement {
  const interRuns = runs.filter((r): r is Extract<ConsistencyBenchRun, { kind: 'INTER_MATRIX' }> => r.kind === 'INTER_MATRIX');
  const [name, setName] = useState('');
  const [stage, setStage] = useState<GroundTruthStage>('STAGE_1');
  const [sourceKind, setSourceKind] = useState<BenchSourceKind>('GROUND_TRUTH');
  const [datasetId, setDatasetId] = useState(datasets[0]?.id ?? '');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [enforcePeer, setEnforcePeer] = useState(true);
  const [selectedRunId, setSelectedRunId] = useState(interRuns[0]?.id ?? '');

  useEffect(() => {
    if (!datasetId && datasets[0]) setDatasetId(datasets[0].id);
  }, [datasets, datasetId]);
  useEffect(() => {
    if (selectedIds.length === 0 && modelProfiles.length >= 2) {
      setSelectedIds(modelProfiles.slice(0, 2).map((p) => p.id));
    }
  }, [modelProfiles, selectedIds.length]);
  useEffect(() => {
    if (interRuns.length > 0 && !interRuns.some((r) => r.id === selectedRunId)) {
      setSelectedRunId(interRuns[0]!.id);
    }
  }, [interRuns, selectedRunId]);

  const activeRun = interRuns.find((r) => r.id === selectedRunId) ?? interRuns[0] ?? null;

  function toggleProfile(id: string): void {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleRun(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (selectedIds.length < 2) return;
    await onRunInter({
      name: name.trim() || `${selectedIds.length}-Model Matrix`,
      stage,
      sourceKind,
      datasetId: sourceKind === 'GROUND_TRUTH' ? datasetId : undefined,
      modelProfileIds: selectedIds,
      enforceSamePeerClass: enforcePeer,
    });
    setName('');
  }

  return (
    <div className="space-y-6 text-xs">
      <form onSubmit={(e) => void handleRun(e)} className={`${themeTokens.classes.surfaceCard} space-y-3`}>
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">K-Model Inter-Model Comparison Matrix</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
          <input aria-label="Inter-model run name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Matrix name (optional)" className={themeTokens.classes.input} />
          <select aria-label="Inter-model stage" value={stage} onChange={(e) => setStage(e.target.value as GroundTruthStage)} className={themeTokens.classes.input}>
            {STAGES.map((s) => <option key={s} value={s}>{formatGroundTruthStageLabel(s)}</option>)}
          </select>
          <select aria-label="Inter-model source" value={sourceKind} onChange={(e) => setSourceKind(e.target.value as BenchSourceKind)} className={themeTokens.classes.input}>
            <option value="GROUND_TRUTH">Source: Ground Truth</option>
            <option value="EDGE_CASES">Source: Edge Cases</option>
          </select>
          {sourceKind === 'GROUND_TRUTH' && (
            <select aria-label="Inter-model dataset" value={datasetId} onChange={(e) => setDatasetId(e.target.value)} className={themeTokens.classes.input}>
              {datasets.length === 0 ? <option value="">No datasets</option> : datasets.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.items.length})</option>)}
            </select>
          )}
        </div>
        <div className="space-y-1.5">
          <span className={themeTokens.classes.label}>Select K &gt;= 2 Model Profiles</span>
          <div className="flex flex-wrap gap-3">
            {modelProfiles.map((p) => (
              <label key={p.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] cursor-pointer">
                <input type="checkbox" checked={selectedIds.includes(p.id)} onChange={() => toggleProfile(p.id)} />
                <span>{p.label} ({p.peerClass})</span>
              </label>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={enforcePeer} onChange={(e) => setEnforcePeer(e.target.checked)} />
          <span>Enforce Track B same-peer-class eligibility check</span>
        </label>
        <button type="submit" disabled={isReadOnly || benchBusy || selectedIds.length < 2 || (sourceKind === 'GROUND_TRUTH' && !datasetId)} className={themeTokens.classes.buttonPrimary}>
          {benchBusy ? 'Running K-Model Matrix...' : 'Run K-Model Matrix'}
        </button>
      </form>

      {interRuns.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {interRuns.map((r) => (
            <button key={r.id} type="button" onClick={() => setSelectedRunId(r.id)} className={`px-3 py-1.5 rounded border ${activeRun?.id === r.id ? 'border-[var(--primary)] bg-[var(--primary)]/10 font-semibold' : 'border-[var(--border-default)] bg-[var(--bg-surface)]'}`}>
              {r.name} · {(r.interReport.unanimousAgreementRate * 100).toFixed(1)}% unanimous
            </button>
          ))}
        </div>
      )}

      {activeRun && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">{activeRun.name}</h3>
              <span className={`px-2 py-0.5 rounded font-medium ${activeRun.interReport.samePeerClassEligible ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
                {activeRun.interReport.samePeerClassEligible ? 'Track B Peer-Class Eligible' : 'Mixed Peer Class'}
              </span>
              <span className="font-mono text-xs px-2 py-0.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] select-all" title="Copyable Track B runGroupId">
                runGroupId: {activeRun.id}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a href="/?screen=validation" className={themeTokens.classes.buttonSecondary}>Open in Track B Validation</a>
              <button type="button" onClick={() => exportInterRunCsv(activeRun)} className={themeTokens.classes.buttonSecondary}>Export CSV</button>
              <button type="button" onClick={() => downloadConsistencyJson(`inter-matrix-${activeRun.id}.json`, activeRun)} className={themeTokens.classes.buttonSecondary}>Export JSON</button>
              {!isReadOnly && (
                <button type="button" onClick={() => void onDeleteRun(activeRun.id)} className="text-[var(--status-error-text)] hover:underline">Delete Run</button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Unanimous</div><div className="font-mono font-semibold text-base">{(activeRun.interReport.unanimousAgreementRate * 100).toFixed(1)}%</div></div>
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Fleiss&apos; kappa</div><div className="font-mono font-semibold text-base">{activeRun.interReport.fleissKappa ?? '—'}</div></div>
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Krippendorff&apos;s alpha</div><div className="font-mono font-semibold text-base">{activeRun.interReport.krippendorffAlpha ?? '—'}</div></div>
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Disagreements</div><div className="font-mono font-semibold text-base">{activeRun.interReport.disagreementItemIds.length}</div></div>
            <div className={themeTokens.classes.surfaceCardCompact}><div className="text-[var(--text-secondary)]">Total Cost</div><div className="font-mono font-semibold text-base">${activeRun.interReport.totalCostUsd.toFixed(4)}</div></div>
          </div>
          <div className="overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <th className="py-2 px-3">Model Pair</th>
                  <th className="py-2 px-3">Agreement</th>
                  <th className="py-2 px-3">Cohen&apos;s kappa</th>
                  <th className="py-2 px-3">Disagreements</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {activeRun.interReport.pairwiseMatrix.map((pw) => (
                  <tr key={`${pw.modelAId}-${pw.modelBId}`}>
                    <td className="py-2 px-3 font-medium">{pw.modelALabel} vs {pw.modelBLabel}</td>
                    <td className="py-2 px-3 font-mono">{(pw.percentAgreement * 100).toFixed(1)}%</td>
                    <td className="py-2 px-3 font-mono">{pw.cohensKappa ?? '—'}</td>
                    <td className="py-2 px-3 font-mono">{pw.disagreementCount} / {pw.comparedCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <th className="py-2 px-3">Model</th>
                  <th className="py-2 px-3">Peer Class</th>
                  <th className="py-2 px-3">Recall</th>
                  <th className="py-2 px-3">Precision</th>
                  <th className="py-2 px-3">F1</th>
                  <th className="py-2 px-3">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {activeRun.interReport.modelScoreboard.map((m) => (
                  <tr key={m.modelProfileId}>
                    <td className="py-2 px-3 font-medium">{m.modelLabel}</td>
                    <td className="py-2 px-3">{m.peerClass}</td>
                    <td className="py-2 px-3 font-mono">{m.recallVsGroundTruth !== null ? `${(m.recallVsGroundTruth * 100).toFixed(1)}%` : '—'}</td>
                    <td className="py-2 px-3 font-mono">{m.precisionVsGroundTruth !== null ? `${(m.precisionVsGroundTruth * 100).toFixed(1)}%` : '—'}</td>
                    <td className="py-2 px-3 font-mono">{m.f1VsGroundTruth !== null ? `${(m.f1VsGroundTruth * 100).toFixed(1)}%` : '—'}</td>
                    <td className="py-2 px-3 font-mono">${m.totalCostUsd.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <th className="py-2 px-3">Paper Disagreement Drilldown ({activeRun.interReport.disagreementItemIds.length})</th>
                  <th className="py-2 px-3">Model Votes</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {activeRun.interReport.items.filter((it) => !it.isUnanimous).map((it) => (
                  <tr key={it.itemId}>
                    <td className="py-2 px-3 font-medium text-[var(--text-primary)]">{it.title}</td>
                    <td className="py-2 px-3 font-mono text-[var(--text-secondary)]">
                      {activeRun.interReport.modelProfileIds.map((m) => `${m}: ${it.decisionsByModel[m] ?? 'ERR'}`).join(' | ')}
                    </td>
                    <td className="py-2 px-3 text-right">
                      {!isReadOnly && onPinEdgeCase && (
                        <button
                          type="button"
                          onClick={() => void onPinEdgeCase({
                            title: it.title, abstract: '', stage: activeRun.stage, expectedDecision: it.expectedDecision ?? null,
                            source: 'CONSISTENCY_DISAGREEMENT', severity: 'HIGH', reason: `Inter-model disagreement in "${activeRun.name}"`, recordId: it.itemId,
                          })}
                          className="text-[var(--primary)] hover:underline"
                        >
                          Pin as Edge Case
                        </button>
                      )}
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
