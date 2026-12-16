'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import type { RunFeedFilter, RunFeedSort } from '@/domain/screening/run-call-detail';
import type { RunFeedItem, RunTelemetrySummary } from '@/domain/screening/run-telemetry';
import type { ScreeningStage } from '@/domain/screening/types';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';

interface RunRecordsTableProps {
  readonly projectId: string;
  readonly runId: string;
  readonly stage: ScreeningStage;
  readonly feed: readonly RunFeedItem[];
  readonly initialNextCursor?: string | null;
  readonly telemetry: RunTelemetrySummary;
  readonly selectedCallId: string | null;
  readonly onSelectCall: (callId: string | null, recordId: string) => void;
  readonly onFeedItemsChange?: (items: readonly RunFeedItem[]) => void;
}

const PAGE_LIMIT = 50;

export function RunRecordsTable({
  projectId,
  runId,
  stage,
  feed,
  initialNextCursor = null,
  telemetry,
  selectedCallId,
  onSelectCall,
  onFeedItemsChange,
}: RunRecordsTableProps): React.JSX.Element {
  const [filter, setFilter] = useState<RunFeedFilter>('ALL');
  const [sort, setSort] = useState<RunFeedSort>('TIME');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [items, setItems] = useState<readonly RunFeedItem[]>(feed);
  const [cursorStack, setCursorStack] = useState<readonly (string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loading, setLoading] = useState(false);

  const isStage4 = stage === 'STAGE_4';
  const currentCursor = cursorStack[cursorStack.length - 1] ?? null;
  const pageNumber = cursorStack.length;

  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setCursorStack([null]);
    }, 200);
    return () => clearTimeout(handle);
  }, [searchInput]);

  useEffect(() => {
    setFilter('ALL');
    setSort('TIME');
    setSearchInput('');
    setDebouncedQuery('');
    setCursorStack([null]);
    setItems(feed);
    setNextCursor(initialNextCursor ?? null);
  }, [runId, feed, initialNextCursor]);

  useEffect(() => {
    if (filter === 'ALL' && sort === 'TIME' && !debouncedQuery && currentCursor === null) {
      setItems(feed);
      setNextCursor(initialNextCursor ?? null);
      onFeedItemsChange?.(feed);
    }
  }, [feed, initialNextCursor, filter, sort, debouncedQuery, currentCursor, onFeedItemsChange]);

  const fetchFeedPage = useCallback(
    async (targetFilter: RunFeedFilter, targetSort: RunFeedSort, targetQuery: string, targetCursor: string | null) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          runId,
          feedOnly: 'true',
          feedFilter: targetFilter,
          sort: targetSort,
          limit: String(PAGE_LIMIT),
        });
        if (targetQuery) params.set('q', targetQuery);
        if (targetCursor) params.set('cursor', targetCursor);
        const res = await fetch(`/api/projects/${projectId}/runs?${params.toString()}`);
        if (res.ok) {
          const data = (await res.json()) as {
            feed?: RunFeedItem[];
            items?: RunFeedItem[];
            nextCursor: string | null;
          };
          const feedItems = data.feed ?? data.items ?? [];
          setItems(feedItems);
          setNextCursor(data.nextCursor);
          onFeedItemsChange?.(feedItems);
        }
      } finally {
        setLoading(false);
      }
    },
    [projectId, runId, onFeedItemsChange]
  );

  useEffect(() => {
    if (filter === 'ALL' && sort === 'TIME' && !debouncedQuery && currentCursor === null) return;
    void fetchFeedPage(filter, sort, debouncedQuery, currentCursor);
  }, [filter, sort, debouncedQuery, currentCursor, fetchFeedPage]);

  const filterChips: ReadonlyArray<{ readonly key: RunFeedFilter; readonly label: string; readonly count: number }> = isStage4
    ? [
        { key: 'ALL', label: 'All', count: telemetry.totalResults },
        { key: 'VALID', label: 'Valid', count: telemetry.validCount ?? 0 },
        { key: 'INVALID', label: 'Invalid', count: telemetry.invalidCount ?? 0 },
        { key: 'CUTOFF', label: 'Cut-off', count: telemetry.cutoffCount ?? 0 },
        { key: 'NOT_ASSESSED', label: 'Not assessed', count: telemetry.notAssessedCount ?? 0 },
        { key: 'NEEDS_HUMAN', label: 'Needs review', count: telemetry.needsHumanCount },
        { key: 'UNVERIFIED_QUOTE', label: 'Unverified quote', count: telemetry.unverifiedQuoteRecordsCount },
      ]
    : [
        { key: 'ALL', label: 'All', count: telemetry.totalResults },
        { key: 'INCLUDE', label: 'Include', count: telemetry.includeCount },
        { key: 'EXCLUDE', label: 'Exclude', count: telemetry.excludeCount },
        { key: 'NOT_ASSESSED', label: 'Not assessed', count: telemetry.notAssessedCount ?? 0 },
        { key: 'NEEDS_HUMAN', label: 'Needs review', count: telemetry.needsHumanCount },
        { key: 'UNVERIFIED_QUOTE', label: 'Unverified quote', count: telemetry.unverifiedQuoteRecordsCount },
      ];

  return (
    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden" data-testid="run-records-table-card">
      <div className="border-b border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Evaluated Records ({telemetry.totalResults.toLocaleString('en-US')})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search ID or title..."
                data-testid="run-records-search-input"
                className="h-7 w-48 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] pl-8 pr-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </div>
            <select
              value={sort}
              onChange={(e) => { setSort(e.target.value as RunFeedSort); setCursorStack([null]); }}
              aria-label="Sort records"
              data-testid="run-records-sort-select"
              className="h-7 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            >
              <option value="TIME">Sort: Time (newest)</option>
              <option value="LATENCY">Sort: Latency (high→low)</option>
              <option value="TOKENS">Sort: Tokens (high→low)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter records">
            {filterChips.map((chip) => {
              const active = filter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => { setFilter(chip.key); setCursorStack([null]); }}
                  data-testid={`run-filter-chip-${chip.key.toLowerCase()}`}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--accent-primary)] text-[var(--text-inverse)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {chip.label} ({chip.count.toLocaleString('en-US')})
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            {loading && <span className="text-[var(--text-muted)]">Loading…</span>}
            <Button size="sm" variant="ghost" disabled={pageNumber <= 1 || loading} onClick={() => setCursorStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev))}>
              Prev
            </Button>
            <span className="font-mono">Page {pageNumber}</span>
            <Button size="sm" variant="ghost" disabled={!nextCursor || loading} onClick={() => nextCursor && setCursorStack((prev) => [...prev, nextCursor])}>
              Next
            </Button>
          </div>
        </div>
      </div>

      <div>
        <table className="w-full text-left text-xs" data-testid="run-records-table">
          <thead className="border-b border-[var(--border-default)] bg-[var(--bg-elevated)] text-[11px] uppercase text-[var(--text-secondary)]">
            <tr>
              <th className="px-2 py-2 font-semibold whitespace-nowrap">Record ID</th>
              <th className="px-2 py-2 font-semibold">Title</th>
              <th className="px-2 py-2 font-semibold whitespace-nowrap">{isStage4 ? 'Status' : 'Decision'}</th>
              <th className="px-2 py-2 font-semibold whitespace-nowrap">{isStage4 ? 'Segs' : 'Code'}</th>
              <th className="px-2 py-2 font-semibold text-right whitespace-nowrap">Quotes</th>
              <th className="px-2 py-2 font-semibold text-right whitespace-nowrap">Latency</th>
              <th className="px-2 py-2 font-semibold text-right whitespace-nowrap">Tokens</th>
              <th className="px-2 py-2 font-semibold whitespace-nowrap">Flag</th>
              <th className="px-2 py-2 font-semibold text-right whitespace-nowrap">Open</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {items.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                  No records match the active filter.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const totalTokens = item.inputTokens + item.outputTokens + item.thinkingTokens;
                const isSelected = Boolean(selectedCallId && item.llmCallId === selectedCallId);
                const hasUnverifiedQuote = item.verifiedQuotesCount < item.totalQuotesCount;
                const secondaryCount = Math.max(0, item.allCodes.length - 1);
                return (
                  <tr
                    key={`${item.recordId}-${item.createdAt}`}
                    onClick={() => onSelectCall(item.llmCallId ?? null, item.recordId)}
                    data-testid={`run-record-row-${item.recordId}`}
                    className={`cursor-pointer transition-colors hover:bg-[var(--bg-hover)] ${isSelected ? 'bg-[var(--bg-selected)]' : ''}`}
                  >
                    <td data-identifier="record-id" title={item.recordId} className="px-2 py-2.5 font-mono text-[11px] font-medium text-[var(--text-primary)] whitespace-nowrap">{item.recordId.slice(-8)}</td>
                    <td className="px-2 py-2.5 max-w-[140px] xl:max-w-[190px]">
                      <div className="truncate font-medium text-[var(--text-primary)]" title={item.title}>{item.title}</div>
                      {item.year && <div className="text-[10px] font-mono text-[var(--text-muted)]">{item.year}</div>}
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap">
                      {item.outcomeStatus === 'NOT_ASSESSED' || item.codingStatus === 'NOT_ASSESSED' ? (
                        <Badge variant="review">Not assessed</Badge>
                      ) : isStage4 ? (
                        <Badge variant={item.codingStatus === 'VALID' ? 'include' : item.codingStatus === 'CUTOFF' ? 'review' : 'exclude'}>
                          {item.codingStatus === 'CUTOFF' ? 'Cut-off' : item.codingStatus === 'INVALID' ? 'Invalid' : 'Valid'}
                        </Badge>
                      ) : (
                        <Badge variant={item.decision === 'INCLUDE' ? 'include' : 'exclude'}>
                          {item.decision === 'INCLUDE' ? 'Include' : 'Exclude'}
                        </Badge>
                      )}
                    </td>
                    <td data-identifier="primary-code" className="px-2 py-2.5 font-mono text-[11px] text-[var(--text-primary)] whitespace-nowrap">
                      {item.outcomeStatus === 'NOT_ASSESSED' || item.codingStatus === 'NOT_ASSESSED' ? (
                        <span className="text-[var(--text-secondary)]">{item.errorCode ?? '—'}</span>
                      ) : isStage4 ? (
                        <span>{item.segments ?? 1} seg{(item.segments ?? 1) === 1 ? '' : 's'}</span>
                      ) : item.primaryCode ? (
                        <span>{item.primaryCode}{secondaryCount > 0 ? ` (+${secondaryCount})` : ''}</span>
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono text-[11px] whitespace-nowrap">
                      {isStage4 && item.blindLocked ? <span className="text-[var(--text-muted)]">—</span> : (
                        <span className={hasUnverifiedQuote ? 'text-[var(--status-warning)] font-semibold' : 'text-[var(--text-secondary)]'}>
                          {item.verifiedQuotesCount}/{item.totalQuotesCount}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono text-[11px] text-[var(--text-primary)] whitespace-nowrap">{(item.durationMs / 1000).toFixed(2)} s</td>
                    <td className="px-2 py-2.5 text-right font-mono text-[11px] text-[var(--text-primary)] whitespace-nowrap">{totalTokens.toLocaleString('en-US')}</td>
                    <td className="px-2 py-2.5 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {isStage4 && item.blindLocked && <Badge variant="review" data-testid={`run-feed-blind-locked-${item.recordId}`}>Blind locked</Badge>}
                        {item.needsHuman ? <Badge variant="review">Needs review</Badge> : !(isStage4 && item.blindLocked) ? <span className="text-[var(--text-muted)]">—</span> : null}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <a
                        href={
                          isStage4
                            ? `/?screen=coding&record=${encodeURIComponent(item.recordId)}`
                            : `/?screen=review&stage=${stage}&record=${encodeURIComponent(item.recordId)}`
                        }
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[var(--accent-primary)] hover:underline"
                      >
                        {isStage4 ? 'Coding' : 'Review'} <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
