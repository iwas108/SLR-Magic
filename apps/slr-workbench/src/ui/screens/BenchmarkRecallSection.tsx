'use client';

import React from 'react';
import type { BenchmarkRecallReport } from '@/domain/validation/types';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { formatEnumLabel } from '@/ui/lib/enum-labels';

function formatPct(val: number): string {
  return `${(val * 100).toFixed(1)}%`;
}

export function BenchmarkRecallSection(props: {
  readonly benchmarkRecall: BenchmarkRecallReport;
}): React.ReactElement {
  const { benchmarkRecall } = props;
  const missedBenchmarks = benchmarkRecall.items.filter((i) => !i.effectiveIncluded);
  const hasUnscreened = benchmarkRecall.items.some(
    (i) => i.stage1Decision === 'UNSCREENED'
  );
  const missedCount =
    benchmarkRecall.totalBenchmarks - benchmarkRecall.stage1Included;

  const targetLabel = hasUnscreened
    ? 'Target 100 %: pending'
    : missedCount > 0
      ? `Target 100 %: not met (${missedCount} missed)`
      : 'Target 100 %: met';

  return (
    <section className="border border-default rounded p-4 bg-surface flex flex-col gap-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-default pb-3">
        <div>
          <h2 className="text-base font-semibold text-primary">
            Benchmark Recall (Known-Included Studies)
          </h2>
          <p className="text-xs text-muted">
            Verification that known benchmark papers are identified and not prematurely excluded.
            {benchmarkRecall.totalBenchmarks > 0 && (
              <>
                {' '}Benchmark recall: databases {benchmarkRecall.databaseBenchmarksCount ?? benchmarkRecall.totalBenchmarks}/{benchmarkRecall.totalBenchmarks}
                {benchmarkRecall.citationChasingRecoveredCount
                  ? `, plus citation chasing (${benchmarkRecall.citationChasingRecoveredCount} recovered)`
                  : ''}.
              </>
            )}
          </p>
        </div>
        <div className="text-xs text-secondary font-medium">
          <span>
            Stage 1 Recall:{' '}
            <strong className="text-primary">{formatPct(benchmarkRecall.stage1Recall)}</strong>{' '}
            ({benchmarkRecall.stage1Included}/{benchmarkRecall.totalBenchmarks} at Stage 1; Wilson 95 % CI [{formatPct(benchmarkRecall.stage1RecallCi95.lower)}, {formatPct(benchmarkRecall.stage1RecallCi95.upper)}])
          </span>
          <span className="mx-2">&middot;</span>
          <span
            className={
              benchmarkRecall.stage1PassTarget
                ? 'text-status-include-fg font-semibold'
                : hasUnscreened
                  ? 'text-secondary font-medium'
                  : 'text-status-exclude-fg font-semibold'
            }
          >
            {targetLabel}
          </span>
        </div>
      </div>

      {missedBenchmarks.length > 0 && (
        <div className="p-3 rounded border border-status-exclude-border bg-status-exclude-bg/30 text-xs space-y-1">
          <span className="font-semibold text-status-exclude-fg">
            Missed Benchmark Studies ({missedBenchmarks.length}):
          </span>
          <ul className="list-disc list-inside space-y-0.5 text-primary">
            {missedBenchmarks.map((m) => (
              <li key={m.recordId}>
                <strong data-identifier="record-id" className="font-mono">{m.recordId.slice(-8)}</strong>: <span data-identifier="paper-title">{m.title}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="border-b border-default text-muted select-none">
              <th className="py-2 px-2.5 font-semibold">Record ID</th>
              <th className="py-2 px-2.5 font-semibold">Benchmark Title</th>
              <th className="py-2 px-2.5 font-semibold">Stage 1 Decision</th>
              <th className="py-2 px-2.5 font-semibold">Stage 2 Decision</th>
              <th className="py-2 px-2.5 font-semibold text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-default">
            {benchmarkRecall.items.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="py-4 px-2.5 text-center text-muted"
                >
                  No records tagged with benchmark yet. Tag known-included
                  studies on the Records screen.
                </td>
              </tr>
            ) : (
              benchmarkRecall.items.map((item) => (
                <tr
                  key={item.recordId}
                  className="hover:bg-subtle/50"
                >
                  <td data-identifier="record-id" className="py-2 px-2.5 font-mono text-muted">
                    {item.recordId.slice(-8)}
                  </td>
                  <td data-identifier="paper-title" className="py-2 px-2.5 text-primary">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{item.title}</span>
                      {item.isCitationChasing && (
                        <StatusBadge
                          status="include"
                          label="Citation Chasing"
                        />
                      )}
                    </div>
                  </td>
                  <td className="py-2 px-2.5">
                    <StatusBadge
                      status={
                        item.stage1Decision === 'INCLUDE'
                          ? 'include'
                          : item.stage1Decision === 'EXCLUDE'
                            ? 'exclude'
                            : 'neutral'
                      }
                      label={formatEnumLabel(item.stage1Decision)}
                    />
                  </td>
                  <td className="py-2 px-2.5">
                    <StatusBadge
                      status={
                        item.stage2Decision === 'INCLUDE'
                          ? 'include'
                          : item.stage2Decision === 'EXCLUDE'
                            ? 'exclude'
                            : 'neutral'
                      }
                      label={formatEnumLabel(item.stage2Decision)}
                    />
                  </td>
                  <td className="py-2 px-2.5 text-right">
                    {(() => {
                      let statusKind: 'include' | 'exclude' | 'neutral' = 'neutral';
                      let label = 'Passed Stage 1';
                      if (item.stage1Decision === 'UNSCREENED') {
                        statusKind = 'neutral';
                        label = 'Unscreened';
                      } else if (item.stage1Decision === 'EXCLUDE') {
                        statusKind = 'exclude';
                        label = 'Missed at Stage 1';
                      } else if (item.stage2Decision === 'EXCLUDE') {
                        statusKind = 'exclude';
                        label = 'Missed at Stage 2';
                      } else if (item.stage2Decision === 'INCLUDE') {
                        statusKind = 'include';
                        label = 'Included';
                      } else {
                        statusKind = 'include';
                        label = 'Passed Stage 1';
                      }
                      return <StatusBadge status={statusKind} label={label} />;
                    })()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
