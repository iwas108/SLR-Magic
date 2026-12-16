'use client';

import React, { useMemo, useState } from 'react';
import type { PromptLabCandidateVersion } from '@/domain/prompt-lab/critic-loop-policy';
import { computePromptLineDiff } from '@/domain/prompt-lab/prompt-lab-evaluator';
import { themeTokens } from '@/ui/theme/tokens';

function formatDelta(baseVal: number | null | undefined, cmpVal: number | null | undefined, asPct = true): string {
  if (baseVal == null || cmpVal == null) return '—';
  const diff = cmpVal - baseVal;
  const sign = diff > 0 ? '+' : '';
  return asPct ? `${sign}${(diff * 100).toFixed(1)}%` : `${sign}${diff.toFixed(3)}`;
}

export function PromptDiffViewer({
  candidates,
  defaultCompareId,
}: {
  readonly candidates: readonly PromptLabCandidateVersion[];
  readonly defaultCompareId?: string | null;
}): React.ReactElement {
  const [baseId, setBaseId] = useState<string>(candidates[0]?.versionId ?? '');
  const [compareId, setCompareId] = useState<string>(
    defaultCompareId || candidates[candidates.length - 1]?.versionId || ''
  );

  const baseCand = candidates.find((c) => c.versionId === baseId) ?? candidates[0] ?? null;
  const compareCand = candidates.find((c) => c.versionId === compareId) ?? candidates[candidates.length - 1] ?? null;

  const systemDiff = useMemo(
    () => (baseCand && compareCand ? computePromptLineDiff(baseCand.systemPrompt, compareCand.systemPrompt) : []),
    [baseCand, compareCand]
  );

  if (!baseCand || !compareCand) {
    return (
      <div className={`${themeTokens.classes.surfaceCard} text-xs text-[var(--text-secondary)]`}>
        Create at least two candidate versions to inspect side-by-side prompt diffs.
      </div>
    );
  }

  return (
    <section className={`${themeTokens.classes.surfaceCard} space-y-4 text-xs`}>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2">
          <span className="font-medium text-[var(--text-secondary)]">Base:</span>
          <select
            aria-label="Diff base candidate"
            value={baseCand.versionId}
            onChange={(e) => setBaseId(e.target.value)}
            className={themeTokens.classes.input}
          >
            {candidates.map((c) => (
              <option key={c.versionId} value={c.versionId}>
                v{c.versionNumber} — {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="font-medium text-[var(--text-secondary)]">Compare:</span>
          <select
            aria-label="Diff compare candidate"
            value={compareCand.versionId}
            onChange={(e) => setCompareId(e.target.value)}
            className={themeTokens.classes.input}
          >
            {candidates.map((c) => (
              <option key={c.versionId} value={c.versionId}>
                v{c.versionNumber} — {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2">
          <div className="text-[var(--text-secondary)]">Recall delta</div>
          <div className="font-mono font-semibold text-sm">{formatDelta(baseCand.metrics?.recall, compareCand.metrics?.recall)}</div>
        </div>
        <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2">
          <div className="text-[var(--text-secondary)]">Precision delta</div>
          <div className="font-mono font-semibold text-sm">{formatDelta(baseCand.metrics?.precision, compareCand.metrics?.precision)}</div>
        </div>
        <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2">
          <div className="text-[var(--text-secondary)]">F1 delta</div>
          <div className="font-mono font-semibold text-sm">{formatDelta(baseCand.metrics?.f1Score, compareCand.metrics?.f1Score)}</div>
        </div>
        <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2">
          <div className="text-[var(--text-secondary)]">Cohen&apos;s kappa delta</div>
          <div className="font-mono font-semibold text-sm">{formatDelta(baseCand.metrics?.cohensKappa, compareCand.metrics?.cohensKappa, false)}</div>
        </div>
      </div>

      <div className="rounded border border-[var(--border-default)] bg-[var(--bg-base)] overflow-x-auto font-mono text-xs">
        {systemDiff.map((line, idx) => (
          <div
            key={`${idx}-${line.type}`}
            className={`px-3 py-0.5 whitespace-pre-wrap border-b border-[var(--border-default)]/40 ${
              line.type === 'added'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : line.type === 'removed'
                  ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  : 'text-[var(--text-secondary)]'
            }`}
          >
            <span className="inline-block w-5 select-none font-bold">
              {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
            </span>
            {line.text || ' '}
          </div>
        ))}
      </div>
    </section>
  );
}
