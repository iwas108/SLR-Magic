'use client';

import React from 'react';
import type { CodebookField, PortablePaperRecordV2 } from '@slr-magic/contracts';
import { extractFieldTokens, type CodebookFieldMetricSummary } from '@slr-magic/visual';
import { Button } from '@/ui/components/Button';
import { WorkbenchLink } from '@/ui/lib/workbench-mode';
import { themeTokens } from '@/ui/theme/tokens';

export async function exportStudioOptionToSvg(
  option: Record<string, unknown>,
  width: number,
  height: number,
  dark: boolean,
  filename: string,
): Promise<void> {
  const echarts = await import('echarts');
  const div = document.createElement('div');
  const inst = echarts.init(div, dark ? 'dark' : undefined, {
    renderer: 'svg',
    width: Math.max(320, Math.round(width)),
    height: Math.max(240, Math.round(height)),
  });
  try {
    inst.setOption({ backgroundColor: dark ? '#1a1d21' : '#ffffff', ...option }, true);
    const svg = inst.renderToSVGString();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.svg') ? filename : `${filename}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  } finally {
    inst.dispose();
  }
}

export function exportCodebookSummaryToCsv(summary: CodebookFieldMetricSummary, filename: string): void {
  const escapeCsv = (val: string | number): string => `"${String(val).replaceAll('"', '""')}"`;
  const lines = [
    ['Tag', 'Unique papers', 'Prevalence %', 'Tag mentions', 'Hare-Hamilton Share %'].map(escapeCsv).join(','),
    ...summary.metrics.map((m) =>
      [m.token, m.uniquePaperCount, m.uniquePaperPrevalencePct.toFixed(1), m.tagShareCount, m.tagSharePct.toFixed(1)]
        .map(escapeCsv)
        .join(','),
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function filterRecordsForChartClick(
  records: readonly PortablePaperRecordV2[],
  fields: readonly CodebookField[],
  primaryKey: string,
  secondaryKey: string,
  clickedLabel: string,
  chartId: string,
): PortablePaperRecordV2[] {
  const target = clickedLabel.trim();
  if (!target) return [];
  const primaryField = fields.find((f) => f.key === primaryKey);
  const secondaryField = fields.find((f) => f.key === secondaryKey);

  return records.filter((r) => {
    if (chartId === 'year_trend' && String(r.year ?? '') === target) return true;
    if (chartId === 'venue_bar' && (r.venue ?? 'Unknown Venue') === target) return true;
    if (chartId === 'provenance_donut' && r.provenanceBadge === target) return true;
    if (chartId === 'author_productivity_bar' && r.authors.some((a) => a.trim() === target)) return true;
    if (primaryField && extractFieldTokens(r, primaryField).includes(target)) return true;
    if (secondaryField && extractFieldTokens(r, secondaryField).includes(target)) return true;
    return false;
  });
}

export function CodebookMetricsTableCard({
  summary,
}: {
  readonly summary: CodebookFieldMetricSummary;
}): React.ReactElement {
  return (
    <div className={`${themeTokens.classes.surfaceCard} space-y-2 text-xs`}>
      <h3 className="text-sm font-semibold text-primary">Codebook Metrics — {summary.fieldLabel}</h3>
      <p className="text-secondary">
        <strong>Unique Paper Prevalence (%)</strong> vs. <strong>Hare-Hamilton Tag Share (%)</strong> (sums to 100.0%). Populated: {summary.populatedRecords}/{summary.totalRecords}.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-default text-secondary">
              <th className="py-1.5 pr-3">Tag</th>
              <th className="py-1.5 pr-3">Unique papers</th>
              <th className="py-1.5 pr-3">Prevalence %</th>
              <th className="py-1.5 pr-3">Tag mentions</th>
              <th className="py-1.5 pr-3">Hare-Hamilton Share %</th>
            </tr>
          </thead>
          <tbody>
            {summary.metrics.map((m) => (
              <tr key={m.token} className="border-b border-default/60">
                <td className="py-1.5 pr-3 font-mono font-medium text-primary">{m.token}</td>
                <td className="py-1.5 pr-3">{m.uniquePaperCount}</td>
                <td className="py-1.5 pr-3">{m.uniquePaperPrevalencePct.toFixed(1)}%</td>
                <td className="py-1.5 pr-3">{m.tagShareCount}</td>
                <td className="py-1.5 pr-3">{m.tagSharePct.toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ChartDrilldownDrawer({
  label,
  records,
  onClear,
}: {
  readonly label: string;
  readonly records: readonly PortablePaperRecordV2[];
  readonly onClear: () => void;
}): React.ReactElement {
  return (
    <div className={`${themeTokens.classes.surfaceCard} space-y-2 text-xs`} data-testid="chart-drilldown-panel">
      <div className="flex items-center justify-between gap-2 border-b border-default pb-2">
        <span className="font-semibold text-primary">
          Drill-down: <span className="font-mono">{label}</span> ({records.length} papers)
        </span>
        <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={onClear}>
          Clear
        </Button>
      </div>
      {records.length === 0 ? (
        <p className="text-secondary">No individual paper records map directly to this aggregate bar/bucket.</p>
      ) : (
        <ul className="space-y-1.5 max-h-52 overflow-y-auto">
          {records.slice(0, 30).map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 border-b border-default/40 pb-1">
              <div className="min-w-0">
                <p className="truncate font-medium text-primary">{r.title}</p>
                <p className="text-secondary truncate">
                  {r.year ?? 'n.d.'} · {r.provenanceBadge}
                </p>
              </div>
              <Button asChild size="sm" variant="outline" className="h-6 px-2 text-xs shrink-0">
                <WorkbenchLink href={`/?screen=journey&bucket=s4_coded&record=${encodeURIComponent(r.id)}`}>
                  Journey
                </WorkbenchLink>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
