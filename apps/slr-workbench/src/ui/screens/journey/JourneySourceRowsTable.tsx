'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, Download, Search, X } from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { ENUM_DISPLAY_LABELS, formatEnumLabel } from '@/ui/lib/enum-labels';
import type { JourneySourceRowDto, JourneyUiFilters } from './journey-types';
import { formatPageRange, sourceRowStatusVariant } from './journey-ui-helpers';

function labelSourceCode(raw: string): string {
  return ENUM_DISPLAY_LABELS[raw] ? formatEnumLabel(raw) : raw;
}

interface JourneySourceRowsTableProps {
  readonly filters: JourneyUiFilters;
  readonly rows: readonly JourneySourceRowDto[];
  readonly total: number;
  readonly loading: boolean;
  readonly onUpdateFilters: (patch: Partial<JourneyUiFilters>) => void;
  readonly onSelectRecord: (recordId: string) => void;
  readonly onExport?: (format: 'csv' | 'json') => void;
}

const selectClass = (active: boolean): string =>
  `h-7 px-2 rounded-md border text-xs bg-surface text-primary cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-60 ${
    active ? 'border-[var(--accent-primary)] font-medium' : 'border-default'
  }`;

export function JourneySourceRowsTable({
  filters,
  rows,
  total,
  loading,
  onUpdateFilters,
  onSelectRecord,
  onExport,
}: JourneySourceRowsTableProps): React.ReactElement {
  const totalPages = Math.max(1, Math.ceil(total / 50));
  const hasActiveFilter =
    filters.sourceStatus !== 'ALL' || filters.arm !== 'ALL' || filters.q.trim().length > 0 || filters.bucket !== 'ALL';

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="border-b border-default bg-surface shrink-0">
        <div className="px-3 py-2 flex flex-wrap items-center gap-2">
          <div className="inline-flex p-0.5 rounded-md border border-default bg-subtle text-xs">
            {(['canonical', 'all_with_dupes', 'sources'] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                onClick={() => onUpdateFilters({ scope: sc })}
                className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                  filters.scope === sc
                    ? 'bg-accent text-accent-contrast font-semibold'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                {sc === 'canonical' ? 'Canonical' : sc === 'all_with_dupes' ? 'All + dupes' : 'Raw source rows'}
              </button>
            ))}
          </div>

          <div className="relative flex-1 min-w-[170px]">
            <Search className="h-3.5 w-3.5 text-muted pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <Input
              aria-label="Search raw source rows"
              placeholder="Search raw title, DOI, row ID..."
              value={filters.q}
              onChange={(e) => onUpdateFilters({ q: e.target.value })}
              className="h-7 w-full pl-8 pr-7 text-xs"
            />
            {filters.q.length > 0 && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => onUpdateFilters({ q: '' })}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-primary cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="px-3 py-1.5 border-t border-default bg-subtle/50 flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Filter raw source arm"
            value={filters.bucket === 'db_removed_pre' ? 'DATABASES' : filters.arm}
            disabled={filters.bucket === 'db_removed_pre'}
            onChange={(e) => onUpdateFilters({ arm: e.target.value as JourneyUiFilters['arm'] })}
            className={selectClass(filters.arm !== 'ALL')}
          >
            <option value="ALL">All arms</option>
            <option value="DATABASES">Databases</option>
            <option value="OTHER_METHODS">Other methods</option>
          </select>

          <select
            aria-label="Filter raw source status"
            value={filters.sourceStatus}
            onChange={(e) => onUpdateFilters({ sourceStatus: e.target.value })}
            className={selectClass(filters.sourceStatus !== 'ALL')}
          >
            <option value="ALL">All statuses</option>
            <option value="REMOVED_PRE">Pre-screen removed (dupes / invalid)</option>
            <option value="PRIMARY">Primary</option>
            <option value="DUP_WITHIN_FILE">Duplicate within file</option>
            <option value="DUP_EXISTING">Duplicate of an existing record</option>
            <option value="REMOVED_AUTOMATION">Removed by automation</option>
            <option value="INVALID">Invalid</option>
          </select>

          {hasActiveFilter && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() => onUpdateFilters({ sourceStatus: 'ALL', arm: 'ALL', q: '', bucket: 'ALL' })}
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {loading && rows.length === 0 ? (
          <div className="p-6 text-sm text-muted">Loading raw source rows...</div>
        ) : rows.length === 0 ? (
          <div className="p-6 text-sm text-muted">No raw source rows match the filter.</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-subtle border-b border-default text-muted">
              <tr>
                <th className="py-2 px-3 font-medium">Raw Title / Row</th>
                <th className="py-2 px-2 font-medium">Batch &amp; Source</th>
                <th className="py-2 px-2 font-medium">Ingest Status</th>
                <th className="py-2 px-3 font-medium">Linked Record</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-default">
              {rows.map((r) => (
                <tr key={r.sourceRowId} className="hover:bg-subtle/60">
                  <td className="py-2 px-3 max-w-[260px]">
                    <div className="font-medium text-primary truncate" title={r.rawTitle}>
                      {r.rawTitle || '(untitled row)'}
                    </div>
                    <div data-identifier="true" className="text-muted font-mono text-xs truncate">
                      row #{r.rowIndex} · {r.rawYear ?? 'n.d.'} {r.rawDoi ? `· ${r.rawDoi}` : ''}
                    </div>
                  </td>
                  <td className="py-2 px-2 text-secondary">
                    <div className="font-medium">{r.sourceDb}</div>
                    <div data-identifier="true" className="text-muted font-mono text-xs truncate max-w-[170px]" title={r.batchFileName}>
                      {r.batchFileName} ({r.batchFileSha256.slice(0, 8)})
                    </div>
                  </td>
                  <td className="py-2 px-2">
                    <Badge variant={sourceRowStatusVariant(r.status)} className="text-xs px-1.5 py-0">
                      {labelSourceCode(r.status)}
                    </Badge>
                    {r.matchedBy && <div className="text-xs text-muted mt-0.5">{labelSourceCode(r.matchedBy)}</div>}
                  </td>
                  <td className="py-2 px-3">
                    {r.canonicalRecordId ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        onClick={() => {
                          onUpdateFilters({ scope: 'canonical' });
                          onSelectRecord(r.canonicalRecordId!);
                        }}
                      >
                        Inspect {r.canonicalRecordId.slice(-8)}
                      </Button>
                    ) : (
                      <span className="text-muted">None (invalid row)</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="px-3 py-1.5 border-t border-default bg-subtle/40 flex flex-wrap items-center justify-between gap-2 text-xs text-muted shrink-0">
        <span className="tabular-nums">{formatPageRange(filters.page, 50, total)}</span>
        <div className="flex items-center gap-2">
          {onExport && (
            <div className="flex items-center gap-1">
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs gap-1" data-testid="journey-export-csv" onClick={() => onExport('csv')}>
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>Export CSV</span>
              </Button>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs gap-1" data-testid="journey-export-json" onClick={() => onExport('json')}>
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>Export JSON</span>
              </Button>
            </div>
          )}
          <span aria-hidden="true" className="h-3.5 w-px bg-border-default" />
          <div className="flex items-center gap-1">
            <span className="tabular-nums mr-1">
              Page {filters.page} / {totalPages}
            </span>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs gap-0.5" disabled={filters.page <= 1} onClick={() => onUpdateFilters({ page: filters.page - 1 })}>
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Prev</span>
            </Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs gap-0.5" disabled={filters.page >= totalPages} onClick={() => onUpdateFilters({ page: filters.page + 1 })}>
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
