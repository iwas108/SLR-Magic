'use client';

import React, { useEffect, useState } from 'react';
import type { ModelProfile } from '@slr-magic/contracts';
import {
  formatEdgeCaseSeverityLabel,
  formatEdgeCaseSourceLabel,
  type EdgeCaseEntry,
  type EdgeCaseSeverity,
  type EdgeCaseSource,
} from '@/domain/consistency/edge-case-library';
import { formatTrapKindLabel, type TrapCandidate, type TrapScoringMode } from '@/domain/consistency/trap-finder';
import {
  formatGroundTruthStageLabel,
  type GroundTruthBinaryLabel,
  type GroundTruthDataset,
  type GroundTruthStage,
} from '@/domain/prompt-lab/ground-truth-types';
import { themeTokens } from '@/ui/theme/tokens';
import { downloadConsistencyJson, exportEdgeCasesCsv } from './consistencyCsvExport';

const STAGES: readonly GroundTruthStage[] = ['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4'];

export interface EdgeCaseAndTrapPanelProps {
  readonly edgeCases: readonly EdgeCaseEntry[];
  readonly datasets: readonly GroundTruthDataset[];
  readonly modelProfiles: readonly ModelProfile[];
  readonly traps: readonly TrapCandidate[];
  readonly trapMode: TrapScoringMode | null;
  readonly busy: boolean;
  readonly isReadOnly?: boolean;
  readonly onPin: (item: { title: string; abstract: string; stage: GroundTruthStage; expectedDecision?: GroundTruthBinaryLabel | null; source?: EdgeCaseSource; severity?: EdgeCaseSeverity; reason?: string; recordId?: string | null }) => Promise<unknown>;
  readonly onRemove: (id: string) => Promise<unknown>;
  readonly onHarvest: (stage: GroundTruthStage) => Promise<unknown>;
  readonly onExportGt: (stage: GroundTruthStage) => Promise<unknown>;
  readonly onFindTraps: (input: { stage: GroundTruthStage; datasetId?: string; embeddingProfileId?: string }) => Promise<unknown>;
}

export function EdgeCaseAndTrapPanel({
  edgeCases, datasets, modelProfiles, traps, trapMode, busy, isReadOnly = false,
  onPin, onRemove, onHarvest, onExportGt, onFindTraps,
}: EdgeCaseAndTrapPanelProps): React.ReactElement {
  const [stage, setStage] = useState<GroundTruthStage>('STAGE_1');
  const [stageFilter, setStageFilter] = useState<'ALL' | GroundTruthStage>('ALL');
  const [title, setTitle] = useState('');
  const [abstract, setAbstract] = useState('');
  const [expected, setExpected] = useState<'NONE' | GroundTruthBinaryLabel>('INCLUDE');
  const [severity, setSeverity] = useState<EdgeCaseSeverity>('HIGH');
  const [reason, setReason] = useState('');
  const [trapDatasetId, setTrapDatasetId] = useState(datasets[0]?.id ?? '');
  const [embeddingProfileId, setEmbeddingProfileId] = useState('');

  const embeddingProfiles = modelProfiles.filter((p) =>
    /embed|ollama|local|openai|gemini/i.test(`${p.provider} ${p.modelId}`)
  );
  const filteredEdgeCases = stageFilter === 'ALL' ? edgeCases : edgeCases.filter((e) => e.stage === stageFilter);

  useEffect(() => {
    if (!trapDatasetId && datasets[0]) setTrapDatasetId(datasets[0].id);
  }, [datasets, trapDatasetId]);

  async function handlePin(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!title.trim()) return;
    await onPin({
      title: title.trim(),
      abstract: abstract.trim(),
      stage,
      expectedDecision: expected === 'NONE' ? null : expected,
      severity,
      reason: reason.trim() || 'Manual edge case',
    });
    setTitle('');
    setAbstract('');
    setReason('');
  }

  return (
    <div className="space-y-6 text-xs">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={(e) => void handlePin(e)} className={`${themeTokens.classes.surfaceCard} space-y-3`}>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Pin Edge Case</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select aria-label="Edge case stage" value={stage} onChange={(e) => setStage(e.target.value as GroundTruthStage)} className={themeTokens.classes.input}>
              {STAGES.map((s) => <option key={s} value={s}>{formatGroundTruthStageLabel(s)}</option>)}
            </select>
            <select aria-label="Edge case expected label" value={expected} onChange={(e) => setExpected(e.target.value as 'NONE' | GroundTruthBinaryLabel)} className={themeTokens.classes.input}>
              <option value="INCLUDE">Expected: Include</option>
              <option value="EXCLUDE">Expected: Exclude</option>
              <option value="NONE">Expected: Unlabeled</option>
            </select>
            <select aria-label="Edge case severity" value={severity} onChange={(e) => setSeverity(e.target.value as EdgeCaseSeverity)} className={themeTokens.classes.input}>
              <option value="HIGH">High severity</option>
              <option value="MEDIUM">Medium severity</option>
              <option value="LOW">Low severity</option>
            </select>
          </div>
          <input aria-label="Edge case title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Paper title" className={themeTokens.classes.input} required />
          <textarea aria-label="Edge case abstract" rows={2} value={abstract} onChange={(e) => setAbstract(e.target.value)} placeholder="Abstract or boundary excerpt" className={themeTokens.classes.input} />
          <input aria-label="Edge case reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this is an edge case" className={themeTokens.classes.input} />
          <button type="submit" disabled={isReadOnly || busy || !title.trim()} className={themeTokens.classes.buttonPrimary}>Pin Edge Case</button>
        </form>

        <div className={`${themeTokens.classes.surfaceCard} space-y-3`}>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Auto-Harvest &amp; TF-IDF / Embedding Trap Finder</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={isReadOnly || busy} onClick={() => void onHarvest(stage)} className={themeTokens.classes.buttonSecondary}>
              Auto-Harvest Edge Cases
            </button>
            <button type="button" disabled={isReadOnly || busy} onClick={() => void onExportGt(stage)} className={themeTokens.classes.buttonSecondary}>
              Export Labeled to Ground Truth
            </button>
            <a href={`/?screen=prompt-lab&stage=${stage}`} className={themeTokens.classes.buttonSecondary}>
              Test Edge Cases in Prompt Lab
            </a>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[var(--border-default)]">
            <select aria-label="Trap finder dataset" value={trapDatasetId} onChange={(e) => setTrapDatasetId(e.target.value)} className={themeTokens.classes.input}>
              {datasets.length === 0 ? <option value="">No ground-truth dataset</option> : datasets.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.items.length})</option>)}
            </select>
            <select aria-label="Trap finder embedding profile" value={embeddingProfileId} onChange={(e) => setEmbeddingProfileId(e.target.value)} className={themeTokens.classes.input}>
              <option value="">Pure TF-IDF (no embedding call)</option>
              {embeddingProfiles.map((p) => <option key={p.id} value={p.id}>Hybrid: {p.label}</option>)}
            </select>
          </div>
          <button type="button" disabled={isReadOnly || busy || !trapDatasetId} onClick={() => void onFindTraps({ stage, datasetId: trapDatasetId, embeddingProfileId: embeddingProfileId || undefined })} className={themeTokens.classes.buttonPrimary}>
            Find Boundary Traps
          </button>
        </div>
      </div>

      {traps.length > 0 && (
        <section className={`${themeTokens.classes.surfaceCard} space-y-3`}>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Boundary Trap Candidates ({traps.length}) · {trapMode === 'HYBRID_EMBEDDING' ? 'Hybrid TF-IDF + Embeddings' : 'TF-IDF'}
          </h3>
          <div className="overflow-x-auto border border-[var(--border-default)] rounded">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <th className="py-2 px-3">Paper</th>
                  <th className="py-2 px-3">Trap Type</th>
                  <th className="py-2 px-3">Score</th>
                  <th className="py-2 px-3">Keywords</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {traps.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 px-3 font-medium text-[var(--text-primary)]">{t.title}</td>
                    <td className="py-2 px-3">{formatTrapKindLabel(t.trapKind)}</td>
                    <td className="py-2 px-3 font-mono">{t.trapScore.toFixed(3)}</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">{t.matchedKeywords.join(', ') || '—'}</td>
                    <td className="py-2 px-3 text-right">
                      <button type="button" disabled={isReadOnly || busy} onClick={() => void onPin({ title: t.title, abstract: t.abstract, stage, expectedDecision: t.currentLabel ?? null, source: 'TRAP_FINDER', severity: 'HIGH', reason: t.explanation, recordId: t.recordId })} className="text-[var(--primary)] hover:underline disabled:opacity-40">
                        Pin Trap
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className={`${themeTokens.classes.surfaceCard} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Pinned &amp; Harvested Edge Cases ({filteredEdgeCases.length})</h3>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Filter edge cases by stage" value={stageFilter} onChange={(e) => setStageFilter(e.target.value as 'ALL' | GroundTruthStage)} className={themeTokens.classes.input}>
              <option value="ALL">All Stages</option>
              {STAGES.map((s) => <option key={s} value={s}>{formatGroundTruthStageLabel(s)}</option>)}
            </select>
            <button type="button" disabled={filteredEdgeCases.length === 0} onClick={() => exportEdgeCasesCsv(filteredEdgeCases)} className={themeTokens.classes.buttonSecondary}>Export CSV</button>
            <button type="button" disabled={filteredEdgeCases.length === 0} onClick={() => downloadConsistencyJson('edge-cases.json', filteredEdgeCases)} className={themeTokens.classes.buttonSecondary}>Export JSON</button>
          </div>
        </div>
        {filteredEdgeCases.length === 0 ? (
          <p className="text-[var(--text-secondary)]">No edge cases yet. Pin a boundary paper, auto-harvest failures, or run Trap Finder above.</p>
        ) : (
          <div className="overflow-x-auto border border-[var(--border-default)] rounded">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <th className="py-2 px-3">Title</th>
                  <th className="py-2 px-3">Stage</th>
                  <th className="py-2 px-3">Source</th>
                  <th className="py-2 px-3">Severity</th>
                  <th className="py-2 px-3">Expected</th>
                  <th className="py-2 px-3">Reason</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {filteredEdgeCases.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 px-3 font-medium text-[var(--text-primary)]">{e.title}</td>
                    <td className="py-2 px-3 font-mono">{e.stage}</td>
                    <td className="py-2 px-3">{formatEdgeCaseSourceLabel(e.source)}</td>
                    <td className="py-2 px-3">{formatEdgeCaseSeverityLabel(e.severity)}</td>
                    <td className="py-2 px-3 font-mono">{e.expectedDecision === 'INCLUDE' ? 'Include' : e.expectedDecision === 'EXCLUDE' ? 'Exclude' : 'Unlabeled'}</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">{e.reason}</td>
                    <td className="py-2 px-3 text-right">
                      <button type="button" disabled={isReadOnly || busy} onClick={() => void onRemove(e.id)} className="text-[var(--status-error-text)] hover:underline disabled:opacity-40">Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
