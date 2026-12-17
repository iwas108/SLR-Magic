'use client';

import React from 'react';
import type { PrismaIdentificationReport } from '@/domain/identification/prisma-accounting';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { themeTokens } from '@/ui/theme/tokens';

export interface PrismaIdentificationPanelProps {
  readonly report: PrismaIdentificationReport;
  readonly projectId: string;
}

export function PrismaIdentificationPanel({
  report,
  projectId,
}: PrismaIdentificationPanelProps): React.ReactElement {
  return (
    <section
      aria-labelledby="prisma-identification-heading"
      className={`${themeTokens.classes.surfaceCard} flex flex-col gap-4`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-default)] pb-3">
        <div className="flex items-center gap-3">
          <h2
            id="prisma-identification-heading"
            className="text-base font-semibold"
          >
            PRISMA 2020 Identification &amp; Deduplication Accounting
          </h2>
          <StatusBadge
            status={report.reconciliation.ok ? 'include' : 'exclude'}
            label={
              report.reconciliation.ok
                ? `Reconciled: ${report.reconciliation.actual} canonical record(s)`
                : `Discrepancy: expected ${report.reconciliation.expected}, actual ${report.reconciliation.actual}`
            }
          />
          {report.hasLegacyBatches && (
            <StatusBadge status="needs_review" label="Includes v1 Legacy Batch" />
          )}
        </div>
        <a
          href={`/api/projects/${projectId}/identification/export-csv`}
          download="prisma-s-search-log.csv"
          className={themeTokens.classes.buttonSecondary}
        >
          Export PRISMA-S Search Log (CSV)
        </a>
      </div>

      <div className="p-3 rounded bg-[var(--bg-subtle)] border border-[var(--border-default)] text-sm">
        <span className="text-[var(--text-primary)] font-medium">
          {report.reconciliation.totalRowsInFiles} rows imported
        </span>
        <span className="text-[var(--text-secondary)]"> · </span>
        <span className="text-[var(--text-primary)] font-medium">
          {report.duplicatesRemoved.total} duplicate{report.duplicatesRemoved.total === 1 ? '' : 's'} removed (DOI {report.duplicatesRemoved.byMatchedBy.DOI} · Title/Yr {report.duplicatesRemoved.byMatchedBy.TITLE_YEAR})
        </span>
        <span className="text-[var(--text-secondary)]"> · </span>
        <span className="text-[var(--text-primary)] font-medium">
          {report.recordsScreened} records screened
        </span>
      </div>

      {report.databases.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-2">
              Databases &amp; Registers (S1 / S2)
            </h3>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-default)] text-left text-[var(--text-secondary)]">
                  <th className="py-1.5 pr-3">Database</th>
                  <th className="py-1.5 pr-3">Batches</th>
                  <th className="py-1.5 pr-3">Identified</th>
                  <th className="py-1.5 pr-3">Rows Imported</th>
                  <th className="py-1.5">Unique Contribution</th>
                </tr>
              </thead>
              <tbody>
                {report.databases.map((db) => (
                  <tr
                    key={db.sourceDb}
                    className="border-b border-[var(--border-default)]"
                  >
                    <td className="py-1.5 pr-3 font-medium">{db.sourceDb}</td>
                    <td className="py-1.5 pr-3">{db.batchesCount}</td>
                    <td className="py-1.5 pr-3">
                      {db.identifiedBeforeRemovalsTotal}
                    </td>
                    <td className="py-1.5 pr-3">
                      {db.rowsInFileTotal}
                    </td>
                    <td className="py-1.5">
                      {report.uniqueContributionPerDb[db.sourceDb] ?? 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-2">
              Database Overlap &amp; Other Methods
            </h3>
            <div className="flex flex-wrap gap-2 text-xs">
              {Object.entries(report.databaseOverlap).map(([combo, count]) => (
                <span
                  key={combo}
                  className="px-2.5 py-1 rounded bg-[var(--bg-subtle)] border border-[var(--border-default)]"
                >
                  {combo}: <strong>{count}</strong>
                </span>
              ))}
              {report.otherMethods.map((om) => (
                <span
                  key={om.searchArm}
                  className="px-2.5 py-1 rounded bg-[var(--bg-subtle)] border border-[var(--border-default)]"
                >
                  Other ({om.searchArm}): <strong>{om.rowsInFileTotal}</strong>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
