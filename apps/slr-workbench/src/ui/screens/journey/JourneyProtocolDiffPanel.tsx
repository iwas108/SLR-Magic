'use client';

import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { JourneyProtocolDiffResult, JourneyProtocolShiftKind } from '@/domain/journey/protocol-diff';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { formatJourneyDisplayText } from './journey-types';

const SHIFT_LABELS: Record<JourneyProtocolShiftKind, string> = {
  INCLUSION_FLIP: 'Inclusion flip',
  BUCKET_CHANGE: 'Bucket change',
  REASON_CHANGE: 'Reason change',
  ACTOR_CHANGE: 'Actor change',
  QA_CHANGE: 'QA change',
  CODING_CHANGE: 'Coding change',
};

export function JourneyProtocolDiffPanel({
  diff,
  loading,
  error,
  selectedRecordId,
  onSelectRecord,
  onExportCsv,
}: {
  readonly diff: JourneyProtocolDiffResult | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly selectedRecordId: string | null;
  readonly onSelectRecord: (recordId: string) => void;
  readonly onExportCsv?: () => void;
}): React.ReactElement {
  const [shiftFilter, setShiftFilter] = useState<'ALL' | JourneyProtocolShiftKind>('ALL');

  const rows = useMemo(() => {
    if (!diff) return [];
    if (shiftFilter === 'ALL') return diff.changedRows;
    return diff.changedRows.filter((r) => r.shifts.includes(shiftFilter));
  }, [diff, shiftFilter]);

  if (loading) return <div className="p-6 text-sm text-muted">Comparing protocol versions...</div>;
  if (error) {
    return (
      <div className="p-4 text-xs text-[var(--status-exclude-text)] bg-[var(--status-exclude-bg)] m-3 rounded border border-[var(--status-exclude-border)]">
        {error}
      </div>
    );
  }
  if (!diff) return <div className="p-6 text-sm text-muted">Select two protocol versions to inspect record shifts.</div>;

  return (
    <div className="flex flex-col h-full" data-testid="journey-protocol-diff-panel">
      <div className="p-2.5 border-b border-default bg-surface flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-primary">
            {diff.baseProtocolLabel} → {diff.compareProtocolLabel}
          </span>
          <Badge variant="secondary" className="text-xs tabular-nums">Changed: {diff.summary.totalChanged}</Badge>
          <Badge variant="include" className="text-xs tabular-nums">+{diff.summary.newlyIncluded} included</Badge>
          <Badge variant="exclude" className="text-xs tabular-nums">−{diff.summary.newlyExcluded} excluded</Badge>
          <span className="text-muted tabular-nums">Unchanged: {diff.summary.unchangedCount}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {onExportCsv && (
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs gap-1" data-testid="journey-export-diff-csv" onClick={onExportCsv}>
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>Export Diff CSV</span>
            </Button>
          )}
          <select
            aria-label="Filter protocol shift kind"
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value as 'ALL' | JourneyProtocolShiftKind)}
            className="h-7 px-2 rounded border border-default bg-surface text-xs cursor-pointer"
          >
            <option value="ALL">All shifts ({diff.changedRows.length})</option>
            {(Object.keys(SHIFT_LABELS) as JourneyProtocolShiftKind[]).map((k) => (
              <option key={k} value={k}>{SHIFT_LABELS[k]}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="p-6 text-xs text-muted">No records shifted between these protocol versions.</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-subtle border-b border-default text-muted">
              <tr>
                <th className="py-2 px-2.5 font-medium">Record</th>
                <th className="py-2 px-2 font-medium">Shifts</th>
                <th className="py-2 px-2.5 font-medium">Base → Compare</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-default">
              {rows.map((row) => (
                <tr
                  key={row.recordId}
                  onClick={() => onSelectRecord(row.recordId)}
                  className={`cursor-pointer transition-colors ${
                    row.recordId === selectedRecordId ? 'bg-subtle shadow-[inset_3px_0_0_var(--accent-primary)]' : 'hover:bg-subtle/60'
                  }`}
                >
                  <td className="py-2 px-2.5 max-w-[230px]">
                    <div className="font-medium text-primary truncate" title={row.title}>{row.title}</div>
                    <span data-identifier="true" className="font-mono text-muted">{row.shortId}</span>
                  </td>
                  <td className="py-2 px-2">
                    <div className="flex flex-wrap gap-1">
                      {row.shifts.map((s) => (
                        <Badge key={s} variant={s === 'INCLUSION_FLIP' ? 'secondary' : 'outline'} className="text-xs">
                          {SHIFT_LABELS[s]}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-secondary">
                    {formatJourneyDisplayText(row.baseTerminalLabel)} →{' '}
                    <strong className="text-primary">{formatJourneyDisplayText(row.compareTerminalLabel)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
