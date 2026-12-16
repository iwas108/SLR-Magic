import React from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type { SnowballIterationDto } from '@/domain/snowballing/types';

interface SnowballIterationsTableProps {
  readonly iterations: ReadonlyArray<SnowballIterationDto>;
}

export function SnowballIterationsTable({
  iterations,
}: SnowballIterationsTableProps): React.ReactElement {
  if (iterations.length === 0) {
    return (
      <div className={themeTokens.classes.surfaceCard}>
        <div className="text-sm font-medium text-[var(--text-secondary)]">
          No Snowballing Iterations Recorded
        </div>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Perform a backward reference list or forward citation import above to
          begin citation chasing.
        </p>
      </div>
    );
  }

  return (
    <div className={themeTokens.classes.surfaceCard}>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-3">
        Snowballing Iterations Log ({iterations.length})
      </h3>

      <div tabIndex={0} role="region" aria-label="Snowballing iterations table" className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
              <th className="py-2 px-3 font-semibold">#</th>
              <th className="py-2 px-3 font-semibold">Direction</th>
              <th className="py-2 px-3 font-semibold">Seed Study</th>
              <th className="py-2 px-3 font-semibold text-right">Links Created</th>
              <th className="py-2 px-3 font-semibold text-right">New Queued</th>
              <th className="py-2 px-3 font-semibold text-right">Duplicates</th>
              <th className="py-2 px-3 font-semibold">Created</th>
              <th className="py-2 px-3 font-semibold">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {iterations.map((it) => (
              <tr key={it.id} className="hover:bg-[var(--bg-subtle)] transition-colors">
                <td className="py-2.5 px-3 font-mono font-medium text-[var(--text-primary)]">
                  {it.iterationNumber}
                </td>
                <td className="py-2.5 px-3">
                  <span
                    className={`inline-block text-xs font-medium px-2 py-0.5 rounded border ${
                      it.direction === 'BACKWARD'
                        ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--accent-primary)]'
                        : 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                    }`}
                  >
                    {it.direction === 'BACKWARD' ? 'Backward' : 'Forward'}
                  </span>
                </td>
                <td className="py-2.5 px-3 max-w-[260px] truncate text-[var(--text-primary)] font-medium">
                  {it.seedTitle ?? '—'}
                </td>
                <td className="py-2.5 px-3 text-right font-mono text-[var(--text-secondary)]">
                  {it.linksCount}
                </td>
                <td className="py-2.5 px-3 text-right font-mono font-semibold text-[var(--status-success-text)]">
                  {it.newRecordsCount}
                </td>
                <td className="py-2.5 px-3 text-right font-mono text-[var(--text-secondary)]">
                  {it.duplicateRecordsCount}
                </td>
                <td className="py-2.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                  {it.createdAt.slice(0, 16).replace('T', ' ')}
                </td>
                <td className="py-2.5 px-3 text-[var(--text-tertiary)] max-w-[160px] truncate">
                  {it.notes || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
