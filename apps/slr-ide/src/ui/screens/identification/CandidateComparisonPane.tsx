'use client';

import React from 'react';
import { Badge } from '@/ui/components/Badge';
import type { DuplicateCandidateUiDto } from '@/ui/types';
import { PairCopyButton } from './PairCopyButton';

function FieldDiffRow({
  label,
  valueA,
  valueB,
  isMono = false,
}: {
  readonly label: string;
  readonly valueA: string | number | null | undefined;
  readonly valueB: string | number | null | undefined;
  readonly isMono?: boolean;
}): React.ReactElement {
  const strA = valueA ? String(valueA).trim() : '';
  const strB = valueB ? String(valueB).trim() : '';
  const isDifferent = strA.toLowerCase() !== strB.toLowerCase();

  return (
    <div className="grid grid-cols-2 gap-4 py-2 border-b border-default last:border-b-0 text-xs">
      <div
        className={`p-2 rounded ${
          isDifferent && strA ? 'bg-accent/10 border border-accent/20' : 'bg-subtle'
        }`}
      >
        <div className="text-muted font-medium mb-0.5">{label} (Record A)</div>
        <div className={`text-primary ${isMono ? 'font-mono' : ''} break-words`} data-identifier={isMono ? 'true' : undefined}>
          {strA || '—'}
        </div>
      </div>

      <div
        className={`p-2 rounded ${
          isDifferent && strB ? 'bg-accent/10 border border-accent/20' : 'bg-subtle'
        }`}
      >
        <div className="text-muted font-medium mb-0.5">{label} (Record B)</div>
        <div className={`text-primary ${isMono ? 'font-mono' : ''} break-words`} data-identifier={isMono ? 'true' : undefined}>
          {strB || '—'}
        </div>
      </div>
    </div>
  );
}

export function CandidateComparisonPane({
  candidate,
}: {
  readonly candidate: DuplicateCandidateUiDto;
}): React.ReactElement {
  return (
    <div
      tabIndex={0}
      aria-label="Candidate pair side-by-side comparison"
      className="flex flex-col h-full overflow-hidden focus:outline-none focus:ring-1 focus:ring-accent"
    >
      <div className="shrink-0 px-5 py-3 border-b border-default bg-surface flex items-center justify-between gap-3 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <Badge variant="outline" className="text-xs shrink-0">
            Pair Similarity: {Math.round(candidate.similarityScore * 100)}%
          </Badge>
          <span className="text-xs text-muted truncate">
            Target Canonical ID: <span data-identifier="true">{candidate.recordA.id.slice(-8)}</span> vs Duplicate ID:{' '}
            <span data-identifier="true">{candidate.recordB.id.slice(-8)}</span>
          </span>
        </div>
        <PairCopyButton candidate={candidate} />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
        <div className="space-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Bibliographic Fields &amp; Diffs
          </h3>
          <FieldDiffRow
            label="Title"
            valueA={candidate.recordA.title}
            valueB={candidate.recordB.title}
          />
          <FieldDiffRow
            label="Authors"
            valueA={candidate.recordA.authors}
            valueB={candidate.recordB.authors}
          />
          <FieldDiffRow
            label="Year"
            valueA={candidate.recordA.year}
            valueB={candidate.recordB.year}
            isMono
          />
          <FieldDiffRow
            label="DOI"
            valueA={candidate.recordA.doi}
            valueB={candidate.recordB.doi}
            isMono
          />
          <FieldDiffRow
            label="Venue"
            valueA={candidate.recordA.venue}
            valueB={candidate.recordB.venue}
          />
          <FieldDiffRow
            label="Databases"
            valueA={candidate.provenanceA.foundInDbs.join(', ')}
            valueB={candidate.provenanceB.foundInDbs.join(', ')}
          />
          <FieldDiffRow
            label="Search Arms"
            valueA={candidate.provenanceA.searchArms.join(', ')}
            valueB={candidate.provenanceB.searchArms.join(', ')}
            isMono
          />
        </div>

        <div className="space-y-2 pt-2 border-t border-default">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Abstracts Side-by-Side
          </h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="p-3.5 rounded border border-default bg-subtle text-xs leading-[1.6] whitespace-pre-wrap text-primary max-w-[80ch]">
              <span className="font-semibold block mb-1 text-muted">Record A Abstract:</span>
              {candidate.recordA.abstract || 'No abstract recorded.'}
            </div>
            <div className="p-3.5 rounded border border-default bg-subtle text-xs leading-[1.6] whitespace-pre-wrap text-primary max-w-[80ch]">
              <span className="font-semibold block mb-1 text-muted">Record B Abstract:</span>
              {candidate.recordB.abstract || 'No abstract recorded.'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
