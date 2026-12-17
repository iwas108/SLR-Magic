'use client';

import React, { useState } from 'react';
import {
  formatGroundTruthSourceLabel,
  formatGroundTruthStageLabel,
  type GroundTruthBinaryLabel,
  type GroundTruthDataset,
  type GroundTruthStage,
} from '@/domain/prompt-lab/ground-truth-types';
import { themeTokens } from '@/ui/theme/tokens';

const STAGE_OPTIONS: readonly GroundTruthStage[] = ['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4'];

export interface GroundTruthManagerPanelProps {
  readonly datasets: readonly GroundTruthDataset[];
  readonly activeDataset: GroundTruthDataset | null;
  readonly onSelectDataset: (id: string) => void;
  readonly busy: boolean;
  readonly onCreateDataset: (input: { name: string; description?: string; stage: GroundTruthStage; source?: 'MANUAL' | 'CSV_IMPORT' | 'JSON_IMPORT'; items?: readonly unknown[]; csvText?: string }) => Promise<unknown>;
  readonly onSyncHuman: (stage: GroundTruthStage, opts?: { name?: string; includeTrackA?: boolean; includeTrackB?: boolean; includeReviewDecisions?: boolean }) => Promise<unknown>;
  readonly onAddItem: (datasetId: string, item: { id?: string; title: string; abstract: string; expectedDecision: GroundTruthBinaryLabel; expectedExclusionCodes?: readonly string[]; rationale?: string }) => Promise<unknown>;
  readonly onRemoveItem: (datasetId: string, itemId: string) => Promise<unknown>;
  readonly onDeleteDataset: (datasetId: string) => Promise<unknown>;
}

export function GroundTruthManagerPanel({
  datasets, activeDataset, onSelectDataset, busy,
  onCreateDataset, onSyncHuman, onAddItem, onRemoveItem, onDeleteDataset,
}: GroundTruthManagerPanelProps): React.ReactElement {
  const [name, setName] = useState('');
  const [stage, setStage] = useState<GroundTruthStage>('STAGE_1');
  const [csvText, setCsvText] = useState('');
  const [syncStage, setSyncStage] = useState<GroundTruthStage>('STAGE_1');
  const [includeTrackA, setIncludeTrackA] = useState(true);
  const [includeTrackB, setIncludeTrackB] = useState(true);
  const [includeReviewDecisions, setIncludeReviewDecisions] = useState(true);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemTitle, setItemTitle] = useState('');
  const [itemAbstract, setItemAbstract] = useState('');
  const [itemDecision, setItemDecision] = useState<GroundTruthBinaryLabel>('INCLUDE');
  const [itemCodes, setItemCodes] = useState('');
  const [itemRationale, setItemRationale] = useState('');
  const [confirmDeleteDs, setConfirmDeleteDs] = useState(false);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const baseName = file.name.replace(/\.(csv|json)$/i, '');
    if (!name.trim()) setName(baseName);
    if (file.name.toLowerCase().endsWith('.json')) {
      try {
        const parsed = JSON.parse(text) as unknown;
        const items = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown[] }).items) ? (parsed as { items: unknown[] }).items : []);
        if (items.length > 0) {
          await onCreateDataset({ name: name.trim() || baseName, stage, source: 'JSON_IMPORT', items });
          setName('');
        }
      } catch {
        setCsvText(text);
      }
    } else {
      setCsvText(text);
    }
    e.target.value = '';
  }

  async function handleCreate(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!name.trim()) return;
    await onCreateDataset({ name: name.trim(), stage, csvText: csvText.trim() || undefined });
    setName('');
    setCsvText('');
  }

  async function handleAddItem(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!activeDataset || !itemTitle.trim()) return;
    const codes = itemCodes.split(',').map((c) => c.trim()).filter(Boolean);
    await onAddItem(activeDataset.id, {
      ...(editingItemId ? { id: editingItemId } : {}),
      title: itemTitle.trim(),
      abstract: itemAbstract.trim(),
      expectedDecision: itemDecision,
      ...(codes.length > 0 ? { expectedExclusionCodes: codes } : {}),
      rationale: itemRationale.trim() || undefined,
    });
    setEditingItemId(null);
    setItemTitle('');
    setItemAbstract('');
    setItemCodes('');
    setItemRationale('');
  }

  return (
    <div className="space-y-6 text-xs">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={(e) => void handleCreate(e)} className={`${themeTokens.classes.surfaceCard} space-y-3`}>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Import CSV or Create Gold-Standard Dataset</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label htmlFor="gt-name" className={themeTokens.classes.label}>Dataset name</label>
              <input id="gt-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Clinical Pilot 50" className={themeTokens.classes.input} required />
            </div>
            <div>
              <label htmlFor="gt-stage" className={themeTokens.classes.label}>Target stage</label>
              <select id="gt-stage" value={stage} onChange={(e) => setStage(e.target.value as GroundTruthStage)} className={themeTokens.classes.input}>
                {STAGE_OPTIONS.map((s) => <option key={s} value={s}>{formatGroundTruthStageLabel(s)}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="gt-csv" className={themeTokens.classes.label}>CSV rows (optional — columns: title, abstract, expected_decision, rationale)</label>
            <textarea id="gt-csv" rows={4} value={csvText} onChange={(e) => setCsvText(e.target.value)} placeholder={'title,abstract,expected_decision,rationale\n"Paper A","Clinical trial...",INCLUDE,"Meets PICO"'} className={`${themeTokens.classes.input} font-mono`} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy || !name.trim()} className={themeTokens.classes.buttonPrimary}>
              {csvText.trim() ? 'Import CSV Dataset' : 'Create Empty Dataset'}
            </button>
            <label className={`${themeTokens.classes.buttonSecondary} cursor-pointer`}>
              Upload .csv / .json
              <input type="file" accept=".csv,.json" onChange={(e) => void handleFileUpload(e)} className="hidden" />
            </label>
          </div>
        </form>

        <div className={`${themeTokens.classes.surfaceCard} space-y-3`}>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Sync Verified Human Labels (Track A / Track B / Review)</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Pulls authoritative human-verified screening decisions from Track A consensus, Track B blind calibration, and IDE human review into a locked evaluation benchmark.
          </p>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={includeTrackA} onChange={(e) => setIncludeTrackA(e.target.checked)} />
              <span>Track A Consensus</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={includeTrackB} onChange={(e) => setIncludeTrackB(e.target.checked)} />
              <span>Track B</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={includeReviewDecisions} onChange={(e) => setIncludeReviewDecisions(e.target.checked)} />
              <span>Human Review / Coding</span>
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="gt-sync-stage" className={themeTokens.classes.label}>Stage</label>
              <select id="gt-sync-stage" value={syncStage} onChange={(e) => setSyncStage(e.target.value as GroundTruthStage)} className={themeTokens.classes.input}>
                {STAGE_OPTIONS.map((s) => <option key={s} value={s}>{formatGroundTruthStageLabel(s)}</option>)}
              </select>
            </div>
            <button
              type="button"
              disabled={busy || (!includeTrackA && !includeTrackB && !includeReviewDecisions)}
              onClick={() => void onSyncHuman(syncStage, { includeTrackA, includeTrackB, includeReviewDecisions })}
              className={themeTokens.classes.buttonSecondary}
            >
              Sync Human Labels
            </button>
          </div>
        </div>
      </div>

      <section className={`${themeTokens.classes.surfaceCard} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Saved Ground-Truth Datasets ({datasets.length})</h2>
          {activeDataset && (
            confirmDeleteDs ? (
              <div className="flex items-center gap-1.5">
                <button type="button" disabled={busy} onClick={() => { setConfirmDeleteDs(false); void onDeleteDataset(activeDataset.id); }} className="px-2.5 py-1 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-xs font-semibold text-[var(--status-error-text)]">
                  Confirm Delete?
                </button>
                <button type="button" onClick={() => setConfirmDeleteDs(false)} className="px-2.5 py-1 rounded border border-[var(--border-default)] text-xs">
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" disabled={busy} onClick={() => setConfirmDeleteDs(true)} className="px-2.5 py-1 rounded border border-[var(--status-error-border)] text-xs text-[var(--status-error-text)]">
                Delete Dataset
              </button>
            )
          )}
        </div>
        {datasets.length === 0 ? (
          <p className="text-[var(--text-secondary)]">No ground-truth datasets yet. Import a CSV or sync human-verified decisions above.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {datasets.map((ds) => (
              <button
                key={ds.id}
                type="button"
                onClick={() => onSelectDataset(ds.id)}
                className={`px-3 py-1.5 rounded border text-left ${
                  activeDataset?.id === ds.id
                    ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text-primary)] font-semibold'
                    : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {ds.name} ({ds.items.length}) · {formatGroundTruthStageLabel(ds.stage)} · {formatGroundTruthSourceLabel(ds.source)}
              </button>
            ))}
          </div>
        )}

        {activeDataset && (
          <div className="space-y-4 pt-2 border-t border-[var(--border-default)]">
            <form onSubmit={(e) => void handleAddItem(e)} className="grid grid-cols-1 md:grid-cols-6 gap-2 items-end">
              <input aria-label="Ground-truth paper title" value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} placeholder="Paper title" className={themeTokens.classes.input} required />
              <input aria-label="Ground-truth abstract" value={itemAbstract} onChange={(e) => setItemAbstract(e.target.value)} placeholder="Abstract / excerpt" className={themeTokens.classes.input} />
              <select aria-label="Ground-truth expected decision" value={itemDecision} onChange={(e) => setItemDecision(e.target.value as GroundTruthBinaryLabel)} className={themeTokens.classes.input}>
                <option value="INCLUDE">Expected: Include</option>
                <option value="EXCLUDE">Expected: Exclude</option>
              </select>
              <input aria-label="Expected exclusion codes" value={itemCodes} onChange={(e) => setItemCodes(e.target.value)} placeholder="Exclusion codes (EC1, EC2)" className={themeTokens.classes.input} />
              <input aria-label="Ground-truth rationale" value={itemRationale} onChange={(e) => setItemRationale(e.target.value)} placeholder="Rationale (optional)" className={themeTokens.classes.input} />
              <div className="flex gap-1">
                <button type="submit" disabled={busy || !itemTitle.trim()} className={themeTokens.classes.buttonSecondary}>{editingItemId ? 'Save' : 'Add Item'}</button>
                {editingItemId && (
                  <button type="button" onClick={() => { setEditingItemId(null); setItemTitle(''); setItemAbstract(''); setItemCodes(''); setItemRationale(''); }} className="px-2 py-1 rounded border border-[var(--border-default)] text-xs">Cancel</button>
                )}
              </div>
            </form>

            <div className="overflow-x-auto border border-[var(--border-default)] rounded">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                    <th className="py-2 px-3">Title</th>
                    <th className="py-2 px-3">Expected</th>
                    <th className="py-2 px-3">Rationale</th>
                    <th className="py-2 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {activeDataset.items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 px-3 font-medium text-[var(--text-primary)]">{item.title}</td>
                      <td className="py-2 px-3 font-mono">{item.expectedDecision === 'INCLUDE' ? 'Include' : 'Exclude'}</td>
                      <td className="py-2 px-3 text-[var(--text-secondary)]">{item.rationale ?? '—'}</td>
                      <td className="py-2 px-3 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingItemId(item.id);
                            setItemTitle(item.title);
                            setItemAbstract(item.abstract);
                            setItemDecision(item.expectedDecision);
                            setItemCodes((item.expectedExclusionCodes ?? []).join(', '));
                            setItemRationale(item.rationale ?? '');
                          }}
                          className="text-[var(--primary)] hover:underline"
                        >
                          Edit
                        </button>
                        <button type="button" disabled={busy} onClick={() => void onRemoveItem(activeDataset.id, item.id)} className="text-[var(--status-error-text)] hover:underline">
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
