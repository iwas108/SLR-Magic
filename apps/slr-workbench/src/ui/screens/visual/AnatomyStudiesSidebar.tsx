'use client';

import React from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import type { SceneModel } from '@/domain/visual/scene-model';
import {
  getActiveAnatomyFilterChips,
  type AnatomyFilterState,
  type AnatomyQaBandFilter,
} from '@/domain/visual/scene-filters';
import type { AnatomySortBy } from '@/domain/visual/scene-sort';
import { Button } from '@/ui/components/Button';
import { formatAnatomyFilterChipLabel, formatDomainLabel, formatVisualLabel } from './visual-labels';

export interface AnatomyStudiesSidebarProps {
  readonly collapsed: boolean;
  readonly onToggleCollapsed: () => void;
  readonly scenes: readonly SceneModel[];
  readonly selectedRecordId: string | null;
  readonly onSelectRecord: (recordId: string) => void;
  readonly filters: AnatomyFilterState;
  readonly onUpdateFilters: (patch: Partial<AnatomyFilterState>) => void;
  readonly onResetFilters: () => void;
  readonly domainOptions: readonly string[];
  readonly sortBy: AnatomySortBy;
  readonly onSortChange: (s: AnatomySortBy) => void;
}

export function AnatomyStudiesSidebar({
  collapsed,
  onToggleCollapsed,
  scenes,
  selectedRecordId,
  onSelectRecord,
  filters,
  onUpdateFilters,
  onResetFilters,
  domainOptions,
  sortBy,
  onSortChange,
}: AnatomyStudiesSidebarProps): React.ReactElement {
  if (collapsed) {
    return (
      <div className="w-10 shrink-0 border-r border-default bg-surface flex flex-col items-center py-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          aria-label="Expand studies list"
          onClick={onToggleCollapsed}
        >
          <PanelLeftOpen className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <aside className="w-64 shrink-0 border-r border-default bg-surface flex flex-col overflow-hidden" aria-label="Coded studies list">
      <div className="p-2.5 border-b border-default space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-medium text-secondary">Studies ({scenes.length})</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0"
            aria-label="Collapse studies list"
            onClick={onToggleCollapsed}
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </Button>
        </div>
        <input
          type="search"
          aria-label="Search coded studies"
          placeholder="Filter by key or title..."
          value={filters.query}
          onChange={(e) => onUpdateFilters({ query: e.target.value })}
          className="w-full px-2.5 py-1.5 text-xs rounded border border-default bg-canvas text-primary"
        />
        <select
          aria-label="Filter by domain"
          value={filters.domain}
          onChange={(e) => onUpdateFilters({ domain: e.target.value })}
          className="w-full h-7 px-2 text-xs rounded border border-default bg-canvas text-primary cursor-pointer"
        >
          <option value="ALL">All domains</option>
          {domainOptions.map((d) => (
            <option key={d} value={d}>{formatDomainLabel(d)}</option>
          ))}
        </select>
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Filter by QA band"
            data-testid="anatomy-qa-filter"
            value={filters.qaBand}
            onChange={(e) => onUpdateFilters({ qaBand: e.target.value as AnatomyQaBandFilter })}
            className="flex-1 h-7 px-2 text-xs rounded border border-default bg-canvas text-primary cursor-pointer"
          >
            <option value="ALL">All QA bands</option>
            <option value="HIGH">QA: High</option>
            <option value="MODERATE">QA: Moderate</option>
            <option value="LOW">QA: Low</option>
          </select>
          <button
            type="button"
            data-testid="anatomy-filter-core-triad"
            aria-pressed={filters.coreTriadOnly}
            onClick={() => onUpdateFilters({ coreTriadOnly: !filters.coreTriadOnly })}
            className={`h-7 px-2 rounded border text-xs whitespace-nowrap cursor-pointer ${
              filters.coreTriadOnly
                ? 'border-[var(--status-include-border)] bg-[var(--status-include-bg)] text-[var(--status-include-text)] font-medium'
                : 'border-default bg-canvas text-secondary hover:bg-subtle'
            }`}
          >
            Core triad R
          </button>
        </div>
        <select
          aria-label="Sort coded studies"
          data-testid="anatomy-sort-select"
          value={sortBy}
          onChange={(e) => onSortChange(e.target.value as AnatomySortBy)}
          className="w-full h-7 px-2 text-xs rounded border border-default bg-canvas text-primary cursor-pointer"
        >
          <option value="default">Sort: Default</option>
          <option value="qa_desc">Sort: QA score (high → low)</option>
          <option value="qa_asc">Sort: QA score (low → high)</option>
          <option value="vitals_desc">Sort: Reported vitals (R)</option>
          <option value="year_desc">Sort: Year (newest)</option>
        </select>
        {getActiveAnatomyFilterChips(filters).length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            {getActiveAnatomyFilterChips(filters).map((chip) => (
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
                className="px-1.5 py-0.5 rounded border border-default bg-subtle text-xs text-primary cursor-pointer"
                title="Remove filter"
              >
                {chip.label && formatAnatomyFilterChipLabel(chip, filters)} ×
              </button>
            ))}
            <button
              type="button"
              onClick={onResetFilters}
              className="px-1.5 py-0.5 text-xs underline text-secondary cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--border-default)]">
        {scenes.map((scene) => {
          const isSel = scene.recordId === selectedRecordId;
          const qaLabel = typeof scene.qaTotal === 'number'
            ? `QA ${scene.qaTotal}/8`
            : scene.qaBand
              ? `QA ${formatVisualLabel(scene.qaBand)}`
              : null;
          return (
            <button
              key={scene.recordId}
              type="button"
              onClick={() => onSelectRecord(scene.recordId)}
              className={`w-full text-left px-3 py-2 text-xs cursor-pointer transition-colors ${
                isSel ? 'bg-subtle border-l-2 border-l-[var(--accent-primary)]' : 'hover:bg-subtle'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-secondary">
                <span className="font-mono truncate" data-identifier>{scene.citationKey}</span>
                <span className="shrink-0 flex items-center gap-1.5">
                  {qaLabel && (
                    <span className="px-1.5 py-0 rounded bg-canvas border border-default text-xs font-mono text-primary">
                      {qaLabel}
                    </span>
                  )}
                  <span>{scene.year ?? '—'}</span>
                </span>
              </div>
              <div className="font-medium text-primary line-clamp-2 mt-0.5">{scene.title}</div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
