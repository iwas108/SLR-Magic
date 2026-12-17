'use client';

import * as React from 'react';
import { getProtocolCriteria } from '@/ui/lib/protocol-criteria';
import {
  buildExcludeSubFilterOptions,
  buildNeedsHumanSubFilterOptions,
} from '@/ui/lib/review-queue-subfilters';
import type {
  ProtocolVersionUiDto,
  ReviewQueueCountsUiDto,
  ReviewQueueFilterUi,
  ScreeningStageUi,
} from '@/ui/types';

export interface ReviewQueueSubFiltersProps {
  readonly stage: ScreeningStageUi;
  readonly filter: ReviewQueueFilterUi;
  readonly subFilter: string | null;
  readonly counts?: ReviewQueueCountsUiDto | null;
  readonly activeProtocol?: ProtocolVersionUiDto | null;
  readonly onSubFilterChange: (sub: string | null) => void;
}

export function ReviewQueueSubFilters({
  stage,
  filter,
  subFilter,
  counts,
  activeProtocol,
  onSubFilterChange,
}: ReviewQueueSubFiltersProps): React.ReactElement | null {
  const protocolCriteria = React.useMemo(
    () => getProtocolCriteria(activeProtocol),
    [activeProtocol]
  );

  if (filter === 'EXCLUDE') {
    const options = buildExcludeSubFilterOptions({
      stage,
      protocolCriteria,
      excludedByCode: counts?.excludedByCode,
      activeSubFilter: subFilter,
    });
    if (options.length === 0) return null;
    const activeOption = subFilter ? options.find((o) => o.id === subFilter) : null;

    return (
      <div className="space-y-1 pt-1">
        <div className="flex flex-wrap items-center gap-1">
          {options.map((c) => {
            const isSelected = subFilter === c.id;
            return (
              <button
                key={c.id ?? 'all'}
                type="button"
                aria-pressed={isSelected}
                data-testid={`review-subfilter-${c.id ?? 'all'}`}
                title={c.title ? `${c.code} · ${c.title}` : c.label}
                onClick={() => onSubFilterChange(c.id)}
                className={`px-1.5 py-0.5 rounded text-xs font-medium transition-colors cursor-pointer border ${
                  isSelected
                    ? 'bg-status-exclude-bg text-status-exclude-text border border-status-exclude-border ring-1 ring-status-exclude-border font-bold shadow-xs'
                    : 'bg-subtle text-muted hover:text-primary border-default'
                }`}
              >
                {c.label}
                {c.count !== null && <span className="ml-1 opacity-75">({c.count})</span>}
              </button>
            );
          })}
        </div>
        {activeOption?.title && (
          <p className="text-xs text-muted leading-snug">
            {activeOption.code} · {activeOption.title}
          </p>
        )}
      </div>
    );
  }

  if (filter === 'NEEDS_HUMAN') {
    const options = buildNeedsHumanSubFilterOptions({
      needsHumanByReason: counts?.needsHumanByReason,
      activeSubFilter: subFilter,
    });
    if (options.length === 0) return null;

    return (
      <div className="flex flex-wrap items-center gap-1 pt-1">
        {options.map((r) => {
          const isSelected = subFilter === r.id;
          return (
            <button
              key={r.id ?? 'all'}
              type="button"
              aria-pressed={isSelected}
              data-testid={`review-subfilter-${r.id ?? 'all'}`}
              onClick={() => onSubFilterChange(r.id)}
              className={`px-1.5 py-0.5 rounded text-xs font-medium transition-colors cursor-pointer border ${
                isSelected
                  ? 'bg-status-review-bg text-status-review-fg border-status-review-border font-semibold'
                  : 'bg-subtle text-muted hover:text-primary border-default'
              }`}
            >
              {r.label}
              {r.count !== null && <span className="ml-1 opacity-75">({r.count})</span>}
            </button>
          );
        })}
      </div>
    );
  }

  return null;
}
