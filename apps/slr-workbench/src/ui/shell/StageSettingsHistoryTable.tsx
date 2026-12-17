'use client';

import React from 'react';
import type { ProjectStageSettings } from '@/domain/screening/types';

export function StageSettingsHistoryTable({
  heading,
  history,
}: {
  readonly heading: string;
  readonly history: ReadonlyArray<ProjectStageSettings>;
}): React.ReactElement | null {
  if (history.length === 0) return null;
  return (
    <div className="space-y-2">
      <h4 className="font-semibold text-xs text-[var(--text-secondary)]">
        Version History ({heading})
      </h4>
      <div className="overflow-x-auto rounded border border-[var(--border-default)]">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              {['Ver', 'Model', 'Tier', 'Thinking', 'Limit', 'Stream', 'Reason', 'Date'].map((h) => (
                <th key={h} className="p-2">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {history.map((h) => (
              <tr key={h.id} className="hover:bg-[var(--bg-subtle)]">
                <td className="p-2 font-mono">v{h.version}</td>
                <td className="p-2 font-mono">{h.modelId}</td>
                <td className="p-2 uppercase">{h.serviceTier}</td>
                <td className="p-2">{h.thinkingLevel}</td>
                <td className="p-2">{h.maxOutputTokens}</td>
                <td className="p-2">{h.stream ? 'ON' : 'OFF'}</td>
                <td className="p-2 text-[var(--text-secondary)]">{h.changeReason || '-'}</td>
                <td className="p-2 text-[var(--text-secondary)]">{h.createdAt.slice(0, 10)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
