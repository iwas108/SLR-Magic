'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, Download, Loader2, Search, X } from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import {
  formatJourneyDisplayText,
  JOURNEY_BUCKET_LABELS,
  stepStatusClass,
  type JourneyRecordRowDto,
  type JourneyUiFilters,
} from './journey-types';
import {
  countActiveJourneyFilters,
  formatPageRange,
  formatTerminalDisplay,
  shortStageLabel,
} from './journey-ui-helpers';

interface JourneyRecordsTableProps {
  readonly filters: JourneyUiFilters;
  readonly records: readonly JourneyRecordRowDto[];
  readonly sourceDbs: readonly string[];
  readonly exclusionCodes?: readonly string[];
  readonly total: number;
  readonly selectedRecordId: string | null;
  readonly loading: boolean;
  readonly onUpdateFilters: (patch: Partial<JourneyUiFilters>) => void;
  readonly onResetFilters: () => void;
  readonly onSelectRecord: (recordId: string) => void;
  readonly onHoverRecord?: (row: JourneyRecordRowDto | null) => void;
  readonly onExport?: (format: 'csv' | 'json') => void;
}

const EXCLUSION_CODE_OPTIONS = ['EC-1', 'EC-2', 'EC-3', 'EC-4', 'EC-5', 'EC-6', 'EC-7', 'EC-8', 'EC-9'] as const;

const selectClass = (active: boolean): string =>
  `h-7 px-2 rounded-md border text-xs bg-surface text-primary cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent ${
    active ? 'border-[var(--accent-primary)] font-medium' : 'border-default'
  }`;

export function JourneyRecordsTable({
  filters,
  records,
  sourceDbs,
  exclusionCodes,
  total,
  selectedRecordId,
  loading,
  onUpdateFilters,
  onResetFilters,
  onSelectRecord,
  onHoverRecord,
  onExport,
}: JourneyRecordsTableProps): React.ReactElement {
  const totalPages = Math.max(1, Math.ceil(total / 50));
  const hasActiveFilter = countActiveJourneyFilters(filters) > 0;
  const effectiveExclusionCodes = exclusionCodes && exclusionCodes.length > 0 ? exclusionCodes : EXCLUSION_CODE_OPTIONS;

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
              aria-label="Search journey records"
              placeholder="Search title, DOI, author, ID..."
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

          {loading && records.length > 0 && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted shrink-0" aria-hidden="true" />
          )}
        </div>

        <div className="px-3 py-1.5 border-t border-default bg-subtle/50 flex flex-wrap items-center gap-1.5">
          <select aria-label="Filter arm" value={filters.arm} onChange={(e) => onUpdateFilters({ arm: e.target.value as JourneyUiFilters['arm'] })} className={selectClass(filters.arm !== 'ALL')}>
            <option value="ALL">All arms</option>
            <option value="DATABASES">Databases</option>
            <option value="OTHER_METHODS">Other methods</option>
          </select>

          <select aria-label="Filter source database" value={filters.sourceDb} onChange={(e) => onUpdateFilters({ sourceDb: e.target.value })} className={selectClass(filters.sourceDb !== 'ALL')}>
            <option value="ALL">All sources</option>
            {sourceDbs.map((db) => (
              <option key={db} value={db}>{db}</option>
            ))}
          </select>

          <select aria-label="Filter decision actor" value={filters.actor} onChange={(e) => onUpdateFilters({ actor: e.target.value })} className={selectClass(filters.actor !== 'ALL')}>
            <option value="ALL">All actors</option>
            <option value="AI_ONLY">AI only</option>
            <option value="HUMAN_CONFIRMED">Human confirmed</option>
            <option value="HUMAN_OVERRIDDEN">Human overridden</option>
            <option value="UNSCREENED">Unscreened</option>
          </select>

          <select aria-label="Filter exclusion code" value={filters.exclusionCode} onChange={(e) => onUpdateFilters({ exclusionCode: e.target.value })} className={selectClass(filters.exclusionCode !== 'ALL')}>
            <option value="ALL">All exclusions</option>
            {effectiveExclusionCodes.map((code) => (
              <option key={code} value={code}>{code}</option>
            ))}
          </select>

          <select aria-label="Filter QA band" value={filters.qaBand} onChange={(e) => onUpdateFilters({ qaBand: e.target.value })} className={selectClass(filters.qaBand !== 'ALL')}>
            <option value="ALL">All QA bands</option>
            <option value="HIGH">QA: High</option>
            <option value="MODERATE">QA: Moderate</option>
            <option value="LOW">QA: Low</option>
          </select>

          <select aria-label="Filter Stage 4 coding status" value={filters.codingStatus} onChange={(e) => onUpdateFilters({ codingStatus: e.target.value })} className={selectClass(filters.codingStatus !== 'ALL')}>
            <option value="ALL">All coding</option>
            <option value="CODED">Coded</option>
            <option value="PENDING">Pending coding</option>
            <option value="WITHHELD_D38">Withheld (D38)</option>
            <option value="COMPANION_D23">Companion (D23)</option>
          </select>

          {filters.bucket !== 'ALL' && (
            <Badge variant="secondary" className="text-xs gap-1 pr-1">
              <span>Bucket: {JOURNEY_BUCKET_LABELS[filters.bucket] ?? filters.bucket}</span>
              <button
                type="button"
                aria-label="Clear bucket filter"
                onClick={() => onUpdateFilters({ bucket: 'ALL' })}
                className="rounded hover:bg-surface p-0.5 cursor-pointer"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </Badge>
          )}

          {hasActiveFilter && (
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onResetFilters}>
              Reset
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {loading && records.length === 0 ? (
          <div className="p-6 text-sm text-muted">Loading journey records...</div>
        ) : records.length === 0 ? (
          <div className="p-6 text-sm text-muted">No records match the current journey filters.</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-subtle border-b border-default text-muted">
              <tr>
                <th className="py-2 px-3 font-medium">Record</th>
                <th className="py-2 px-2 font-medium w-[84px]">Source</th>
                <th className="py-2 px-2 font-medium">Stage 0–4 Journey</th>
                <th className="py-2 px-3 font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-default" onMouseLeave={() => onHoverRecord?.(null)}>
              {records.map((row) => {
                const isSelected = row.recordId === selectedRecordId;
                const terminal = formatTerminalDisplay(row);
                return (
                  <tr
                    key={row.recordId}
                    data-record-id={row.recordId}
                    aria-selected={isSelected}
                    onClick={() => onSelectRecord(row.recordId)}
                    onMouseEnter={() => onHoverRecord?.(row)}
                    onFocus={() => onHoverRecord?.(row)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-subtle shadow-[inset_3px_0_0_var(--accent-primary)]' : 'hover:bg-subtle/60'
                    }`}
                  >
                    <td className="py-2 px-3 min-w-[180px] max-w-0 w-full">
                      <div className="font-medium text-primary truncate" title={row.title}>
                        {row.title}
                      </div>
                      <div className="text-muted flex items-center gap-1.5 mt-0.5 truncate">
                        <span data-identifier="true" className="font-mono text-xs">{row.shortId}</span>
                        <span>·</span>
                        <span className="tabular-nums text-xs">{row.year ?? 'n.d.'}</span>
                        {row.isBenchmark && (
                          <Badge variant="review" className="text-xs px-1 py-0">
                            BM
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap text-secondary">
                      <div className="font-medium">{row.sourceDb}</div>
                      <div className="text-xs text-muted">{row.arm === 'OTHER_METHODS' ? 'Other' : 'DB'}</div>
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap">
                      <div data-identifier="true" className="flex items-center flex-nowrap gap-0.5">
                        {row.steps.map((s) => (
                          <span
                            key={s.stage}
                            title={`${s.stage}: ${formatJourneyDisplayText(s.summary)}`}
                            className={`px-1.5 py-0.5 text-xs leading-tight rounded border font-mono font-medium ${stepStatusClass(s.status)} ${
                              s.status === 'SKIPPED' ? 'opacity-50' : ''
                            }`}
                          >
                            {shortStageLabel(s.stage)}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <Badge variant={terminal.variant} className="text-xs px-1.5 py-0 font-medium">
                          {terminal.label}
                        </Badge>
                        {terminal.reasonChip && (
                          <span data-identifier="true" className="font-mono text-xs text-muted">
                            {terminal.reasonChip}
                          </span>
                        )}
                      </div>
                      {!terminal.reasonChip && row.qaBand && (
                        <div className="text-xs text-muted mt-0.5">
                          QA: {formatJourneyDisplayText(row.qaBand)}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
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
