'use client';

import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { Badge } from '@/ui/components/Badge';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import { matchesRecordSearchQuery } from '@/domain/shared/record-search';
import { CODING_QUEUE_FILTER_OPTIONS, type CodingQueueFilter } from '@/domain/coding/queue-filters';
import { formatQueueValidationTooltip } from './coding-save-feedback';
import type { CodingWorkbenchItem } from './types';

export interface CodingQueuePanelProps {
  readonly items: ReadonlyArray<CodingWorkbenchItem>;
  readonly allItems?: ReadonlyArray<CodingWorkbenchItem>;
  readonly currentId: string | null;
  readonly unsavedRecordId?: string | null;
  readonly filter: string;
  readonly isCollapsed: boolean;
  readonly filterCounts?: Readonly<Record<CodingQueueFilter, number>>;
  readonly onToggleCollapse: () => void;
  readonly onSelectId: (id: string) => void;
  readonly onFilterChange: (filter: CodingQueueFilter) => void;
}

export function CodingQueuePanel({
  items,
  allItems,
  currentId,
  unsavedRecordId,
  filter,
  isCollapsed,
  filterCounts,
  onToggleCollapse,
  onSelectId,
  onFilterChange,
}: CodingQueuePanelProps): React.ReactElement {
  const [searchQuery, setSearchQuery] = useState('');
  const hasSearch = searchQuery.trim().length > 0;

  const indexedItems = useMemo(
    () => items.map((item, idx) => ({ item, queueNumber: idx + 1 })),
    [items]
  );

  const filteredEntries = useMemo(
    () =>
      indexedItems.filter(({ item, queueNumber }) =>
        matchesRecordSearchQuery(item.record, searchQuery, { queueNumber })
      ),
    [indexedItems, searchQuery]
  );

  const matchesInAllCount = useMemo(() => {
    if (!hasSearch || filteredEntries.length > 0 || filter === 'ALL' || !allItems || allItems.length === 0) {
      return 0;
    }
    let count = 0;
    for (let i = 0; i < allItems.length; i++) {
      const entry = allItems[i];
      if (entry && matchesRecordSearchQuery(entry.record, searchQuery, { queueNumber: i + 1 })) {
        count++;
      }
    }
    return count;
  }, [hasSearch, filteredEntries.length, filter, allItems, searchQuery]);

  const isCurrentInFiltered = Boolean(
    currentId && filteredEntries.some((entry) => entry.item.record.id === currentId)
  );

  if (isCollapsed) {
    return (
      <aside
        aria-label="Collapsed coding queue rail"
        className="w-12 h-full border-r border-default bg-subtle flex flex-col items-center py-2 shrink-0 select-none"
      >
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleCollapse}
          className="h-8 w-8 text-muted hover:text-primary"
          aria-label="Expand coding queue"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
        <div className="flex-1 flex items-center justify-center pointer-events-none">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted -rotate-90 whitespace-nowrap">
            Queue ({items.length})
          </span>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Coding queue"
      className="w-[280px] h-full border-r border-default bg-surface flex flex-col shrink-0 overflow-hidden"
    >
      <div className="p-2.5 border-b border-default bg-subtle space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-semibold text-primary">Queue</span>
            <Badge variant="outline" className="text-xs font-mono">
              {hasSearch ? `${filteredEntries.length} / ${items.length}` : items.length}
            </Badge>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            className="h-7 w-7 text-muted hover:text-primary"
            aria-label="Collapse coding queue"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
        </div>

        <div className="relative w-full">
          <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted pointer-events-none" />
          <Input
            type="search"
            aria-label="Filter coding queue"
            data-testid="coding-queue-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filteredEntries.length > 0) {
                e.preventDefault();
                onSelectId(filteredEntries[0]!.item.record.id);
              } else if (e.key === 'Escape' && hasSearch) {
                e.preventDefault();
                setSearchQuery('');
              }
            }}
            placeholder="Search ID, title, author, DOI, year..."
            className="h-7 pl-7 text-xs bg-surface"
          />
        </div>

        <select
          aria-label="Filter status"
          value={filter}
          onChange={(e) => onFilterChange(e.target.value as CodingQueueFilter)}
          className="w-full h-7 text-xs rounded border border-default bg-surface px-2 text-primary"
        >
          {CODING_QUEUE_FILTER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label} · {filterCounts?.[opt.value] ?? 0}
            </option>
          ))}
        </select>

        <select
          id="paper-select"
          aria-label="Papers"
          value={isCurrentInFiltered ? (currentId ?? '') : ''}
          onChange={(e) => {
            if (e.target.value) onSelectId(e.target.value);
          }}
          disabled={filteredEntries.length === 0}
          className="w-full text-xs h-7 px-2 rounded border border-default bg-surface text-primary truncate disabled:opacity-60"
        >
          {filteredEntries.length === 0 ? (
            <option value="">No matching papers</option>
          ) : (
            <>
              {!isCurrentInFiltered && (
                <option value="" disabled>
                  Select matching paper ({filteredEntries.length})...
                </option>
              )}
              {filteredEntries.map(({ item, queueNumber }) => (
                <option key={item.record.id} value={item.record.id} data-identifier="true">
                  #{queueNumber} [{item.record.id.length > 12 ? item.record.id.slice(-8) : item.record.id}] {item.record.title.length > 38 ? `${item.record.title.slice(0, 38)}...` : item.record.title}
                </option>
              ))}
            </>
          )}
        </select>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="Coding queue paper list"
        className="flex-1 overflow-y-auto divide-y divide-default focus:outline-none focus:ring-1 focus:ring-accent"
      >
        {filteredEntries.length === 0 ? (
          <div className="p-4 text-center space-y-2">
            <p className="text-xs text-muted">
              {hasSearch && matchesInAllCount > 0
                ? `No papers match in this filter. ${matchesInAllCount} match${matchesInAllCount === 1 ? '' : 'es'} in All.`
                : hasSearch
                  ? 'No papers match the current search or filter.'
                  : 'No papers match the current filter.'}
            </p>
            {(matchesInAllCount > 0 || hasSearch) && (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {matchesInAllCount > 0 && (
                  <Button type="button" size="sm" variant="outline" onClick={() => onFilterChange('ALL')} className="h-7 text-xs">
                    Show in All ({matchesInAllCount})
                  </Button>
                )}
                {hasSearch && (
                  <Button type="button" size="sm" variant="outline" onClick={() => setSearchQuery('')} className="h-7 text-xs">
                    Clear search
                  </Button>
                )}
              </div>
            )}
          </div>
        ) : (
          filteredEntries.map(({ item, queueNumber }) => {
            const isSelected = item.record.id === currentId;
            const isPreDrawLocked = item.blindLockReason === 'SNOWBALL_PRE_DRAW_LOCK';
            const isCoreMode = filter === 'INDEPENDENT_CORE' || item.blindLockReason === 'INDEPENDENT_CORE_PENDING';
            const coding = isPreDrawLocked ? null : isCoreMode ? (item.blindHumanRecord ?? null) : item.codingRecord;
            const statusKey = isPreDrawLocked
              ? 'BLIND_LOCKED'
              : isCoreMode
                ? 'IN_REVIEW'
                : (item.studyStatus ?? (coding?.coderType === 'AI' ? 'AI_ONLY' : 'VERIFIED'));

            return (
              <button
                key={item.record.id}
                type="button"
                onClick={() => onSelectId(item.record.id)}
                aria-pressed={isSelected}
                className={`w-full text-left p-3 transition-colors flex flex-col gap-1 cursor-pointer select-none ${
                  isSelected ? 'bg-subtle border-l-2 border-accent font-medium' : 'hover:bg-subtle/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs text-muted">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span data-identifier="true" title={`Paper #${queueNumber} · ID: ${item.record.id}`} className="font-mono text-xs truncate">
                      #{queueNumber} · {item.record.id.length > 12 ? item.record.id.slice(-8) : item.record.id}
                    </span>
                    {coding && (
                      <span
                        data-identifier="true"
                        className={`text-[10px] font-mono px-1 py-0.2 rounded font-semibold shrink-0 ${
                          statusKey === 'VERIFIED'
                            ? 'bg-status-include-bg text-status-include-fg border border-status-include-border'
                            : statusKey === 'IN_REVIEW'
                              ? 'bg-status-review-bg text-status-review-fg border border-status-review-border'
                              : 'bg-surface text-secondary border border-default'
                        }`}
                      >
                        {isCoreMode
                          ? 'Blind saved'
                          : statusKey === 'VERIFIED'
                            ? formatEnumLabel('HUMAN_REVIEWED')
                            : formatEnumLabel(statusKey)}
                      </span>
                    )}
                    {unsavedRecordId === item.record.id && (
                      <span className="text-[10px] font-mono px-1 py-0.2 rounded font-semibold shrink-0 bg-status-review-bg text-status-review-fg border border-status-review-border">
                        Unsaved
                      </span>
                    )}
                  </div>
                  {isPreDrawLocked ? (
                    <StatusBadge status="needs_review" label="Blind locked" />
                  ) : coding ? (
                    <div title={formatQueueValidationTooltip(coding)} className="shrink-0">
                      <StatusBadge
                        status={coding.status === 'VALID' ? 'include' : coding.status === 'VALID_WITH_FLAGS' || coding.status === 'INCOMPLETE' ? 'needs_review' : 'neutral'}
                        label={formatEnumLabel(coding.status)}
                      />
                    </div>
                  ) : (
                    <span className="font-mono text-xs text-muted shrink-0">
                      {isCoreMode ? 'Pending blind' : 'Uncoded'}
                    </span>
                  )}
                </div>

                <div className="text-xs text-primary font-medium line-clamp-2 leading-snug">
                  {item.record.title}
                </div>

                <div className="text-xs text-muted truncate">
                  {item.record.authors || 'Unknown authors'} {item.record.year ? `(${item.record.year})` : ''}
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
