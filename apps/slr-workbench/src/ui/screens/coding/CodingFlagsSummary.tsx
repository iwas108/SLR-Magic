'use client';

import React, { useState } from 'react';
import { ArrowDownRight } from 'lucide-react';
import type { CodingValidationFlag } from '@/domain/coding/types';
import { ENUM_DISPLAY_LABELS } from '@/ui/lib/enum-labels';

function computeOccurrenceIndices(flags: readonly CodingValidationFlag[]): readonly number[] {
  const counts = new Map<string, number>();
  return flags.map((f) => {
    const key = `${f.fieldId ?? ''}|${f.rule}|${f.message}`;
    const idx = counts.get(key) ?? 0;
    counts.set(key, idx + 1);
    return idx;
  });
}

export function CodingFlagsSummary({
  incompleteFlags,
  showFlags,
  onSelectFlag,
}: {
  readonly incompleteFlags: readonly CodingValidationFlag[];
  readonly showFlags: readonly CodingValidationFlag[];
  readonly onSelectFlag?: (flag: CodingValidationFlag, occurrenceIndex: number) => void;
}): React.ReactElement {
  const [showAllFlags, setShowAllFlags] = useState(false);
  const incompleteOcc = computeOccurrenceIndices(incompleteFlags);
  const showOcc = computeOccurrenceIndices(showFlags);
  const visibleFlags = showAllFlags ? showFlags : showFlags.slice(0, 8);

  return (
    <>
      {incompleteFlags.length > 0 && (
        <div
          data-testid="coding-incomplete-flags-box"
          className="p-3 rounded border border-status-error-border bg-status-error-bg text-status-error-text space-y-1 text-xs"
        >
          <div className="font-semibold">
            Required fields to complete before saving ({incompleteFlags.length})
          </div>
          <ul className="list-disc pl-4 space-y-0.5">
            {incompleteFlags.slice(0, 8).map((f, i) => (
              <li key={i}>
                <button
                  type="button"
                  data-testid="coding-flag-jump-btn"
                  title="Click to jump to field"
                  onClick={() => onSelectFlag?.(f, incompleteOcc[i] ?? 0)}
                  className="inline-flex items-start gap-1 text-left w-full rounded px-1 py-0.5 -mx-1 hover:bg-surface/40 transition-colors cursor-pointer"
                >
                  <span className="flex-1 min-w-0">
                    <code data-identifier="true" className="font-sans">{f.message}</code>
                  </span>
                  <ArrowDownRight className="h-3.5 w-3.5 shrink-0 mt-0.5 opacity-75" />
                </button>
              </li>
            ))}
          </ul>
          {incompleteFlags.length > 8 && <div>(+{incompleteFlags.length - 8} more)</div>}
        </div>
      )}

      {showFlags.length > 0 && (
        <div
          data-testid="coding-validation-flags-box"
          className="p-3 rounded border border-status-review-border bg-subtle space-y-1 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-primary">
              Validation &amp; consistency flags ({showFlags.length})
            </span>
            {showFlags.length > 8 && (
              <button
                type="button"
                data-testid="coding-toggle-all-flags-btn"
                onClick={() => setShowAllFlags((prev) => !prev)}
                className="text-xs text-accent underline hover:opacity-80 cursor-pointer"
              >
                {showAllFlags ? 'Show fewer' : `Show all (${showFlags.length})`}
              </button>
            )}
          </div>
          <ul className="list-disc pl-4 space-y-0.5 text-secondary">
            {visibleFlags.map((f, i) => (
              <li key={i}>
                <button
                  type="button"
                  data-testid="coding-flag-jump-btn"
                  title={`Jump to target: ${f.message}`}
                  onClick={() => onSelectFlag?.(f, showOcc[i] ?? 0)}
                  className="inline-flex items-start gap-1 text-left w-full rounded px-1 py-0.5 -mx-1 hover:bg-surface/80 transition-colors cursor-pointer"
                >
                  <span className="flex-1 min-w-0">
                    <code data-identifier="true" className="font-medium text-primary">
                      {f.fieldId ?? 'study'}
                    </code>
                    : <span>{ENUM_DISPLAY_LABELS[f.rule] ?? 'Validation flag'}</span>
                    {f.message && (
                      <>
                        {' — '}
                        <code data-identifier="true" className="font-sans text-muted">
                          {f.message}
                        </code>
                      </>
                    )}
                  </span>
                  <ArrowDownRight className="h-3.5 w-3.5 shrink-0 mt-0.5 text-muted" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
