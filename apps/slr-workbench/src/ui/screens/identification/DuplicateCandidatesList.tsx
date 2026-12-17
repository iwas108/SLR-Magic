'use client';

import React from 'react';
import type { DuplicateCandidateUiDto } from '@/ui/types';
import { StatusBadge } from '@/ui/primitives/StatusBadge';

export interface DuplicateCandidatesListProps {
  readonly candidates: readonly DuplicateCandidateUiDto[];
  readonly selectedIdx: number;
  readonly onSelectCandidate: (idx: number) => void;
}

export function DuplicateCandidatesList({
  candidates,
  selectedIdx,
  onSelectCandidate,
}: DuplicateCandidatesListProps): React.ReactElement {
  if (candidates.length === 0) {
    return (
      <div className="p-4 text-xs text-muted text-center">
        No unresolved fuzzy duplicate candidates found above the similarity threshold.
      </div>
    );
  }

  return (
    <div
      role="listbox"
      aria-label="Fuzzy duplicate candidate pairs"
      className="flex flex-col divide-y divide-default overflow-y-auto h-full"
    >
      {candidates.map((c, idx) => {
        const isSelected = idx === selectedIdx;
        const scorePct = `${Math.round(c.similarityScore * 100)} %`;

        return (
          <button
            key={`${c.recordA.id}-${c.recordB.id}`}
            type="button"
            role="option"
            aria-selected={isSelected}
            onClick={() => onSelectCandidate(idx)}
            className={`p-3 text-left transition-colors flex flex-col gap-1.5 cursor-pointer select-none ${
              isSelected
                ? 'bg-subtle border-l-2 border-accent'
                : 'hover:bg-subtle/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted">
                Pair #{idx + 1}
              </span>
              <StatusBadge
                status={c.similarityScore >= 0.85 ? 'needs_review' : 'neutral'}
                label={scorePct}
              />
            </div>

            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-semibold text-primary truncate leading-tight">
                {c.recordA.title}
              </div>
              <div className="text-xs text-secondary truncate leading-tight">
                vs {c.recordB.title}
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-muted">
              <span>{c.recordA.year ?? '—'} vs {c.recordB.year ?? '—'}</span>
              <span>&middot;</span>
              <span className="truncate">
                {c.provenanceA.foundInDbs[0] ?? 'DB'} / {c.provenanceB.foundInDbs[0] ?? 'DB'}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
