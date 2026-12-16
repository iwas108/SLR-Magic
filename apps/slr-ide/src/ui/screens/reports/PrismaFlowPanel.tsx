'use client';

import React from 'react';
import { derivePrismaSubtitle } from '@/domain/reporting/prisma-svg';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import { isReadOnlyEnvironment, workbenchNavigate } from '@/ui/lib/workbench-mode';
import { themeTokens } from '@/ui/theme/tokens';

export interface PrismaFlowPanelProps {
  readonly metrics: Prisma2020FlowMetrics;
  readonly svg: string;
  readonly onDownloadSvg?: () => void;
  readonly onDownloadPdf?: () => void;
}

function formatReconciliationDiffs(r: Prisma2020FlowMetrics['reconciliation']): string {
  return [
    `Screening diff: ${r.databaseScreeningDiff}`,
    `Retrieval diff: ${r.retrievalDiff}`,
    `Eligibility diff: ${r.eligibilityDiff}`,
    `Not-retrieved reasons diff: ${r.notRetrievedReasonsDiff ?? 0}`,
    `Other ident diff: ${r.otherIdentificationDiff ?? 0}`,
    `Other screening diff: ${r.otherScreeningDiff ?? 0}`,
    `Other not-retrieved reasons diff: ${r.otherNotRetrievedReasonsDiff ?? 0}`,
    `Included studies sum diff: ${r.includedStudiesSumDiff ?? 0}`,
    `DB included reports diff: ${r.databaseIncludedReportsDiff ?? 0}`,
    `Other included reports diff: ${r.otherIncludedReportsDiff ?? 0}`,
  ].join(' | ');
}

export function PrismaFlowPanel({
  metrics,
  svg,
  onDownloadSvg,
  onDownloadPdf,
}: PrismaFlowPanelProps): React.ReactElement {
  return (
    <div className={themeTokens.classes.surfaceCard}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] pb-3 mb-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            PRISMA 2020 Flow Diagram
          </h2>
          <p data-testid="prisma-panel-subtitle" className="text-xs font-medium text-[var(--text-secondary)] mt-0.5">
            {derivePrismaSubtitle(metrics.projectName, metrics.searchDateSummary)}
          </p>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Flow diagram reconciling database searches, other identification methods, screening, retrieval, eligibility, and inclusion.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onDownloadSvg && (
            <button
              type="button"
              onClick={onDownloadSvg}
              className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2.5`}
            >
              Download SVG
            </button>
          )}
          {onDownloadPdf && (
            <button
              type="button"
              onClick={onDownloadPdf}
              className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2.5`}
            >
              Download PDF
            </button>
          )}
        </div>
      </div>

      {/* Reconciliation Invariant Badge */}
      <div className="mb-4">
        {metrics.reconciliation.status === 'Consistent' ? (
          <div
            className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs flex items-center justify-between"
          >
            <span className="font-medium text-[var(--status-success-text)]">
              PRISMA 2020 Reconciliation: Consistent
            </span>
            <span className="text-xs text-[var(--text-secondary)]">
              Database screening, full-text retrieval, eligibility, and per-arm included studies/reports add up exactly (diff = 0).
            </span>
          </div>
        ) : metrics.reconciliation.status.startsWith('Discrepancy') ? (
          <div
            role="alert"
            className="p-2.5 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs flex flex-col gap-1"
          >
            <span className="font-medium">
              {metrics.reconciliation.status}
            </span>
            <span className="text-xs">
              {formatReconciliationDiffs(metrics.reconciliation)}
            </span>
          </div>
        ) : (metrics.totalAwaiting ?? 0) > 0 ? (
          <div
            className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs flex items-center justify-between"
          >
            <span className="font-medium text-[var(--accent-primary)]">
              PRISMA 2020 Reconciliation: {metrics.reconciliation.status}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">
              {metrics.awaitingStage1Screening} awaiting screening · {metrics.awaitingRetrieval} awaiting retrieval · {metrics.awaitingStage2Assessment} awaiting assessment
            </span>
          </div>
        ) : (
          <div
            role="alert"
            className="p-2.5 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs flex flex-col gap-1"
          >
            <span className="font-medium">
              {metrics.reconciliation.status}
            </span>
            <span className="text-xs">
              {formatReconciliationDiffs(metrics.reconciliation)}
            </span>
          </div>
        )}
        {metrics.uncountedProtocolRuns && metrics.uncountedProtocolRuns.length > 0 && (
          <div
            data-testid="prisma-uncounted-protocol-runs"
            className="mt-2 text-xs text-[var(--text-secondary)]"
          >
            {metrics.uncountedProtocolRuns
              .map((r) => `${r.runCount} run${r.runCount === 1 ? '' : 's'} not counted (protocol v${r.semver})`)
              .join(' · ')}
          </div>
        )}
        {metrics.stageSources && (
          <div
            data-testid="prisma-stage-sources"
            className="mt-1 text-xs text-[var(--text-secondary)]"
          >
            Stage counts source: Stage 1 (v{metrics.stageSources.stage1 ?? 'active'}) · Stage 2 (v{metrics.stageSources.stage2 ?? 'active'}) · Stage 3 (v{metrics.stageSources.stage3 ?? 'active'}) · Stage 4 (v{metrics.stageSources.stage4 ?? 'active'})
          </div>
        )}
      </div>

      {/* Interactive SVG Diagram Box */}
      <div
        data-identifier="true"
        tabIndex={0}
        role="region"
        aria-label="PRISMA 2020 Flow Diagram"
        className="w-full overflow-x-auto p-4 bg-white rounded border border-[var(--border-default)] focus:outline focus:outline-2 focus:outline-[var(--focus-ring)]"
      >
        <div
          className="w-full max-w-[1060px] mx-auto flex justify-center [&_svg]:w-full [&_svg]:h-auto"
          onClick={(e) => {
            if (!isReadOnlyEnvironment()) return;
            const anchor = (e.target as HTMLElement | null)?.closest('a');
            const href = anchor?.getAttribute('href');
            if (href && href.startsWith('/?screen=')) {
              e.preventDefault();
              workbenchNavigate(href);
            }
          }}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>

      {/* Post-inclusion appraisal & coding note (kept outside PRISMA 2020 SVG) */}
      <div
        data-testid="prisma-post-inclusion-note"
        className="mt-3 p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)] flex flex-wrap items-center justify-between gap-2"
      >
        <span className="font-medium text-[var(--text-primary)]">
          Post-inclusion appraisal &amp; coding (outside PRISMA 2020 flow):
        </span>
        <span>
          Stage 3 QA (D3 — does not exclude): {metrics.qaBandCounts.high} High, {metrics.qaBandCounts.moderate} Moderate, {metrics.qaBandCounts.low} Low
          {metrics.qaBandCounts.unassessed > 0 ? `, ${metrics.qaBandCounts.unassessed} unassessed` : ''}
          {' · '}
          Stage 4 coded: n = {metrics.studiesCodedInStage4} / {metrics.totalStudiesIncluded} included studies
        </span>
      </div>
    </div>
  );
}
