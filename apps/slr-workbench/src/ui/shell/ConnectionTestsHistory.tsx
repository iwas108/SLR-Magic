'use client';

import React from 'react';
import type { ConnectionTestRecord } from '@/domain/screening/types';

export function ConnectionTestsHistory({
  tests,
}: {
  readonly tests: readonly ConnectionTestRecord[];
}): React.ReactElement {
  if (tests.length === 0) {
    return (
      <div className="text-[var(--text-secondary)] italic text-xs">
        No connection tests recorded yet.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-xs font-semibold text-[var(--text-primary)]">
        Recent Connection Tests (Last {tests.length})
      </h4>
      <div className="overflow-x-auto rounded border border-[var(--border-default)]">
        <table className="w-full text-left text-xs border-collapse font-mono">
          <thead>
            <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <th className="p-2">Time</th>
              <th className="p-2">Model</th>
              <th className="p-2">Status</th>
              <th className="p-2">Tokens (In / Out / Think)</th>
              <th className="p-2">Cost</th>
              <th className="p-2">Duration</th>
              <th className="p-2">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)] text-xs">
            {tests.map((t) => {
              const isOk = t.status === 'completed';
              const timeStr = t.createdAt.slice(11, 19);
              return (
                <tr key={t.id} className="hover:bg-[var(--bg-subtle)]">
                  <td className="p-2 text-[var(--text-secondary)]">{timeStr}</td>
                  <td className="p-2 font-medium">{t.model}</td>
                  <td className="p-2">
                    <span
                      className={`px-1.5 py-0.5 rounded text-xs uppercase font-sans ${
                        isOk
                          ? 'bg-[var(--status-include-bg)]/20 text-[var(--status-include-fg)] border border-[var(--status-include-border)]'
                          : t.status === 'incomplete'
                            ? 'bg-amber-500/20 text-amber-600 border border-amber-500/30'
                            : 'bg-[var(--status-exclude-bg)]/20 text-[var(--status-exclude-fg)] border border-[var(--status-exclude-border)]'
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="p-2">
                    {t.countedInputTokens !== null ? `${t.inputTokens ?? 0} (counted ${t.countedInputTokens})` : '—'} /{' '}
                    {t.outputTokens ?? '—'} / {t.thinkingTokens ?? 0}
                  </td>
                  <td className="p-2">
                    {t.costUsd !== null ? `$${t.costUsd.toFixed(6)}` : '—'}
                  </td>
                  <td className="p-2">
                    {t.durationMs !== null ? `${t.durationMs} ms` : '—'}
                  </td>
                  <td className="p-2 text-[var(--text-secondary)] truncate max-w-[200px]" title={t.errorMessage ?? t.interactionId ?? ''}>
                    {t.errorStage ? `[Stage: ${t.errorStage}] ${t.errorMessage}` : t.interactionId ?? '—'}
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
