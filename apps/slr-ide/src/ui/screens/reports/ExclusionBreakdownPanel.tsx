'use client';

import React from 'react';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import { themeTokens } from '@/ui/theme/tokens';
import { Stage1BreakdownCard } from './Stage1BreakdownCard';
import { Stage2InclusionCard } from './Stage2InclusionCard';

export interface ExclusionBreakdownPanelProps {
  readonly metrics: Prisma2020FlowMetrics;
}

export function ExclusionBreakdownPanel({
  metrics,
}: ExclusionBreakdownPanelProps): React.ReactElement {
  const dbTotalIdentified =
    metrics.databaseTotalIdentified ??
    (metrics.databaseHitsReported > 0 ? metrics.databaseHitsReported : metrics.databaseRecordsIdentified);
  const dbAfterPreRemoval =
    metrics.databaseRecordsAfterPreRemoval ?? metrics.databaseRecordsIdentified;
  const dbPreRemoved =
    (metrics.databaseAutomationRemoved ?? 0) + (metrics.databaseOtherRemoved ?? 0);

  return (
    <div className={themeTokens.classes.surfaceCard}>
      <h2 className="text-base font-semibold text-[var(--text-primary)] border-b border-[var(--border-default)] pb-3 mb-4">
        Stage Counts &amp; Exclusion Reasons Breakdown
      </h2>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Card 1: Identification */}
        <div className="p-3.5 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            1. Identification
          </h3>
          <div className="text-xs space-y-1.5 text-[var(--text-primary)]">
            <div className="font-semibold text-[var(--text-secondary)]">Databases</div>
            <div className="flex justify-between">
              <span>Databases searched:</span>
              <span className="font-semibold">{metrics.databasesSearchedCount}</span>
            </div>
            <div className="flex justify-between">
              <span>Records identified:</span>
              <span className="font-semibold">n = {dbTotalIdentified}</span>
            </div>
            {Boolean(metrics.databaseAutomationRemoved) && (
              <div className="flex justify-between text-[var(--status-warning-text,#f59e0b)]">
                <span>Automation removed:</span>
                <span className="font-semibold">n = {metrics.databaseAutomationRemoved}</span>
              </div>
            )}
            {Boolean(metrics.databaseAutomationBreakdown?.length) && (
              <div className="text-[11px] text-[var(--text-secondary)] pl-2 space-y-0.5 border-l-2 border-[var(--border-default)]">
                {metrics.databaseAutomationBreakdown?.map((b) => (
                  <div key={b.name} className="flex justify-between">
                    <span className="truncate pr-1">{b.name}:</span>
                    <span className="font-medium whitespace-nowrap">
                      n = {b.count}{b.armBreakdown ? ` (${b.armBreakdown})` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {Boolean(metrics.databaseOtherRemoved) && (
              <div className="flex justify-between text-[var(--status-warning-text,#f59e0b)]">
                <span>Removed for other reasons:</span>
                <span className="font-semibold">n = {metrics.databaseOtherRemoved}</span>
              </div>
            )}
            {dbPreRemoved > 0 && (
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Records after automation and document-type removal:</span>
                <span className="font-semibold">n = {dbAfterPreRemoval}</span>
              </div>
            )}
            <div className="flex justify-between text-[var(--status-error-text)]">
              <span>Duplicates removed:</span>
              <span className="font-semibold">n = {metrics.databaseDuplicatesRemoved}</span>
            </div>
            <div className="flex justify-between font-medium pt-1 border-t border-[var(--border-default)]">
              <span>Records screened (database arm):</span>
              <span className="text-[var(--status-success-text)] font-bold">n = {metrics.databaseRecordsScreened}</span>
            </div>

            <div className="pt-2 border-t border-[var(--border-default)] space-y-1">
              <div className="font-semibold text-[var(--text-secondary)]">Other methods</div>
              <div className="flex justify-between">
                <span>Records identified:</span>
                <span className="font-semibold">n = {metrics.otherMethodsRecordsIdentified}</span>
              </div>
              {Boolean(metrics.otherMethodsAutomationRemoved) && (
                <div className="flex justify-between text-[var(--status-warning-text,#f59e0b)]">
                  <span>Removed before screening:</span>
                  <span className="font-semibold">n = {metrics.otherMethodsAutomationRemoved}</span>
                </div>
              )}
              {Boolean(metrics.otherMethodsOtherRemoved) && (
                <div className="flex justify-between text-[var(--status-warning-text,#f59e0b)]">
                  <span>Removed for other reasons:</span>
                  <span className="font-semibold">n = {metrics.otherMethodsOtherRemoved}</span>
                </div>
              )}
              <div className="flex justify-between text-[var(--status-error-text)]">
                <span>Duplicates removed:</span>
                <span className="font-semibold">n = {metrics.otherMethodsDuplicatesRemoved}</span>
              </div>
              <div className="flex justify-between font-medium">
                <span>Unique records screened (other methods):</span>
                <span className="font-semibold">n = {metrics.otherMethodsUniqueRecords ?? 0}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Stage 1 Screening (both arms side by side) */}
        <Stage1BreakdownCard metrics={metrics} />

        {/* Card 3: Full Text & Retrieval (both arms side by side) */}
        <div className="p-3.5 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] flex flex-col gap-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            3. Full Text Retrieval
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-[var(--text-primary)]">
            <div className="space-y-1.5">
              <div className="font-semibold text-[var(--text-secondary)] border-b border-[var(--border-default)] pb-1">
                Databases
              </div>
              <div className="flex justify-between">
                <span>Reports sought:</span>
                <span className="font-semibold">n = {metrics.fulltextReportsSought}</span>
              </div>
              <div className="flex justify-between text-[var(--status-error-text)]">
                <span>Not retrieved:</span>
                <span className="font-semibold">n = {metrics.fulltextReportsNotRetrieved}</span>
              </div>
              <div className="flex justify-between font-medium pt-1 border-t border-[var(--border-default)] text-[var(--status-success-text)]">
                <span>Reports assessed:</span>
                <span className="font-bold">n = {metrics.fulltextReportsAssessed}</span>
              </div>
              <div className="pt-2 border-t border-[var(--border-default)] space-y-1">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Not Retrieved Breakdown:</span>
                {metrics.fulltextNotRetrievedReasons.length === 0 ? (
                  <div className="text-xs text-[var(--text-secondary)] italic">None</div>
                ) : (
                  metrics.fulltextNotRetrievedReasons.map((r) => (
                    <div key={r.reason} className="flex justify-between text-xs">
                      <span className="truncate pr-1" title={r.reason}>{r.reason}:</span>
                      <span className="font-medium">n = {r.count}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-1.5" data-testid="other-methods-not-retrieved-breakdown">
              <div className="font-semibold text-[var(--text-secondary)] border-b border-[var(--border-default)] pb-1">
                Other methods
              </div>
              <div className="flex justify-between">
                <span>Reports sought:</span>
                <span className="font-semibold">n = {metrics.otherMethodsReportsSought}</span>
              </div>
              <div className="flex justify-between text-[var(--status-error-text)]">
                <span>Not retrieved:</span>
                <span className="font-semibold">n = {metrics.otherMethodsReportsNotRetrieved}</span>
              </div>
              <div className="flex justify-between font-medium pt-1 border-t border-[var(--border-default)] text-[var(--status-success-text)]">
                <span>Reports assessed:</span>
                <span className="font-bold">n = {metrics.otherMethodsReportsAssessed}</span>
              </div>
              {(metrics.otherMethodsNotRetrievedReasons ?? []).length > 0 && (
                <div className="pt-2 border-t border-[var(--border-default)] space-y-1">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">Not Retrieved Breakdown:</span>
                  {(metrics.otherMethodsNotRetrievedReasons ?? []).map((r) => (
                    <div key={r.reason} className="flex justify-between text-xs">
                      <span className="truncate pr-1" title={r.reason}>{r.reason}:</span>
                      <span className="font-medium">n = {r.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Card 4: Eligibility & Inclusion (both arms side by side + combined) */}
        <Stage2InclusionCard metrics={metrics} />
      </div>
    </div>
  );
}
