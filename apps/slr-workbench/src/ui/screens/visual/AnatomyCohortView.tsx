'use client';

import React from 'react';
import type { CohortSummary } from '@/domain/visual/cohort';
import { Button } from '@/ui/components/Button';
import { WorkbenchLink } from '@/ui/lib/workbench-mode';
import { formatDimensionLabel, formatPartLabel, formatVisualLabel } from './visual-labels';

export interface AnatomyCohortViewProps {
  readonly cohort: CohortSummary;
  readonly onFilterByPart?: (part: string, status: 'R' | 'M' | 'N') => void;
  readonly onFilterByDimension?: (dimension: string, status: 'R' | 'M' | 'N') => void;
  readonly onFilterByTierFunction?: (tier: string, func: string) => void;
}

function prevalenceBandClass(reported: number, total: number): string {
  if (total <= 0 || reported === 0) return 'bg-canvas border-dashed border-default text-secondary';
  const ratio = reported / total;
  if (ratio < 0.34) return 'bg-[var(--status-review-bg)] border-[var(--status-review-border)] text-[var(--status-review-text)]';
  if (ratio < 0.67) return 'bg-subtle border-[var(--border-strong)] text-primary';
  return 'bg-[var(--status-include-bg)] border-[var(--status-include-border)] text-[var(--status-include-text)]';
}

export function AnatomyCohortView({
  cohort,
  onFilterByPart,
  onFilterByDimension,
  onFilterByTierFunction,
}: AnatomyCohortViewProps): React.ReactElement {
  return (
    <div className="space-y-6" data-testid="anatomy-cohort-view">
      <div className="rounded border border-default bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-primary">
              Cohort average body ({cohort.totalStudies} coded studies)
            </h2>
            <p className="text-xs text-secondary">
              Discrete prevalence bands across ideal-body parts (click any part or count below to filter the gallery).
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs">
            <WorkbenchLink href="/?screen=journey&bucket=s4_coded">
              Trace coded cohort in Record Journey
            </WorkbenchLink>
          </Button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {cohort.parts.map((part) => (
            <div
              key={part.part}
              className={`rounded border px-3 py-2 text-xs space-y-1 ${prevalenceBandClass(part.reportedCount, part.totalStudies)}`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid={`cohort-part-${part.part}`}
                  onClick={() => onFilterByPart?.(part.part, 'R')}
                  className="font-semibold text-left hover:underline cursor-pointer"
                >
                  {formatPartLabel(part.part)}
                </button>
                {part.notReportedCount > 0 && onFilterByPart && (
                  <button
                    type="button"
                    data-testid={`cohort-part-gap-${part.part}`}
                    onClick={() => onFilterByPart(part.part, 'N')}
                    className="px-1.5 py-0.5 rounded border border-default bg-surface text-secondary hover:text-primary cursor-pointer"
                    title="Filter gallery to studies not reporting this part"
                  >
                    Inspect N ({part.notReportedCount})
                  </button>
                )}
              </div>
              <div>{part.prevalenceLabel}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded border border-default bg-surface overflow-hidden">
        <div className="px-4 py-2.5 border-b border-default text-sm font-semibold text-primary">
          Runtime dimension reporting across cohort
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-subtle text-secondary border-b border-default">
            <tr>
              <th className="px-4 py-2 font-medium">Dimension</th>
              <th className="px-4 py-2 font-medium">Reported (R)</th>
              <th className="px-4 py-2 font-medium">Mentioned (M)</th>
              <th className="px-4 py-2 font-medium">Not reported (N)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {cohort.rmnCounts.map((row) => (
              <tr key={row.dimension}>
                <td className="px-4 py-2 font-medium text-primary">{formatDimensionLabel(row.dimension)}</td>
                <td className="px-4 py-2">
                  <button
                    type="button"
                    disabled={row.R === 0 || !onFilterByDimension}
                    data-testid={`cohort-rmn-${row.dimension}-R`}
                    onClick={() => onFilterByDimension?.(row.dimension, 'R')}
                    className="text-[var(--status-include-text)] font-medium hover:underline cursor-pointer disabled:no-underline disabled:cursor-default"
                  >
                    {row.R}
                  </button>
                </td>
                <td className="px-4 py-2">
                  <button
                    type="button"
                    disabled={row.M === 0 || !onFilterByDimension}
                    data-testid={`cohort-rmn-${row.dimension}-M`}
                    onClick={() => onFilterByDimension?.(row.dimension, 'M')}
                    className="text-[var(--status-review-text)] hover:underline cursor-pointer disabled:no-underline disabled:cursor-default"
                  >
                    {row.M}
                  </button>
                </td>
                <td className="px-4 py-2">
                  <button
                    type="button"
                    disabled={row.N === 0 || !onFilterByDimension}
                    data-testid={`cohort-rmn-${row.dimension}-N`}
                    onClick={() => onFilterByDimension?.(row.dimension, 'N')}
                    className="text-secondary hover:underline cursor-pointer disabled:no-underline disabled:cursor-default"
                  >
                    {row.N}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {cohort.tierByFunction.length > 0 && (
        <div className="rounded border border-default bg-surface overflow-hidden">
          <div className="px-4 py-2.5 border-b border-default text-sm font-semibold text-primary">
            Hardware tier by model function
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-subtle text-secondary border-b border-default">
              <tr>
                <th className="px-4 py-2 font-medium">Hardware tier</th>
                <th className="px-4 py-2 font-medium">Model function</th>
                <th className="px-4 py-2 font-medium">Models</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {cohort.tierByFunction.map((entry) => (
                <tr
                  key={`${entry.rowKey}-${entry.colKey}`}
                  data-testid={`cohort-tier-fn-${entry.rowKey}-${entry.colKey}`}
                  onClick={() => onFilterByTierFunction?.(entry.rowKey, entry.colKey)}
                  className={onFilterByTierFunction ? 'hover:bg-subtle cursor-pointer' : ''}
                >
                  <td className="px-4 py-1.5 text-primary">{formatVisualLabel(entry.rowKey)}</td>
                  <td className="px-4 py-1.5 text-secondary">{formatVisualLabel(entry.colKey)}</td>
                  <td className="px-4 py-1.5 font-medium text-primary">{entry.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
