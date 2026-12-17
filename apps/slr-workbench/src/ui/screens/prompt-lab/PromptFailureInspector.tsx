'use client';

import React, { useState } from 'react';
import type { PromptLabPredictionItem } from '@/domain/prompt-lab/prompt-lab-evaluator';
import { themeTokens } from '@/ui/theme/tokens';

type FilterKind = 'ALL' | 'FALSE_NEGATIVE' | 'FALSE_POSITIVE' | 'PARSE_ERROR' | 'NONE';

const FILTER_LABELS: ReadonlyArray<{ readonly id: FilterKind; readonly label: string }> = [
  { id: 'ALL', label: 'All items' },
  { id: 'FALSE_NEGATIVE', label: 'False negatives' },
  { id: 'FALSE_POSITIVE', label: 'False positives' },
  { id: 'PARSE_ERROR', label: 'Parse errors' },
  { id: 'NONE', label: 'Matched' },
];

export function PromptFailureInspector({
  predictions,
}: {
  readonly predictions: readonly PromptLabPredictionItem[];
}): React.ReactElement {
  const [filter, setFilter] = useState<FilterKind>('ALL');
  const filtered = filter === 'ALL' ? predictions : predictions.filter((p) => p.errorType === filter);

  if (predictions.length === 0) {
    return (
      <div className={`${themeTokens.classes.surfaceCard} text-xs text-[var(--text-secondary)]`}>
        Run an evaluation against the ground-truth dataset to inspect per-paper predictions and failure cases.
      </div>
    );
  }

  return (
    <section className={`${themeTokens.classes.surfaceCard} space-y-3 text-xs`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Prediction &amp; Failure Case Inspector ({filtered.length} / {predictions.length})
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {FILTER_LABELS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-2.5 py-1 rounded border text-xs ${
                filter === item.id
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto border border-[var(--border-default)] rounded">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <th className="py-2 px-3">Paper</th>
              <th className="py-2 px-3">Expected</th>
              <th className="py-2 px-3">Predicted</th>
              <th className="py-2 px-3">Outcome</th>
              <th className="py-2 px-3">Model Rationale / Raw Preview</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {filtered.map((p) => (
              <tr key={p.itemId}>
                <td className="py-2 px-3 font-medium text-[var(--text-primary)] max-w-xs">{p.title}</td>
                <td className="py-2 px-3 font-mono">{p.expectedDecision === 'INCLUDE' ? 'Include' : 'Exclude'}</td>
                <td className="py-2 px-3 font-mono">
                  {p.predictedDecision === 'INCLUDE' ? 'Include' : p.predictedDecision === 'EXCLUDE' ? 'Exclude' : 'Unparseable'}
                </td>
                <td className="py-2 px-3">
                  <span
                    className={`px-2 py-0.5 rounded font-medium border ${
                      p.matched
                        ? 'border-[var(--status-include-border)] bg-[var(--status-include-bg)]/20 text-[var(--status-include-fg)]'
                        : 'border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)]'
                    }`}
                  >
                    {p.errorType === 'NONE' ? 'Matched' : p.errorType === 'FALSE_NEGATIVE' ? 'False negative' : p.errorType === 'FALSE_POSITIVE' ? 'False positive' : 'Parse error'}
                  </span>
                </td>
                <td className="py-2 px-3 text-[var(--text-secondary)] max-w-md">
                  {p.modelRationale || p.rawResponsePreview || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
