'use client';

import React from 'react';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { themeTokens } from '@/ui/theme/tokens';
import type {
  SnowballIterationStatus,
  SnowballSeedSummary,
} from '@/domain/snowballing/types';

interface SnowballSeedListPaneProps {
  readonly seeds: ReadonlyArray<SnowballSeedSummary>;
  readonly filteredSeeds: ReadonlyArray<SnowballSeedSummary>;
  readonly selectedSeedId: string | null;
  readonly chasedFilter: 'ALL' | 'NOT_CHASED' | 'CHASED';
  readonly iterationStatus: SnowballIterationStatus;
  readonly busy: boolean;
  readonly error: string | null;
  readonly activeRightPanel: 'SEED_DETAILS' | 'BULK_LINK' | 'SECOND_SOURCE' | 'ALL_LINKS';
  readonly onSelectSeed: (recordId: string) => void;
  readonly onFilterChange: (filter: 'ALL' | 'NOT_CHASED' | 'CHASED') => void;
  readonly onCloseIteration: () => void;
  readonly onOpenNextIteration?: () => void;
  readonly onOpenBulkLink: () => void;
  readonly onOpenSecondSource: () => void;
  readonly onOpenAllLinks?: () => void;
}

export function SnowballSeedListPane({
  seeds,
  filteredSeeds,
  selectedSeedId,
  chasedFilter,
  iterationStatus,
  busy,
  error,
  activeRightPanel,
  onSelectSeed,
  onFilterChange,
  onCloseIteration,
  onOpenNextIteration,
  onOpenBulkLink,
  onOpenSecondSource,
  onOpenAllLinks,
}: SnowballSeedListPaneProps): React.ReactElement {
  const notChasedCount = seeds.filter((s) => !s.isChased).length;
  const chasedCount = seeds.filter((s) => s.isChased).length;

  return (
    <div className="flex flex-col h-full overflow-hidden p-4 gap-3">
      {error && (
        <div
          role="alert"
          className="p-2.5 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs shrink-0"
        >
          {error}
        </div>
      )}

      <div className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[var(--text-primary)]">
              Iteration {iterationStatus.activeIteration}
            </span>
            <StatusBadge
              status={iterationStatus.isOpen ? 'neutral' : 'include'}
              label={iterationStatus.isOpen ? 'Open (Seeds arrive over time)' : 'Closed'}
            />
          </div>
          <span className="text-[var(--text-secondary)]">
            {iterationStatus.isOpen
              ? `${notChasedCount} seeds not yet fully chased · ${chasedCount} chased`
              : `Iteration closed on ${iterationStatus.closedAt?.slice(0, 10)}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {seeds.length > 0 && (
            <>
              <button
                type="button"
                data-testid="open-bulk-link-btn"
                onClick={onOpenBulkLink}
                disabled={busy}
                className={`${
                  activeRightPanel === 'BULK_LINK'
                    ? themeTokens.classes.buttonPrimary
                    : themeTokens.classes.buttonSecondary
                } text-xs py-1 px-2.5`}
              >
                Link bulk citation imports
              </button>
              <button
                type="button"
                data-testid="open-second-source-btn"
                onClick={onOpenSecondSource}
                disabled={busy}
                className={`${
                  activeRightPanel === 'SECOND_SOURCE'
                    ? themeTokens.classes.buttonPrimary
                    : themeTokens.classes.buttonSecondary
                } text-xs py-1 px-2.5`}
              >
                Fetch citations (second source)
              </button>
              {onOpenAllLinks && (
                <button
                  type="button"
                  data-testid="open-all-links-btn"
                  onClick={onOpenAllLinks}
                  disabled={busy}
                  className={`${
                    activeRightPanel === 'ALL_LINKS'
                      ? themeTokens.classes.buttonPrimary
                      : themeTokens.classes.buttonSecondary
                  } text-xs py-1 px-2.5`}
                >
                  Project-Wide Links
                </button>
              )}
            </>
          )}
          {iterationStatus.isOpen ? (
            <button
              type="button"
              onClick={onCloseIteration}
              disabled={busy}
              className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2.5`}
            >
              Close Iteration {iterationStatus.activeIteration}
            </button>
          ) : onOpenNextIteration ? (
            <button
              type="button"
              data-testid="open-next-iteration-btn"
              onClick={onOpenNextIteration}
              disabled={busy}
              className={`${themeTokens.classes.buttonPrimary} text-xs py-1 px-2.5`}
            >
              Start Iteration {iterationStatus.activeIteration}
            </button>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-1.5 border-b border-[var(--border-default)] pb-1 shrink-0">
        <button
          type="button"
          onClick={() => onFilterChange('ALL')}
          className={`text-xs px-2.5 py-1 rounded transition-colors ${
            chasedFilter === 'ALL'
              ? 'bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          All Seeds ({seeds.length})
        </button>
        <button
          type="button"
          onClick={() => onFilterChange('NOT_CHASED')}
          className={`text-xs px-2.5 py-1 rounded transition-colors ${
            chasedFilter === 'NOT_CHASED'
              ? 'bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          Seeds Not Yet Chased ({notChasedCount})
        </button>
        <button
          type="button"
          onClick={() => onFilterChange('CHASED')}
          className={`text-xs px-2.5 py-1 rounded transition-colors ${
            chasedFilter === 'CHASED'
              ? 'bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          Chased ({chasedCount})
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto rounded border border-[var(--border-default)] bg-[var(--bg-surface)]">
        {seeds.length === 0 ? (
          <div className="p-6 text-sm text-[var(--text-secondary)]">
            {busy
              ? 'Loading snowballing workbench...'
              : 'No confirmed Stage 2 included seed studies found yet. Seeds arrive as Stage 2 batches finish and are confirmed by human review.'}
          </div>
        ) : filteredSeeds.length === 0 ? (
          <div className="p-6 text-sm text-[var(--text-secondary)]">
            No seeds match the selected filter.
          </div>
        ) : (
          <div role="list" aria-label="Eligible seed studies list" className="divide-y divide-[var(--border-default)]">
            {filteredSeeds.map((s) => {
              const isSelected = selectedSeedId === s.recordId;
              return (
                <div
                  key={s.recordId}
                  role="listitem"
                  className={`p-3 transition-colors ${
                    isSelected
                      ? 'bg-[var(--bg-subtle)] font-medium'
                      : 'hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectSeed(s.recordId)}
                      className="font-semibold text-xs text-[var(--text-primary)] hover:underline text-left block flex-1 line-clamp-2"
                    >
                      {s.title}
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!s.doi && (
                        <StatusBadge status="needs_review" label="No DOI" />
                      )}
                      <StatusBadge
                        status={s.isChased ? 'include' : s.backwardImportDate || s.forwardImportDate ? 'neutral' : 'exclude'}
                        label={s.isChased ? 'Chased' : s.backwardImportDate || s.forwardImportDate ? 'Partial' : 'Not Chased'}
                      />
                    </div>
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] truncate mt-1">
                    {s.authors ?? 'Unknown authors'} {s.year ? `(${s.year})` : ''} · ID {s.recordId.slice(-8)}
                  </div>
                  <div className="flex items-center justify-between text-xs text-[var(--text-tertiary)] mt-1.5 flex-wrap gap-1">
                    <span>
                      Refs: {s.backwardCount}{' '}
                      {s.backwardBulkChase
                        ? `(bulk ${s.backwardBulkChase.batchId.slice(-8)}, ${s.backwardBulkChase.chasedDate.slice(0, 10)})`
                        : s.backwardImportDate
                          ? `(${s.backwardImportDate.slice(0, 10)})`
                          : '(pending)'}
                      {' · '}
                      Cited: {s.forwardCount}{' '}
                      {s.forwardBulkChase
                        ? `(bulk ${s.forwardBulkChase.batchId.slice(-8)}, ${s.forwardBulkChase.chasedDate.slice(0, 10)})`
                        : s.forwardImportDate
                          ? `(${s.forwardImportDate.slice(0, 10)})`
                          : '(pending)'}
                    </span>
                    <span data-identifier="doi" className="font-mono">
                      {s.doi ? `DOI: ${s.doi}` : 'No DOI'}
                    </span>
                  </div>
                  {s.seedNote && (
                    <div className="text-xs text-[var(--text-secondary)] mt-1 truncate">
                      Note: {s.seedNote}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
