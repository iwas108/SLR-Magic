'use client';

import React from 'react';
import type { RunRecord } from '@/domain/screening/types';
import { themeTokens } from '@/ui/theme/tokens';

export function NewRunRepeatSampleFields({
  targetScope,
  primaryRunId,
  setPrimaryRunId,
  candidatePrimaryRuns,
  selectedPrimaryRun,
  computedRepeatSampleSize,
  primaryRecordCount,
  repeatSeedPlaceholder,
  sampleSeed,
  setSampleSeed,
  sampleSeedError,
  maxRecords,
  setMaxRecords,
  maxRecordsError,
}: {
  readonly targetScope: string;
  readonly primaryRunId: string;
  readonly setPrimaryRunId: (id: string) => void;
  readonly candidatePrimaryRuns: ReadonlyArray<RunRecord>;
  readonly selectedPrimaryRun: RunRecord | null;
  readonly computedRepeatSampleSize: number;
  readonly primaryRecordCount: number;
  readonly repeatSeedPlaceholder: string;
  readonly sampleSeed: string;
  readonly setSampleSeed: (v: string) => void;
  readonly sampleSeedError: string | null;
  readonly maxRecords: string;
  readonly setMaxRecords: (v: string) => void;
  readonly maxRecordsError: string | null;
}): React.ReactElement | null {
  if (targetScope === 'REPEAT_SAMPLE') {
    return (
      <>
        <div>
          <label className="block text-xs font-medium mb-1" htmlFor="primary-run-select">Primary run to repeat</label>
          <select id="primary-run-select" data-identifier="primary-run-select" value={primaryRunId} onChange={(e) => setPrimaryRunId(e.target.value)} className={themeTokens.classes.input}>
            {candidatePrimaryRuns.map((r) => (
              <option key={r.id} value={r.id}>{r.runKind} ({r.id.slice(-8)}) — {r.modelId} — {new Date(r.createdAt).toLocaleString()}</option>
            ))}
          </select>
          {candidatePrimaryRuns.length === 0 && (
            <span className="text-[11px] text-[var(--status-review-fg)] block mt-0.5">No primary runs available for this stage and protocol version.</span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1" htmlFor="run-max-records">Sample size (N)</label>
            <input
              id="run-max-records"
              type="text"
              readOnly
              value={selectedPrimaryRun ? `${computedRepeatSampleSize.toLocaleString()} of ${primaryRecordCount.toLocaleString()}` : '0 of 0'}
              className={`${themeTokens.classes.input} bg-[var(--bg-subtle)] cursor-not-allowed`}
            />
            <span className="text-[11px] text-[var(--text-secondary)] block mt-0.5">5% of the selected primary run rounded up.</span>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" htmlFor="run-sample-seed">Random seed</label>
            <input id="run-sample-seed" type="text" placeholder={repeatSeedPlaceholder} value={sampleSeed} onChange={(e) => setSampleSeed(e.target.value)} className={themeTokens.classes.input} />
            {sampleSeedError && <span className="text-[11px] text-[var(--status-error-text)] block mt-0.5">{sampleSeedError}</span>}
          </div>
        </div>
      </>
    );
  }

  if (targetScope === 'CUSTOM_LIMIT' || targetScope === 'RANDOM_SAMPLE') {
    return (
      <div className={targetScope === 'RANDOM_SAMPLE' ? 'grid grid-cols-2 gap-3' : ''}>
        <div>
          <label className="block text-xs font-medium mb-1" htmlFor="run-max-records">
            {targetScope === 'RANDOM_SAMPLE' ? 'Sample size (N)' : 'Max records (N)'}
          </label>
          <input id="run-max-records" type="number" min={1} value={maxRecords} onChange={(e) => setMaxRecords(e.target.value)} className={themeTokens.classes.input} />
          {maxRecordsError && <span className="text-[11px] text-[var(--status-error-text)] block mt-0.5">{maxRecordsError}</span>}
        </div>
        {targetScope === 'RANDOM_SAMPLE' && (
          <div>
            <label className="block text-xs font-medium mb-1" htmlFor="run-sample-seed">Random seed</label>
            <input id="run-sample-seed" type="text" value={sampleSeed} onChange={(e) => setSampleSeed(e.target.value)} className={themeTokens.classes.input} />
            {sampleSeedError && <span className="text-[11px] text-[var(--status-error-text)] block mt-0.5">{sampleSeedError}</span>}
          </div>
        )}
      </div>
    );
  }

  return null;
}
