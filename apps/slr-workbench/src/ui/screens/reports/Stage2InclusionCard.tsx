'use client';

import React from 'react';
import type { Prisma2020FlowMetrics, PrismaExclusionReasonCount } from '@/domain/reporting/types';
import { formatEnumLabel } from '@/ui/lib/enum-labels';

interface Stage2ArmColumnProps {
  readonly armLabel: string;
  readonly testId: string;
  readonly assessed: number;
  readonly excluded: number;
  readonly modelOnly: number;
  readonly humanReviewed: number;
  readonly humanOverridden: number;
  readonly studiesIncluded: number;
  readonly reportsIncluded: number;
  readonly additionalReports: number;
  readonly primaryReasons: ReadonlyArray<PrismaExclusionReasonCount>;
  readonly anyCodeReasons: ReadonlyArray<PrismaExclusionReasonCount>;
}

function Stage2ArmColumn({
  armLabel,
  testId,
  assessed,
  excluded,
  modelOnly,
  humanReviewed,
  humanOverridden,
  studiesIncluded,
  reportsIncluded,
  additionalReports,
  primaryReasons,
  anyCodeReasons,
}: Stage2ArmColumnProps): React.ReactElement {
  return (
    <div data-testid={testId} className="text-xs space-y-1.5 text-[var(--text-primary)]">
      <div className="font-semibold text-[var(--text-secondary)] border-b border-[var(--border-default)] pb-1">
        {armLabel}
      </div>
      <div className="flex justify-between">
        <span>Reports assessed:</span>
        <span className="font-semibold">n = {assessed}</span>
      </div>
      <div className="flex justify-between text-[var(--status-error-text)]">
        <span>Stage 2 excluded:</span>
        <span className="font-semibold">n = {excluded}</span>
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
      <div className="flex justify-between font-medium pt-1 border-t border-[var(--border-default)] text-[var(--status-success-text)]">
        <span>Studies included ({armLabel}):</span>
        <span className="font-bold">n = {studiesIncluded}</span>
      </div>
      <div className="flex justify-between text-[var(--status-success-text)]">
        <span>Reports of included studies:</span>
        <span className="font-semibold">n = {reportsIncluded}</span>
      </div>
      {additionalReports > 0 && (
        <div className="flex justify-between text-[var(--text-secondary)] pl-2">
          <span>• Additional report{additionalReports > 1 ? 's' : ''}:</span>
          <span className="font-medium">n = {additionalReports}</span>
        </div>
      )}

      <div className="pt-2 border-t border-[var(--border-default)] space-y-1">
        <span className="text-xs font-semibold text-[var(--text-secondary)] block">
          Primary Reasons — {armLabel} (n = {excluded} excluded reports):
        </span>
        {primaryReasons.length === 0 ? (
          <div className="text-xs text-[var(--text-secondary)] italic">None</div>
        ) : (
          primaryReasons.map((r) => (
            <div key={r.code} className="flex justify-between text-xs gap-2">
              <span className="truncate" title={r.label}>{r.label || formatEnumLabel(r.code)}:</span>
              <span className="font-medium whitespace-nowrap">n = {r.count}</span>
            </div>
          ))
        )}
      </div>

      {anyCodeReasons.length > 0 && (
        <div className="pt-2 border-t border-[var(--border-default)] space-y-1">
          <span className="text-xs font-semibold text-[var(--text-secondary)] block">
            Any-Code Counts — {armLabel} (non-exclusive; denominator n = {excluded}):
          </span>
          {anyCodeReasons.map((r) => (
            <div key={r.code} className="flex justify-between text-xs gap-2">
              <span className="truncate" title={r.label}>{r.label || formatEnumLabel(r.code)}:</span>
              <span className="font-medium whitespace-nowrap">n = {r.count}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Stage2InclusionCard({ metrics }: { readonly metrics: Prisma2020FlowMetrics }): React.ReactElement {
  const dbStudiesIncluded =
    metrics.databaseStudiesIncluded ??
    Math.max(0, metrics.totalStudiesIncluded - metrics.otherMethodsStudiesIncluded);
  const dbReportsIncluded =
    metrics.databaseReportsOfIncludedStudies ??
    Math.max(
      0,
      metrics.totalReportsOfIncludedStudies -
        (metrics.otherMethodsReportsOfIncludedStudies ?? metrics.otherMethodsStudiesIncluded)
    );
  const omReportsIncluded =
    metrics.otherMethodsReportsOfIncludedStudies ?? metrics.otherMethodsStudiesIncluded;

  return (
    <div className="p-3.5 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] flex flex-col gap-3">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        4. Eligibility &amp; Inclusion (Stage 2 &amp; Synthesis)
      </h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Stage2ArmColumn
          armLabel="Databases"
          testId="stage2-arm-databases"
          assessed={metrics.fulltextReportsAssessed}
          excluded={metrics.fulltextReportsExcluded}
          modelOnly={metrics.stage2ModelOnly ?? 0}
          humanReviewed={metrics.stage2HumanReviewed ?? 0}
          humanOverridden={metrics.stage2HumanOverridden ?? 0}
          studiesIncluded={dbStudiesIncluded}
          reportsIncluded={dbReportsIncluded}
          additionalReports={metrics.databaseAdditionalReports ?? 0}
          primaryReasons={metrics.stage2ExclusionReasons}
          anyCodeReasons={metrics.stage2AnyCodeExclusionReasons ?? []}
        />
        <Stage2ArmColumn
          armLabel="Other methods"
          testId="stage2-arm-other-methods"
          assessed={metrics.otherMethodsReportsAssessed}
          excluded={metrics.otherMethodsReportsExcluded}
          modelOnly={metrics.otherStage2ModelOnly ?? 0}
          humanReviewed={metrics.otherStage2HumanReviewed ?? 0}
          humanOverridden={metrics.otherStage2HumanOverridden ?? 0}
          studiesIncluded={metrics.otherMethodsStudiesIncluded}
          reportsIncluded={omReportsIncluded}
          additionalReports={metrics.otherMethodsAdditionalReports ?? 0}
          primaryReasons={metrics.otherMethodsExclusionReasons ?? []}
          anyCodeReasons={metrics.otherMethodsStage2AnyCodeExclusionReasons ?? []}
        />
      </div>

      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed border-t border-[var(--border-default)] pt-2">
        Primary reason assigns one code per excluded report in fixed priority order (EC-1, EC-4–EC-9) and sums to the excluded total. Any-code counts every violated criterion per excluded report, so a single report can appear under multiple codes.
      </p>

      <div
        data-testid="combined-inclusion-summary"
        className="pt-2 border-t border-[var(--border-default)] text-xs space-y-1.5 text-[var(--text-primary)]"
      >
        <div className="font-semibold text-[var(--text-secondary)]">
          Combined Included (Databases + Other methods)
        </div>
        <div className="flex justify-between font-medium text-[var(--status-success-text)]">
          <span>Studies included in review:</span>
          <span className="font-bold">n = {metrics.totalStudiesIncluded} ({dbStudiesIncluded} + {metrics.otherMethodsStudiesIncluded})</span>
        </div>
        <div className="flex justify-between font-medium text-[var(--status-success-text)]">
          <span>Reports of included studies:</span>
          <span className="font-bold">n = {metrics.totalReportsOfIncludedStudies} ({dbReportsIncluded} + {omReportsIncluded})</span>
        </div>
        {Boolean(metrics.additionalReportsOfIncludedStudies) && (
          <div className="flex justify-between text-xs text-[var(--text-secondary)] pl-2">
            <span>• Additional report{(metrics.additionalReportsOfIncludedStudies ?? 0) > 1 ? 's' : ''} of included studies:</span>
            <span className="font-medium">n = {metrics.additionalReportsOfIncludedStudies}</span>
          </div>
        )}
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>QA Bands (H/M/L):</span>
          <span className="font-semibold">
            {metrics.qaBandCounts.high} / {metrics.qaBandCounts.moderate} / {metrics.qaBandCounts.low}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Coded in Stage 4:</span>
          <span className="font-bold text-[var(--accent-primary)]">n = {metrics.studiesCodedInStage4}</span>
        </div>
      </div>
    </div>
  );
}
