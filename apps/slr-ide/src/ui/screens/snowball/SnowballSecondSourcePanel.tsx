'use client';

import React, { useMemo } from 'react';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { themeTokens } from '@/ui/theme/tokens';
import type { SecondSourceFetchPreviewDto } from '@/domain/snowballing/second-source-types';
import type { SnowballSeedSummary } from '@/domain/snowballing/types';

interface SnowballSecondSourcePanelProps {
  readonly seeds: ReadonlyArray<SnowballSeedSummary>;
  readonly preview: SecondSourceFetchPreviewDto | null;
  readonly busy: boolean;
  readonly onFetch: () => Promise<boolean>;
  readonly onImport: (fetchRunId: string) => Promise<boolean>;
  readonly onClose: () => void;
}

export function SnowballSecondSourcePanel({
  seeds,
  preview,
  busy,
  onFetch,
  onImport,
  onClose,
}: SnowballSecondSourcePanelProps): React.ReactElement {
  const seedsWithDoiCount = useMemo(
    () => seeds.filter((s) => Boolean(s.doi && s.doi.trim().length > 0)).length,
    [seeds]
  );
  const seedsNoDoiCount = seeds.length - seedsWithDoiCount;

  const canImport = Boolean(
    preview &&
      preview.status === 'PREVIEWED' &&
      (preview.newDoisCount > 0 ||
        preview.alreadyPresentCount > 0 ||
        preview.filteredTotalCount > 0)
  );

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 gap-4">
      <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3 gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Fetch citations (second source)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Queries OpenCitations Index v2 and Semantic Scholar Graph API per seed DOI, with Crossref REST metadata fallback. Nothing is imported until you click Import new records.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2.5 shrink-0`}
        >
          Back to seed details
        </button>
      </div>

      <div className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">
            {seedsWithDoiCount} seed(s) with DOI
          </span>
          {seedsNoDoiCount > 0 ? ` · ${seedsNoDoiCount} without DOI skipped` : ''}
        </div>
        <button
          type="button"
          data-testid="run-second-source-fetch-btn"
          disabled={busy || seedsWithDoiCount === 0}
          onClick={() => void onFetch()}
          className={themeTokens.classes.buttonPrimary}
        >
          {busy ? 'Fetching...' : 'Fetch citations (second source)'}
        </button>
      </div>

      {preview && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Preview ({preview.fetchDate})
              </span>
              <StatusBadge
                status={preview.status === 'IMPORTED' ? 'include' : 'neutral'}
                label={preview.status === 'IMPORTED' ? 'Imported' : 'Ready to review'}
              />
            </div>
            <button
              type="button"
              data-testid="import-second-source-btn"
              disabled={busy || !canImport}
              onClick={() => void onImport(preview.fetchRunId)}
              className={themeTokens.classes.buttonPrimary}
            >
              Import new records
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <div className="text-[var(--text-secondary)]">New DOIs</div>
              <div className="text-base font-bold text-[var(--status-success-text)]">
                {preview.newDoisCount}
              </div>
            </div>
            <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <div className="text-[var(--text-secondary)]">Already in project</div>
              <div className="text-base font-bold text-[var(--text-primary)]">
                {preview.alreadyPresentCount}
              </div>
            </div>
            <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <div className="text-[var(--text-secondary)]">Protocol §8 filtered</div>
              <div className="text-base font-bold text-[var(--text-primary)]">
                {preview.filteredTotalCount}
              </div>
            </div>
            <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <div className="text-[var(--text-secondary)]">No metadata / abstract</div>
              <div className="text-base font-bold text-[var(--text-primary)]">
                {preview.missingMetadataOrAbstractCount}
              </div>
              <div className="text-xs text-[var(--text-tertiary)]">
                {preview.missingMetadataCount} no title · {preview.missingAbstractCount} no abstract
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded border border-[var(--border-default)]">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <th className="py-1.5 px-2 font-semibold">Seed Study</th>
                  <th className="py-1.5 px-2 font-semibold text-right">OC B/F</th>
                  <th className="py-1.5 px-2 font-semibold text-right">S2 B/F</th>
                  <th className="py-1.5 px-2 font-semibold text-right">New</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Present</th>
                  <th className="py-1.5 px-2 font-semibold text-right">§8 Rem</th>
                  <th className="py-1.5 px-2 font-semibold text-right">No Meta/Abs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {preview.perSeed.map((row) => (
                  <tr key={row.seedRecordId}>
                    <td className="py-1.5 px-2 max-w-[180px] truncate" title={row.seedTitle}>
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {row.seedTitle}
                      </div>
                      <div className="font-mono text-[var(--text-tertiary)] truncate">
                        {row.seedDoi}
                      </div>
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono">
                      {row.openCitationsBackward}/{row.openCitationsForward}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono">
                      {row.semanticScholarBackward}/{row.semanticScholarForward}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono font-semibold text-[var(--status-success-text)]">
                      {row.newDoisCount}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono">
                      {row.alreadyPresentCount}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono">
                      {row.filteredProtocol8Count}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono">
                      {row.missingMetadataOrAbstractCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
