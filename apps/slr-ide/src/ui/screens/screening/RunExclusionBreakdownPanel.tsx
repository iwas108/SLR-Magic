'use client';

import React from 'react';
import type { RunTelemetrySummary } from '@/domain/screening/run-telemetry';

export function RunExclusionBreakdownPanel({
  telemetry,
}: {
  readonly telemetry: RunTelemetrySummary;
}): React.ReactElement | null {
  if (telemetry.codeBreakdown.length === 0) return null;

  return (
    <div
      className="p-4.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-2.5"
      data-testid="run-exclusion-breakdown-panel"
    >
      <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        Exclusion Criteria (Primary / Any)
      </h3>
      <div className="space-y-1.5 text-xs">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border-default)] text-[11px] text-[var(--text-secondary)]">
              <th className="py-1.5 font-semibold">Code</th>
              <th className="py-1.5 text-right font-semibold">Primary</th>
              <th className="py-1.5 text-right font-semibold">Any</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)] font-mono text-[11px]">
            {telemetry.codeBreakdown.map((item) => (
              <tr key={item.code}>
                <td className="py-2 pr-2 font-semibold text-[var(--text-primary)] align-top whitespace-nowrap">
                  {item.code}
                </td>
                <td className="py-2 px-1.5 text-right text-[var(--text-secondary)] align-top">
                  <div>
                    <span className="text-[var(--text-primary)] font-semibold">
                      {item.primaryCount.toLocaleString('en-US')}
                    </span>{' '}
                    ({item.primaryPercent}%)
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded bg-[var(--bg-elevated)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--status-danger)]"
                      style={{ width: `${Math.min(100, Math.max(0, item.primaryPercent))}%` }}
                    />
                  </div>
                </td>
                <td className="py-2 pl-1.5 text-right text-[var(--text-secondary)] align-top">
                  <div>
                    <span className="text-[var(--text-primary)] font-semibold">
                      {item.anyCount.toLocaleString('en-US')}
                    </span>{' '}
                    ({item.anyPercent}%)
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded bg-[var(--bg-elevated)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent-primary)]"
                      style={{ width: `${Math.min(100, Math.max(0, item.anyPercent))}%` }}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="text-[11px] text-[var(--text-secondary)] pt-1.5 border-t border-[var(--border-default)]">
        {(telemetry.multiCriterionCount ?? 0).toLocaleString('en-US')} excluded records cite more than one criterion
      </div>
    </div>
  );
}
