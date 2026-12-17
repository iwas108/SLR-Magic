'use client';

import React from 'react';
import type { ProtocolStageGroupSnapshot, ProtocolStageSettingsSnapshot } from '@/domain/protocol/protocol-version';

export interface ProtocolStageSettingsCardProps {
  readonly stageSettingsSnapshot?: ProtocolStageSettingsSnapshot | null;
}

function StageRow({
  label,
  group,
  testId,
}: {
  readonly label: string;
  readonly group: ProtocolStageGroupSnapshot;
  readonly testId?: string;
}): React.ReactElement {
  return (
    <tr data-testid={testId}>
      <td className="py-2 px-4 font-medium">{label}</td>
      <td className="py-2 px-4 font-mono text-xs" data-identifier="true">{group.modelId}</td>
      <td className="py-2 px-4 text-xs capitalize">{group.serviceTier}</td>
      <td className="py-2 px-4 text-xs" data-identifier="true">{group.thinkingLevel}</td>
      <td className="py-2 px-4 font-mono text-xs tabular-nums">
        {group.maxOutputTokens.toLocaleString()}
      </td>
      <td className="py-2 px-4 text-xs">
        {group.stream ? 'Streaming' : 'Non-streaming'}
      </td>
    </tr>
  );
}

export function ProtocolStageSettingsCard({
  stageSettingsSnapshot,
}: ProtocolStageSettingsCardProps): React.ReactElement | null {
  if (!stageSettingsSnapshot) {
    return null;
  }

  return (
    <section
      aria-labelledby="stage-settings-snapshot-heading"
      data-testid="protocol-stage-settings-snapshot"
      className="flex flex-col gap-3"
    >
      <h2 id="stage-settings-snapshot-heading" className="text-base font-semibold">
        Stage Settings Snapshot
      </h2>
      <div className="overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              <th className="py-2 px-4">Stage group</th>
              <th className="py-2 px-4">Model</th>
              <th className="py-2 px-4">Service tier</th>
              <th className="py-2 px-4">Thinking</th>
              <th className="py-2 px-4">Max output tokens</th>
              <th className="py-2 px-4">Delivery</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            <StageRow label="Stage 1 (T/A)" group={stageSettingsSnapshot.stage1} />
            <StageRow label="Stages 2–3 (FT & QA)" group={stageSettingsSnapshot.stages24} />
            {stageSettingsSnapshot.stage4 && (
              <StageRow
                label="Stage 4 (Coding)"
                group={stageSettingsSnapshot.stage4}
                testId="protocol-stage4-settings"
              />
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
