'use client';

import React from 'react';
import {
  getActiveAnatomyFilterChips,
  type AnatomyFilterState,
  type AnatomyQaBandFilter,
} from '@/domain/visual/scene-filters';
import type { SceneModel } from '@/domain/visual/scene-model';
import type { AnatomySortBy } from '@/domain/visual/scene-sort';
import {
  formatAnatomyFilterChipLabel,
  formatDomainLabel,
  formatVisualLabel,
} from './visual-labels';

export function AnatomyGalleryToolbar({
  totalCount,
  filters,
  domainOptions,
  sortBy,
  onUpdateFilters,
  onResetFilters,
  onSortChange,
}: {
  readonly totalCount: number;
  readonly filters: AnatomyFilterState;
  readonly domainOptions: readonly string[];
  readonly sortBy: AnatomySortBy;
  readonly onUpdateFilters: (patch: Partial<AnatomyFilterState>) => void;
  readonly onResetFilters: () => void;
  readonly onSortChange: (s: AnatomySortBy) => void;
}): React.ReactElement {
  const chips = getActiveAnatomyFilterChips(filters);
  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-secondary">Showing {totalCount} coded studies</span>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter gallery by domain"
            value={filters.domain}
            onChange={(e) => onUpdateFilters({ domain: e.target.value })}
            className="h-7 px-2 rounded border border-default bg-surface text-primary cursor-pointer"
          >
            <option value="ALL">All domains</option>
            {domainOptions.map((d) => (
              <option key={d} value={d}>{formatDomainLabel(d)}</option>
            ))}
          </select>
          <select
            aria-label="Filter gallery by QA band"
            value={filters.qaBand}
            onChange={(e) => onUpdateFilters({ qaBand: e.target.value as AnatomyQaBandFilter })}
            className="h-7 px-2 rounded border border-default bg-surface text-primary cursor-pointer"
          >
            <option value="ALL">All QA bands</option>
            <option value="HIGH">QA: High</option>
            <option value="MODERATE">QA: Moderate</option>
            <option value="LOW">QA: Low</option>
          </select>
          <button
            type="button"
            aria-pressed={filters.coreTriadOnly}
            onClick={() => onUpdateFilters({ coreTriadOnly: !filters.coreTriadOnly })}
            className={`h-7 px-2 rounded border cursor-pointer ${
              filters.coreTriadOnly
                ? 'border-[var(--status-include-border)] bg-[var(--status-include-bg)] text-[var(--status-include-text)] font-medium'
                : 'border-default bg-surface text-secondary hover:bg-subtle'
            }`}
          >
            Core triad R
          </button>
          <select
            aria-label="Sort coded studies"
            data-testid="anatomy-sort-select"
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as AnatomySortBy)}
            className="h-7 px-2 rounded border border-default bg-surface text-primary cursor-pointer"
          >
            <option value="default">Sort: Default</option>
            <option value="qa_desc">Sort: QA score (high → low)</option>
            <option value="qa_asc">Sort: QA score (low → high)</option>
            <option value="vitals_desc">Sort: Reported vitals (R)</option>
            <option value="year_desc">Sort: Year (newest)</option>
          </select>
        </div>
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() =>
                onUpdateFilters(
                  chip.key === 'coreTriadOnly'
                    ? { coreTriadOnly: false }
                    : chip.key === 'domain' || chip.key === 'qaBand'
                      ? { [chip.key]: 'ALL' }
                      : { [chip.key]: null }
                )
              }
              className="px-2 py-0.5 rounded border border-default bg-surface text-primary cursor-pointer"
            >
              {formatAnatomyFilterChipLabel(chip, filters)} ×
            </button>
          ))}
          <button type="button" onClick={onResetFilters} className="px-2 py-0.5 underline text-secondary cursor-pointer">
            Clear filters
          </button>
        </div>
      )}
    </div>
  );
}

export interface AnatomyGalleryProps {
  readonly scenes: readonly SceneModel[];
  readonly selectedRecordId: string | null;
  readonly onOpenStudy: (recordId: string) => void;
  readonly onPinCompare?: (recordId: string) => void;
}

export function AnatomyGallery({
  scenes,
  selectedRecordId,
  onOpenStudy,
  onPinCompare,
}: AnatomyGalleryProps): React.ReactElement {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4" data-testid="anatomy-gallery-grid">
      {scenes.map((scene) => {
        const asset = scene.nodes.find((n) => n.kind === 'asset');
        const host = scene.nodes.find((n) => n.role === 'TWIN_HOST');
        const reportedVitals = scene.rings.filter((r) => r.status === 'R').length;
        const isSelected = scene.recordId === selectedRecordId;
        return (
          <div
            key={scene.recordId}
            style={{ contentVisibility: 'auto' }}
            className={`rounded border p-3 bg-surface transition-colors space-y-2 ${
              isSelected ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]' : 'border-default'
            }`}
          >
            <button
              type="button"
              onClick={() => onOpenStudy(scene.recordId)}
              className="w-full text-left cursor-pointer space-y-2 hover:opacity-90"
            >
            <div className="flex items-center justify-between gap-2 text-xs text-secondary">
              <span className="font-mono truncate" data-identifier>{scene.citationKey}</span>
              <span className="shrink-0 flex items-center gap-1.5">
                {(typeof scene.qaTotal === 'number' || scene.qaBand) && (
                  <span className="px-1.5 py-0 rounded bg-canvas border border-default text-xs font-mono text-primary">
                    QA {typeof scene.qaTotal === 'number' ? `${scene.qaTotal}/8` : formatVisualLabel(scene.qaBand)}
                  </span>
                )}
                <span>{scene.year ?? '—'}</span>
              </span>
            </div>
            <svg viewBox="0 0 210 54" className="w-full h-12 rounded bg-canvas border border-default" aria-hidden="true">
              <rect
                x="8"
                y="12"
                width="34"
                height="30"
                rx="4"
                fill={asset?.status === 'R' ? 'var(--status-include-bg)' : 'none'}
                stroke={asset?.status === 'R' ? 'var(--status-include-text)' : 'var(--border-strong)'}
                strokeDasharray={asset?.style === 'ghost' ? '3 3' : undefined}
              />
              <line x1="42" y1="22" x2="64" y2="22" stroke="var(--text-secondary)" strokeWidth="1.5" />
              <line x1="42" y1="32" x2="64" y2="32" stroke="var(--accent-primary)" strokeWidth="1.5" strokeDasharray="2 2" />
              <rect
                x="64"
                y="10"
                width="138"
                height="34"
                rx="4"
                fill="none"
                stroke="var(--border-default)"
              />
              {scene.rings.map((r, idx) => (
                <circle
                  key={r.id}
                  cx={78 + idx * 20}
                  cy="27"
                  r="6"
                  fill={r.status === 'R' ? 'var(--status-include-text)' : r.status === 'M' ? 'var(--status-review-bg)' : 'none'}
                  stroke={r.status === 'R' ? 'var(--status-include-text)' : r.status === 'M' ? 'var(--status-review-text)' : 'var(--border-strong)'}
                  strokeDasharray={r.status === 'N' ? '2 2' : undefined}
                />
              ))}
            </svg>
            <div className="text-xs font-medium text-primary line-clamp-2">{scene.title}</div>
            </button>
            <div className="flex items-center justify-between gap-2 text-xs text-secondary">
              <span>{asset?.domainLabels?.[0] ? formatDomainLabel(asset.domainLabels[0]) : 'Domain NR'}</span>
              <div className="flex items-center gap-2">
                <span>{host?.tier ? formatVisualLabel(host.tier) : 'Host NR'} · {reportedVitals}/6 R</span>
                {onPinCompare && (
                  <button
                    type="button"
                    onClick={() => onPinCompare(scene.recordId)}
                    className="px-1.5 py-0.5 rounded border border-default bg-canvas text-primary hover:bg-subtle cursor-pointer"
                  >
                    Compare
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
