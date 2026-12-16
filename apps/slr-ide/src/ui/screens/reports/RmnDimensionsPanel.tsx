'use client';

import React from 'react';
import type { Prisma2020FlowMetrics, RmnDimensionKey } from '@/domain/reporting/types';
import { themeTokens } from '@/ui/theme/tokens';

export interface RmnDimensionsPanelProps {
  readonly metrics: Prisma2020FlowMetrics;
}

const DIMENSION_LABELS: ReadonlyArray<{ readonly key: RmnDimensionKey; readonly label: string }> = [
  { key: 'LATENCY', label: 'Latency' },
  { key: 'MEMORY', label: 'Memory' },
  { key: 'ENERGY', label: 'Energy' },
  { key: 'THERMAL', label: 'Thermal' },
  { key: 'NETWORK', label: 'Network' },
  { key: 'COMPUTE_UTIL', label: 'Compute utilisation' },
];

export function RmnDimensionsPanel({ metrics }: RmnDimensionsPanelProps): React.ReactElement {
  const counts = metrics.rmnDimensionCounts ?? {
    LATENCY: metrics.rmnLatencyCounts ?? { R: 0, M: 0, N: 0 },
    MEMORY: { R: 0, M: 0, N: 0 },
    ENERGY: { R: 0, M: 0, N: 0 },
    THERMAL: { R: 0, M: 0, N: 0 },
    NETWORK: { R: 0, M: 0, N: 0 },
    COMPUTE_UTIL: { R: 0, M: 0, N: 0 },
  };

  return (
    <div data-testid="report-rmn-latency-bar" className={themeTokens.classes.surfaceCard}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-3 mb-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Performance Synthesis Status (6 Runtime Dimensions)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Reported (R), Mentioned (M), and Not reported (N) across {metrics.studiesCodedInStage4} coded of {metrics.totalStudiesIncluded} included studies.
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
            <tr>
              <th scope="col" className="py-1.5 px-2.5 font-semibold">Dimension</th>
              <th scope="col" className="py-1.5 px-2.5 font-semibold text-right">Reported (R)</th>
              <th scope="col" className="py-1.5 px-2.5 font-semibold text-right">Mentioned (M)</th>
              <th scope="col" className="py-1.5 px-2.5 font-semibold text-right">Not reported (N)</th>
              <th scope="col" className="py-1.5 px-2.5 font-semibold text-right">Coded (n)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {DIMENSION_LABELS.map((dim) => {
              const row = counts[dim.key];
              const total = row.R + row.M + row.N;
              const isLatency = dim.key === 'LATENCY';
              return (
                <tr key={dim.key} data-testid={`report-rmn-row-${dim.key.toLowerCase()}`}>
                  <td className="py-1.5 px-2.5 font-medium text-[var(--text-primary)]">{dim.label}</td>
                  <td className="py-1.5 px-2.5 text-right">
                    <span
                      data-testid={isLatency ? 'report-rmn-latency-r' : undefined}
                      className="inline-block px-2 py-0.5 rounded bg-[var(--status-success-bg)] text-[var(--status-success-text)] border border-[var(--status-success-border)] font-medium"
                    >
                      {isLatency ? `Reported (R): ${row.R}` : row.R}
                    </span>
                  </td>
                  <td className="py-1.5 px-2.5 text-right">
                    <span
                      data-testid={isLatency ? 'report-rmn-latency-m' : undefined}
                      className="inline-block px-2 py-0.5 rounded bg-[var(--status-warning-bg)] text-[var(--status-warning-text,#f59e0b)] border border-[var(--border-default)] font-medium"
                    >
                      {isLatency ? `Mentioned (M): ${row.M}` : row.M}
                    </span>
                  </td>
                  <td className="py-1.5 px-2.5 text-right">
                    <span
                      data-testid={isLatency ? 'report-rmn-latency-n' : undefined}
                      className="inline-block px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)] font-medium"
                    >
                      {isLatency ? `Not reported (N): ${row.N}` : row.N}
                    </span>
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono text-[var(--text-secondary)]">
                    n = {total}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
