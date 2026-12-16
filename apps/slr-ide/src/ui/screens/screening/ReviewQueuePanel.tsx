'use client';

import * as React from 'react';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  PanelLeftClose,
  Download,
} from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { Badge } from '@/ui/components/Badge';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type {
  ProtocolVersionUiDto,
  ReviewQueueCountsUiDto,
  ReviewQueueFilterUi,
  ReviewQueueItemUiDto,
  ReviewQueuePageMetaUiDto,
  ScreeningStageUi,
} from '@/ui/types';
import { ReviewQueueSubFilters } from './ReviewQueueSubFilters';

export interface ReviewQueuePanelProps {
  readonly items: ReadonlyArray<ReviewQueueItemUiDto>;
  readonly currentIndex: number;
  readonly stage: ScreeningStageUi;
  readonly filter: ReviewQueueFilterUi;
  readonly subFilter: string | null;
  readonly sort: string;
  readonly counts?: ReviewQueueCountsUiDto | null;
  readonly activeProtocol?: ProtocolVersionUiDto | null;
  readonly pageMeta?: ReviewQueuePageMetaUiDto | null;
  readonly exportUrl?: string | null;
  readonly query: string;
  readonly onSelectIndex: (index: number) => void;
  readonly onMoveSelection: (delta: number) => void;
  readonly onFilterChange: (filter: ReviewQueueFilterUi) => void;
  readonly onSubFilterChange: (sub: string | null) => void;
  readonly onSortChange: (sort: string) => void;
  readonly onNextPage?: () => void;
  readonly onPrevPage?: () => void;
  readonly onQueryChange: (query: string) => void;
  readonly onSearchSubmit: (e: React.FormEvent) => void;
  readonly onToggleCollapse?: () => void;
}

export function ReviewQueuePanel({
  items, currentIndex, stage, filter, subFilter, sort, counts, activeProtocol, pageMeta, exportUrl, query,
  onSelectIndex, onMoveSelection, onFilterChange, onSubFilterChange, onSortChange,
  onNextPage, onPrevPage, onQueryChange, onSearchSubmit, onToggleCollapse,
}: ReviewQueuePanelProps): React.ReactElement {
  const pilotCount = counts?.pilotSampleCount ?? (filter === 'PILOT_SAMPLE' ? (pageMeta?.totalFiltered ?? items.length) : 0);
  const filterOptions = [
    { value: 'ALL_SCREENED', label: `All Screened · ${counts?.screenedCount ?? items.length}` },
    ...(stage === 'STAGE_3'
      ? [{ value: 'PILOT_SAMPLE' as ReviewQueueFilterUi, label: `Pilot sample · ${pilotCount}` }]
      : []),
    { value: 'NEEDS_HUMAN', label: `Needs Review · ${counts?.needsHumanCount ?? 0}` },
    { value: 'INCLUDE', label: `Included · ${counts?.includedCount ?? 0}` },
    { value: 'EXCLUDE', label: `Excluded · ${counts?.excludedCount ?? 0}` },
    { value: 'HUMAN_REVIEWED', label: `Human Reviewed · ${counts?.humanReviewedCount ?? 0}` },
    { value: 'DISAGREEMENT_V1', label: `Disagrees v1 · ${counts?.disagreementWithV1Count ?? 0}` },
    { value: 'REPEAT_DISAGREEMENT', label: `Repeat-run disagreement · ${counts?.repeatDisagreementCount ?? 0}` },
    { value: 'BENCHMARK', label: `Benchmark · ${counts?.benchmarkCount ?? 0}` },
    {
      value: 'UNSCREENED',
      label: `Unscreened · ${counts ? Math.max(0, counts.totalCanonical - counts.screenedCount) : 0}`,
    },
  ];

  const totalFiltered = pageMeta?.totalFiltered ?? items.length;
  const positionOffset = pageMeta?.positionOffset ?? 0;
  const currentPos = items.length > 0 ? positionOffset + currentIndex + 1 : 0;
  const positionText =
    totalFiltered > 0
      ? `Record ${currentPos.toLocaleString('en-US')} of ${totalFiltered.toLocaleString('en-US')}`
      : '0 records';

  return (
    <aside
      aria-label="Review Queue"
      className="flex flex-col h-full bg-surface border-r border-default overflow-hidden select-none"
    >
      {/* Queue Toolbar: Nav, Count & Collapse */}
      <div className="p-2 border-b border-default bg-subtle flex items-center justify-between gap-1 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-primary shrink-0">Queue ({totalFiltered})</span>
          <span className="text-xs text-muted truncate" title={positionText}>
            · {positionText}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            className="h-7 w-7 p-0"
            disabled={currentIndex <= 0 && !pageMeta?.prevCursor}
            onClick={() => onMoveSelection(-1)}
            aria-label="Previous record"
            title="Previous record (K)"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 w-7 p-0"
            disabled={currentIndex >= items.length - 1 && !pageMeta?.nextCursor}
            onClick={() => onMoveSelection(1)}
            aria-label="Next record"
            title="Next record (J)"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
          {onToggleCollapse && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0 text-muted hover:text-primary ml-0.5"
              onClick={onToggleCollapse}
              aria-label="Collapse review queue"
              title="Collapse queue to rail"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Filter Select, Sort & Search */}
      <div className="p-2 border-b border-default bg-surface flex flex-col gap-1.5 shrink-0">
        <select
          aria-label="Queue Filter"
          value={filter}
          onChange={(e) => onFilterChange(e.target.value as ReviewQueueFilterUi)}
          className="h-7 px-2 text-xs rounded border border-default bg-subtle text-primary w-full focus:outline-none focus:ring-1 focus:ring-accent"
        >
          {filterOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <ReviewQueueSubFilters
          stage={stage}
          filter={filter}
          subFilter={subFilter}
          counts={counts}
          activeProtocol={activeProtocol}
          onSubFilterChange={onSubFilterChange}
        />

        <div className="flex items-center gap-1.5">
          <select
            aria-label="Sort queue by"
            value={sort}
            onChange={(e) => onSortChange(e.target.value)}
            className="h-7 px-1.5 text-xs rounded border border-default bg-subtle text-muted hover:text-primary w-full focus:outline-none"
          >
            <option value="NEEDS_HUMAN_FIRST">Sort: Needs review first</option>
            <option value="NEWEST_RESULT">Sort: Newest result</option>
            <option value="TITLE">Sort: Title</option>
          </select>
        </div>

        <form onSubmit={onSearchSubmit} className="relative w-full">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted pointer-events-none" />
          <Input
            type="search"
            aria-label="Search review queue"
            placeholder="Search ID, title, author, DOI, year..."
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            className="h-7 pl-8 text-xs bg-subtle"
          />
        </form>
      </div>

      {/* Queue Item List */}
      <div className="flex-1 overflow-y-auto divide-y divide-default">
        {items.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted">
            No records in this queue filter.
          </div>
        ) : (
          items.map((it, idx) => {
            const isSelected = idx === currentIndex;
            const dec = it.status.effectiveDecision;
            const isNeedsHuman = it.status.needsHuman || it.disagreesWithV1;

            return (
              <button
                key={it.record.id}
                type="button"
                onClick={() => onSelectIndex(idx)}
                className={`w-full p-2 text-left flex flex-col gap-1 transition-colors cursor-pointer ${
                  isSelected ? 'bg-subtle border-l-2 border-accent' : 'hover:bg-subtle/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs text-muted truncate">
                    {it.record.year ? it.record.year : '—'}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {isNeedsHuman && (
                      <span title="Needs human review" className="text-status-review-fg">
                        <AlertCircle className="h-3 w-3" />
                      </span>
                    )}
                    {it.fullTextNeedsCheck && (
                      <Badge variant="review" className="text-xs px-1 py-0 h-4">
                        Check
                      </Badge>
                    )}
                    {it.status.source === 'HUMAN' && (
                      <Badge variant="default" className="text-xs px-1 py-0 h-4">
                        Decided
                      </Badge>
                    )}
                    {dec && (
                      <Badge
                        variant={dec === 'INCLUDE' ? 'include' : 'exclude'}
                        className="text-xs px-1 py-0 h-4"
                      >
                        {formatEnumLabel(dec)}
                      </Badge>
                    )}
                    {!dec && it.status.source === 'AI' && it.status.outcomeStatus === 'NOT_ASSESSED' && (
                      <Badge variant="review" className="text-xs px-1 py-0 h-4">
                        Not assessed
                      </Badge>
                    )}
                  </div>
                </div>

                <span className="text-xs font-medium text-primary line-clamp-2 leading-tight">
                  {it.record.title}
                </span>

                <span className="text-xs text-muted truncate">
                  {it.record.authors ? it.record.authors.split(',')[0] + ' et al.' : it.record.id}
                </span>
              </button>
            );
          })
        )}
      </div>

      {/* Footer: Pagination & Export */}
      <div className="p-1.5 px-2 border-t border-default bg-subtle flex items-center justify-between text-xs shrink-0">
        <div className="flex items-center gap-1">
          {pageMeta?.prevCursor && onPrevPage && (
            <Button
              size="sm"
              variant="outline"
              className="h-6 text-xs px-1.5"
              onClick={onPrevPage}
            >
              Prev 50
            </Button>
          )}
          {pageMeta?.nextCursor && onNextPage && (
            <Button
              size="sm"
              variant="outline"
              className="h-6 text-xs px-1.5"
              onClick={onNextPage}
            >
              Next 50
            </Button>
          )}
        </div>
        {exportUrl && (
          <a
            href={exportUrl}
            download
            className="inline-flex items-center gap-1 text-xs text-muted hover:text-primary transition-colors cursor-pointer"
            title="Export filtered records as CSV"
          >
            <Download className="h-3 w-3" />
            <span>Export view</span>
          </a>
        )}
      </div>
    </aside>
  );
}
