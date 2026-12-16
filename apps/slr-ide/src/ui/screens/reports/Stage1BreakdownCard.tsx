'use client';

import React from 'react';
import type { Prisma2020FlowMetrics, PrismaExclusionReasonCount } from '@/domain/reporting/types';
import { formatEnumLabel } from '@/ui/lib/enum-labels';

interface Stage1ArmColumnProps {
  readonly armLabel: string;
  readonly testId: string;
  readonly screened: number;
  readonly included: number;
  readonly excluded: number;
  readonly awaitingHuman: number;
  readonly notYetScreened: number;
  readonly modelOnly: number;
  readonly humanReviewed: number;
  readonly humanOverridden: number;
  readonly reasons: ReadonlyArray<PrismaExclusionReasonCount>;
}

function Stage1ArmColumn({
  armLabel,
  testId,
  screened,
  included,
  excluded,
  awaitingHuman,
  notYetScreened,
  modelOnly,
  humanReviewed,
  humanOverridden,
  reasons,
}: Stage1ArmColumnProps): React.ReactElement {
  return (
    <div data-testid={testId} className="text-xs space-y-1.5 text-[var(--text-primary)]">
      <div className="font-semibold text-[var(--text-secondary)] border-b border-[var(--border-default)] pb-1">
        {armLabel}
      </div>
      <div className="flex justify-between font-medium">
        <span>Total screened:</span>
        <span className="font-semibold">n = {screened}</span>
      </div>
      <div className="flex justify-between text-[var(--status-success-text)] font-medium">
        <span>Included (final):</span>
        <span className="font-bold">n = {included}</span>
      </div>
      <div className="flex justify-between text-[var(--status-error-text)]">
        <span>Excluded (final):</span>
        <span className="font-semibold">n = {excluded}</span>
      </div>
      <div className="flex justify-between text-[var(--status-warning-text,#f59e0b)]">
        <span>Awaiting human:</span>
        <span className="font-semibold">n = {awaitingHuman}</span>
      </div>
      <div className="flex justify-between text-[var(--text-secondary)]">
        <span>Not yet screened:</span>
        <span>n = {notYetScreened}</span>
      </div>
      <div className="flex justify-between text-[var(--text-secondary)] pt-1 border-t border-[var(--border-default)]">
        <span>Model only:</span>
        <span>n = {modelOnly}</span>
      </div>
      <div className="flex justify-between text-[var(--text-secondary)]">
        <span>Human reviewed:</span>
        <span>
          n = {humanReviewed}
          {Boolean(humanOverridden) && (
            <span className="ml-1 text-[var(--status-info-text)]">({humanOverridden} overridden)</span>
          )}
        </span>
      </div>

      <div className="pt-2 border-t border-[var(--border-default)] space-y-1">
        <span className="text-xs font-semibold text-[var(--text-secondary)]">
          Exclusion Breakdown (n = {excluded}):
        </span>
        {reasons.length === 0 ? (
          <div className="text-xs text-[var(--text-secondary)] italic">None</div>
        ) : (
          reasons.map((r) => (
            <div key={r.code} className="flex justify-between text-xs gap-2">
              <span className="truncate" title={r.label}>{r.label || formatEnumLabel(r.code)}:</span>
              <span className="font-medium whitespace-nowrap">n = {r.count}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function Stage1BreakdownCard({ metrics }: { readonly metrics: Prisma2020FlowMetrics }): React.ReactElement {
  return (
    <div className="p-3.5 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] flex flex-col gap-3">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        2. Title &amp; Abstract Screening (Stage 1)
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Stage1ArmColumn
          armLabel="Databases"
          testId="stage1-arm-databases"
          screened={metrics.stage1Screened}
          included={metrics.stage1Included ?? metrics.fulltextReportsSought}
          excluded={metrics.stage1Excluded}
          awaitingHuman={metrics.stage1AwaitingHumanDecision ?? 0}
          notYetScreened={metrics.stage1NotYetScreened ?? 0}
          modelOnly={metrics.stage1ModelOnly ?? 0}
          humanReviewed={metrics.stage1HumanReviewed ?? 0}
          humanOverridden={metrics.stage1HumanOverridden ?? 0}
          reasons={metrics.stage1ExclusionReasons}
        />
        <Stage1ArmColumn
          armLabel="Other methods"
          testId="stage1-arm-other-methods"
          screened={metrics.otherStage1Screened ?? (metrics.otherMethodsReportsSought + metrics.otherStage1Excluded)}
          included={metrics.otherStage1Included ?? metrics.otherMethodsReportsSought}
          excluded={metrics.otherStage1Excluded}
          awaitingHuman={metrics.otherStage1AwaitingHumanDecision ?? 0}
          notYetScreened={metrics.otherStage1NotYetScreened ?? 0}
          modelOnly={metrics.otherStage1ModelOnly ?? 0}
          humanReviewed={metrics.otherStage1HumanReviewed ?? 0}
          humanOverridden={metrics.otherStage1HumanOverridden ?? 0}
          reasons={metrics.otherStage1ExclusionReasons}
        />
      </div>
    </div>
  );
}
