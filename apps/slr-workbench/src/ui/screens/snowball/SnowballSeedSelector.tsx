import React from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type { SnowballSeedSummary } from '@/domain/snowballing/types';

interface SnowballSeedSelectorProps {
  readonly seeds: ReadonlyArray<SnowballSeedSummary>;
  readonly selectedSeedId: string | null;
  readonly onSelectSeed: (recordId: string) => void;
}

export function SnowballSeedSelector({
  seeds,
  selectedSeedId,
  onSelectSeed,
}: SnowballSeedSelectorProps): React.ReactElement {
  if (seeds.length === 0) {
    return (
      <div className={themeTokens.classes.surfaceCard}>
        <div className="text-sm font-medium text-[var(--text-secondary)]">
          No Included Studies Found
        </div>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Snowballing requires seed records from included studies (Stage 3). If no
          studies have reached final inclusion, complete screening review or mark
          eligible papers in the Review screen first.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Eligible Seed Studies ({seeds.length})
        </h3>
        <span className="text-xs text-[var(--text-tertiary)]">
          Select a seed to import citations
        </span>
      </div>

      <div tabIndex={0} role="region" aria-label="Eligible seed studies list" className="flex flex-col gap-2 max-h-[360px] overflow-y-auto pr-1">
        {seeds.map((s) => {
          const isSelected = s.recordId === selectedSeedId;
          return (
            <button
              key={s.recordId}
              type="button"
              onClick={() => onSelectSeed(s.recordId)}
              className={`text-left p-3 rounded border transition-colors ${
                isSelected
                  ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] shadow-sm'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--text-primary)] line-clamp-2">
                  {s.title}
                </span>
                <span
                  className={`text-xs px-1.5 py-0.5 rounded border whitespace-nowrap ${
                    s.decision === 'INCLUDED'
                      ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {s.decision === 'INCLUDED' ? 'Included' : s.decision ? s.decision.toLowerCase() : 'Record'}
                </span>
              </div>

              <div className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-1">
                {s.authors ?? 'Unknown authors'} {s.year ? `(${s.year})` : ''}
              </div>

              {s.doi && (
                <div data-identifier="doi" className="text-xs font-mono text-[var(--text-tertiary)] mt-0.5 truncate">
                  DOI: {s.doi}
                </div>
              )}

              <div className="flex items-center gap-3 mt-2 pt-2 border-t border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                <span>
                  Backward:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {s.backwardCount}
                  </strong>
                </span>
                <span>
                  Forward:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {s.forwardCount}
                  </strong>
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
