'use client';

import React, { useMemo, useState } from 'react';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import type { SecondSourceCandidateItem, SecondSourceCandidateStatus } from '@/domain/snowballing/second-source-types';

type FilterKind = 'ALL' | SecondSourceCandidateStatus;

export function SnowballSecondSourceCandidates({
  items,
}: {
  readonly items: ReadonlyArray<SecondSourceCandidateItem>;
}): React.ReactElement {
  const [filter, setFilter] = useState<FilterKind>('ALL');
  const filtered = useMemo(
    () => (filter === 'ALL' ? items : items.filter((it) => it.dedupeStatus === filter)),
    [items, filter]
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Candidate Records ({filtered.length} / {items.length})
        </span>
        <select
          aria-label="Filter candidate status"
          value={filter}
          onChange={(e) => setFilter(e.target.value as FilterKind)}
          className="h-7 px-2 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)]"
        >
          <option value="ALL">All ({items.length})</option>
          <option value="NEW">New ({items.filter((i) => i.dedupeStatus === 'NEW').length})</option>
          <option value="ALREADY_PRESENT">Already in project ({items.filter((i) => i.dedupeStatus === 'ALREADY_PRESENT').length})</option>
          <option value="FILTERED_PROTOCOL_8">Protocol §8 filtered ({items.filter((i) => i.dedupeStatus === 'FILTERED_PROTOCOL_8').length})</option>
          <option value="MISSING_METADATA">Missing metadata ({items.filter((i) => i.dedupeStatus === 'MISSING_METADATA').length})</option>
        </select>
      </div>

      <div className="max-h-72 overflow-auto rounded border border-[var(--border-default)]">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <th className="py-1.5 px-2 font-semibold">Title &amp; DOI</th>
              <th className="py-1.5 px-2 font-semibold">Year</th>
              <th className="py-1.5 px-2 font-semibold">Sources</th>
              <th className="py-1.5 px-2 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {filtered.slice(0, 150).map((it) => (
              <tr key={it.doi}>
                <td className="py-1.5 px-2 max-w-[240px]">
                  <div className="font-medium text-[var(--text-primary)] truncate" title={it.metadata.title ?? '(No title)'}>
                    {it.metadata.title ?? '(No title)'}
                  </div>
                  <div className="font-mono text-[var(--text-tertiary)] truncate">
                    {it.doi.startsWith('nodoi:') ? 'No DOI' : it.doi}
                  </div>
                </td>
                <td className="py-1.5 px-2 font-mono">{it.metadata.year ?? '—'}</td>
                <td className="py-1.5 px-2 font-mono">
                  {it.sources.map((s) => (s === 'OPENCITATIONS' ? 'OC' : s === 'OPENALEX' ? 'OA' : 'S2')).join('+')}
                </td>
                <td className="py-1.5 px-2">
                  <StatusBadge
                    status={it.dedupeStatus === 'NEW' ? 'include' : it.dedupeStatus === 'ALREADY_PRESENT' ? 'neutral' : 'needs_review'}
                    label={it.dedupeStatus === 'NEW' ? 'New' : it.dedupeStatus === 'ALREADY_PRESENT' ? 'Existing' : it.dedupeStatus === 'FILTERED_PROTOCOL_8' ? 'Filtered §8' : 'No Meta'}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
