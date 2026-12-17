'use client';

import React, { useState } from 'react';
import type { StudyAnatomyDiff } from '@/domain/visual/scene-diff';
import type { EvidenceRef } from '@/domain/visual/scene-vitals';
import {
  formatBadgeValue,
  formatDimensionLabel,
  formatStatusLabel,
  formatVisualLabel,
} from './visual-labels';

interface QuotePair {
  readonly title: string;
  readonly leftQuotes: readonly EvidenceRef[];
  readonly rightQuotes: readonly EvidenceRef[];
}

function QuoteColumn({ label, items }: { readonly label: string; readonly items: readonly EvidenceRef[] }): React.ReactElement {
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold text-primary">{label}</div>
      {items.length === 0 ? (
        <p className="text-xs text-secondary">No verbatim quote recorded.</p>
      ) : (
        items.map((ev, i) => (
          <blockquote key={`${ev.field}-${i}`} className="rounded border border-default bg-surface p-2 text-xs space-y-0.5">
            <p className="text-primary leading-relaxed">&ldquo;{ev.quote}&rdquo;</p>
            <footer className="text-secondary">Location: {ev.location || 'Not specified'}</footer>
          </blockquote>
        ))
      )}
    </div>
  );
}

export function AnatomyDiffEvidenceTable({
  diff,
  showDiffsOnly,
}: {
  readonly diff: StudyAnatomyDiff;
  readonly showDiffsOnly: boolean;
}): React.ReactElement {
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const vitals = showDiffsOnly ? diff.vitalDeltas.filter((v) => v.change !== 'same') : diff.vitalDeltas;
  const ctxRows = showDiffsOnly ? diff.contextRows.filter((c) => c.differs) : diff.contextRows;

  const activeQuotes: QuotePair | null = (() => {
    if (!expandedRow) return null;
    if (expandedRow.startsWith('vital:')) {
      const v = diff.vitalDeltas.find((d) => `vital:${d.dimension}` === expandedRow);
      return v ? { title: formatDimensionLabel(v.dimension), leftQuotes: v.leftQuotes, rightQuotes: v.rightQuotes } : null;
    }
    const c = diff.contextRows.find((d) => `ctx:${d.key}` === expandedRow);
    return c ? { title: c.label, leftQuotes: c.leftQuotes, rightQuotes: c.rightQuotes } : null;
  })();

  const qaDeltaLabel =
    diff.qaDelta.delta === null
      ? 'Not comparable'
      : diff.qaDelta.delta > 0
        ? `+${diff.qaDelta.delta}`
        : String(diff.qaDelta.delta);

  return (
    <div className="space-y-4" data-testid="anatomy-diff-tables">
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="px-2.5 py-1 rounded border border-default bg-surface text-primary">
          QA delta: <strong>{qaDeltaLabel}</strong> ({diff.qaDelta.leftTotal ?? '—'}/8 → {diff.qaDelta.rightTotal ?? '—'}/8)
        </span>
        <span className="px-2.5 py-1 rounded border border-[var(--status-include-border)] bg-[var(--status-include-bg)] text-[var(--status-include-text)]">
          Vitals upgraded: <strong>{diff.summary.upgradedVitals}</strong>
        </span>
        <span className="px-2.5 py-1 rounded border border-[var(--status-review-border)] bg-[var(--status-review-bg)] text-[var(--status-review-text)]">
          Vitals downgraded: <strong>{diff.summary.downgradedVitals}</strong>
        </span>
        <span className="px-2.5 py-1 rounded border border-default bg-surface text-primary">
          Shared hardware tiers: <strong>{diff.summary.sharedHardwareTiers}</strong>
        </span>
        <span className="px-2.5 py-1 rounded border border-default bg-surface text-primary">
          Context differences: <strong>{diff.summary.differingContextFields}</strong>
        </span>
      </div>

      {activeQuotes && (
        <div className="rounded border border-[var(--accent-primary)] bg-subtle p-3 space-y-2" data-testid="anatomy-diff-quotes">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-primary">Side-by-side verbatim quotes — {activeQuotes.title}</span>
            <button type="button" onClick={() => setExpandedRow(null)} className="underline text-secondary cursor-pointer">
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <QuoteColumn label={`Study A · ${diff.left.citationKey}`} items={activeQuotes.leftQuotes} />
            <QuoteColumn label={`Study B · ${diff.right.citationKey}`} items={activeQuotes.rightQuotes} />
          </div>
        </div>
      )}

      <div className="rounded border border-default bg-surface overflow-hidden">
        <div className="px-3 py-2 border-b border-default text-xs font-semibold text-primary">
          Runtime vitals delta (click row for quotes)
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-subtle text-secondary border-b border-default">
            <tr>
              <th className="px-3 py-1.5 font-medium">Dimension</th>
              <th className="px-3 py-1.5 font-medium">Study A ({diff.left.citationKey})</th>
              <th className="px-3 py-1.5 font-medium">Study B ({diff.right.citationKey})</th>
              <th className="px-3 py-1.5 font-medium">Delta</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {vitals.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-2 text-secondary">No differing vital dimensions.</td></tr>
            ) : vitals.map((v) => {
              const rowKey = `vital:${v.dimension}`;
              const cls = v.change === 'upgraded'
                ? 'text-[var(--status-include-text)] font-medium'
                : v.change === 'downgraded'
                  ? 'text-[var(--status-review-text)] font-medium'
                  : 'text-secondary';
              return (
                <tr key={rowKey} onClick={() => setExpandedRow(expandedRow === rowKey ? null : rowKey)} className="hover:bg-subtle cursor-pointer">
                  <td className="px-3 py-1.5 font-medium text-primary">{formatDimensionLabel(v.dimension)}</td>
                  <td className="px-3 py-1.5 text-primary">{formatStatusLabel(v.leftStatus)}</td>
                  <td className="px-3 py-1.5 text-primary">{formatStatusLabel(v.rightStatus)}</td>
                  <td className={`px-3 py-1.5 ${cls}`}>{v.change === 'same' ? 'Unchanged' : v.change === 'upgraded' ? 'Upgraded' : 'Downgraded'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="rounded border border-default bg-surface overflow-hidden">
        <div className="px-3 py-2 border-b border-default text-xs font-semibold text-primary">
          Hardware &amp; model set diff
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-subtle text-secondary border-b border-default">
            <tr>
              <th className="px-3 py-1.5 font-medium">Axis</th>
              <th className="px-3 py-1.5 font-medium">Shared</th>
              <th className="px-3 py-1.5 font-medium">Study A only</th>
              <th className="px-3 py-1.5 font-medium">Study B only</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {[
              { label: 'Hardware tiers', set: diff.hardwareTiers },
              { label: 'Model functions', set: diff.modelFunctions },
              { label: 'Model families', set: diff.modelFamilies },
            ].map((row) => (
              <tr key={row.label}>
                <td className="px-3 py-1.5 font-medium text-primary">{row.label}</td>
                <td className="px-3 py-1.5 text-primary">{row.set.shared.map(formatVisualLabel).join(', ') || '—'}</td>
                <td className="px-3 py-1.5 text-secondary">{row.set.leftOnly.map(formatVisualLabel).join(', ') || '—'}</td>
                <td className="px-3 py-1.5 text-secondary">{row.set.rightOnly.map(formatVisualLabel).join(', ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="rounded border border-default bg-surface overflow-hidden">
        <div className="px-3 py-2 border-b border-default text-xs font-semibold text-primary">
          Architectural context diff (click row for quotes)
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-subtle text-secondary border-b border-default">
            <tr>
              <th className="px-3 py-1.5 font-medium">Field</th>
              <th className="px-3 py-1.5 font-medium">Study A</th>
              <th className="px-3 py-1.5 font-medium">Study B</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {ctxRows.length === 0 ? (
              <tr><td colSpan={3} className="px-3 py-2 text-secondary">No differing context fields.</td></tr>
            ) : ctxRows.map((c) => {
              const rowKey = `ctx:${c.key}`;
              const fmtVal = (val: string) =>
                c.key === 'barriers' || c.key === 'optimisation' || c.key === 'core_triad_r'
                  ? val.split(', ').map(formatVisualLabel).join(', ')
                  : formatBadgeValue(c.key, val, val === 'NR' ? 'N' : 'R');
              return (
                <tr key={rowKey} onClick={() => setExpandedRow(expandedRow === rowKey ? null : rowKey)} className="hover:bg-subtle cursor-pointer">
                  <td className="px-3 py-1.5 font-medium text-primary">{c.label}</td>
                  <td className="px-3 py-1.5 text-primary">{fmtVal(c.leftValue)}</td>
                  <td className={`px-3 py-1.5 ${c.differs ? 'font-medium text-[var(--accent-primary)]' : 'text-secondary'}`}>{fmtVal(c.rightValue)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
