'use client';

import React, { useMemo, useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type {
  SnowballAvailableBatchDto,
  SnowballDirection,
  SnowballSeedSummary,
} from '@/domain/snowballing/types';

interface SnowballBulkLinkPanelProps {
  readonly seeds: ReadonlyArray<SnowballSeedSummary>;
  readonly availableBatches: ReadonlyArray<SnowballAvailableBatchDto>;
  readonly busy: boolean;
  readonly onSubmit: (input: {
    assignments: ReadonlyArray<{ batchId: string; direction: SnowballDirection }>;
    seedSelectionMode: 'ALL_WITH_DOI' | 'EXPLICIT_IDS';
    seedRecordIds?: ReadonlyArray<string>;
    notes?: string;
  }) => Promise<boolean>;
  readonly onClose: () => void;
}

export function SnowballBulkLinkPanel({
  seeds,
  availableBatches,
  busy,
  onSubmit,
  onClose,
}: SnowballBulkLinkPanelProps): React.ReactElement {
  const defaultBackward = useMemo(
    () => availableBatches.find((b) => b.suggestedDirection === 'BACKWARD')?.batchId ?? '',
    [availableBatches]
  );
  const defaultForward = useMemo(
    () => availableBatches.find((b) => b.suggestedDirection === 'FORWARD')?.batchId ?? '',
    [availableBatches]
  );

  const [backwardBatchId, setBackwardBatchId] = useState(defaultBackward);
  const [forwardBatchId, setForwardBatchId] = useState(defaultForward);
  const [seedSelectionMode, setSeedSelectionMode] = useState<'ALL_WITH_DOI' | 'EXPLICIT_IDS'>('ALL_WITH_DOI');

  const seedsWithDoi = useMemo(
    () => seeds.filter((s) => Boolean(s.doi && s.doi.trim().length > 0)),
    [seeds]
  );
  const seedsWithoutDoi = useMemo(
    () => seeds.filter((s) => !s.doi || !s.doi.trim().length),
    [seeds]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    seedsWithDoi.map((s) => s.recordId)
  );
  const [notes, setNotes] = useState('');

  const toggleSeed = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const assignments: Array<{ batchId: string; direction: SnowballDirection }> = [];
    if (backwardBatchId) assignments.push({ batchId: backwardBatchId, direction: 'BACKWARD' });
    if (forwardBatchId) assignments.push({ batchId: forwardBatchId, direction: 'FORWARD' });
    if (assignments.length === 0) return;

    const ok = await onSubmit({
      assignments,
      seedSelectionMode,
      seedRecordIds: seedSelectionMode === 'EXPLICIT_IDS' ? selectedIds : undefined,
      notes: notes.trim() || undefined,
    });
    if (ok) onClose();
  };

  const canSubmit =
    !busy &&
    (Boolean(backwardBatchId) || Boolean(forwardBatchId)) &&
    (seedSelectionMode === 'ALL_WITH_DOI' ? seedsWithDoi.length > 0 : selectedIds.length > 0);

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 gap-4">
      <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Link bulk citation imports
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Mark confirmed Stage 2 seeds with a DOI as chased by existing bulk citation import batches. Records keep their existing source and arm; no re-import or PRISMA count change occurs.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2.5 shrink-0`}
        >
          Back to seed details
        </button>
      </div>

      {availableBatches.length === 0 ? (
        <div className="p-4 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
          No import batches found in this project yet.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--text-primary)]">
              Backward citation batch (BACKWARD)
              <select
                aria-label="Backward citation batch"
                value={backwardBatchId}
                onChange={(e) => setBackwardBatchId(e.target.value)}
                className={themeTokens.classes.input}
              >
                <option value="">(None)</option>
                {availableBatches.map((b) => (
                  <option key={`b-${b.batchId}`} value={b.batchId}>
                    {b.fileName} · {b.searchDate} · {b.batchId.slice(-8)} · {b.searchArm} ({b.rowsInFile} rows)
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--text-primary)]">
              Forward citation batch (FORWARD)
              <select
                aria-label="Forward citation batch"
                value={forwardBatchId}
                onChange={(e) => setForwardBatchId(e.target.value)}
                className={themeTokens.classes.input}
              >
                <option value="">(None)</option>
                {availableBatches.map((b) => (
                  <option key={`f-${b.batchId}`} value={b.batchId}>
                    {b.fileName} · {b.searchDate} · {b.batchId.slice(-8)} · {b.searchArm} ({b.rowsInFile} rows)
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-col gap-2 p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Seed set
            </span>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="radio"
                name="bulk-seed-mode"
                checked={seedSelectionMode === 'ALL_WITH_DOI'}
                onChange={() => setSeedSelectionMode('ALL_WITH_DOI')}
              />
              <span>All current includes with DOI ({seedsWithDoi.length} seeds)</span>
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="radio"
                name="bulk-seed-mode"
                checked={seedSelectionMode === 'EXPLICIT_IDS'}
                onChange={() => setSeedSelectionMode('EXPLICIT_IDS')}
              />
              <span>Select specific seeds with DOI</span>
            </label>

            {seedSelectionMode === 'EXPLICIT_IDS' && (
              <div className="max-h-40 overflow-y-auto divide-y divide-[var(--border-default)] border border-[var(--border-default)] rounded bg-[var(--bg-surface)] mt-1">
                {seedsWithDoi.map((s) => (
                  <label key={s.recordId} className="flex items-center gap-2 p-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(s.recordId)}
                      onChange={() => toggleSeed(s.recordId)}
                    />
                    <span className="truncate flex-1">{s.title}</span>
                    <span className="font-mono text-[var(--text-tertiary)] shrink-0">
                      {s.recordId.slice(-8)}
                    </span>
                  </label>
                ))}
              </div>
            )}

            {seedsWithoutDoi.length > 0 && (
              <div className="text-xs text-[var(--text-secondary)] mt-1 border-t border-[var(--border-default)] pt-2">
                <span className="font-semibold">Excluded (no DOI — remain not chased): </span>
                {seedsWithoutDoi.map((s) => `${s.recordId.slice(-8)} (${s.title.slice(0, 40)})`).join(', ')}
              </div>
            )}
          </div>

          <label className="flex flex-col gap-1 text-xs font-medium text-[var(--text-primary)]">
            Audit note (optional)
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Iteration 1 bulk Lens/OpenAlex citation chasing imports"
              className={themeTokens.classes.input}
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
            <button
              type="submit"
              disabled={!canSubmit}
              className={themeTokens.classes.buttonPrimary}
            >
              {busy ? 'Linking...' : 'Link bulk citation imports'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
