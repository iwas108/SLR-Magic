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

  const [diffTarget, setDiffTarget] = useState<'system' | 'user'>('system');

  const baseCand = candidates.find((c) => c.versionId === baseId) ?? candidates[0] ?? null;
  const compareCand = candidates.find((c) => c.versionId === compareId) ?? candidates[candidates.length - 1] ?? null;

  const activeDiff = useMemo(() => {
    if (!baseCand || !compareCand) return [];
    return diffTarget === 'system'
      ? computePromptLineDiff(baseCand.systemPrompt, compareCand.systemPrompt)
      : computePromptLineDiff(baseCand.userPrompt, compareCand.userPrompt);
  }, [baseCand, compareCand, diffTarget]);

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
        <div className="flex items-center gap-1 ml-auto">
          <button
            type="button"
            onClick={() => setDiffTarget('system')}
            className={`px-2.5 py-1 rounded border text-xs ${diffTarget === 'system' ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border-default)] bg-[var(--bg-subtle)]'}`}
          >
            System Prompt
          </button>
          <button
            type="button"
            onClick={() => setDiffTarget('user')}
            className={`px-2.5 py-1 rounded border text-xs ${diffTarget === 'user' ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border-default)] bg-[var(--bg-subtle)]'}`}
          >
            User Prompt
          </button>
        </div>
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
        {activeDiff.map((line, idx) => (
          <div
            key={`${idx}-${line.type}`}
            className={`px-3 py-0.5 whitespace-pre-wrap border-b border-[var(--border-default)]/40 flex gap-2 ${
              line.type === 'added'
                ? 'bg-[var(--status-include-bg)]/20 text-[var(--status-include-fg)]'
                : line.type === 'removed'
                  ? 'bg-[var(--status-error-bg)] text-[var(--status-error-text)]'
                  : 'text-[var(--text-secondary)]'
            }`}
          >
            <span className="inline-block w-14 shrink-0 select-none text-[var(--text-tertiary)] text-right">
              {line.lineNumberOld ?? '·'}:{line.lineNumberNew ?? '·'}
            </span>
            <span className="inline-block w-4 shrink-0 select-none font-bold">
              {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
            </span>
            <span className="flex-1">{line.text || ' '}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
