'use client';

import React, { useMemo, useState } from 'react';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { themeTokens } from '@/ui/theme/tokens';
import type { SecondSourceFetchPreviewDto, SecondSourceName } from '@/domain/snowballing/second-source-types';
import type { SnowballSeedSummary } from '@/domain/snowballing/types';
import { SnowballSecondSourceCandidates } from './SnowballSecondSourceCandidates';

interface SnowballSecondSourcePanelProps {
  readonly seeds: ReadonlyArray<SnowballSeedSummary>;
  readonly preview: SecondSourceFetchPreviewDto | null;
  readonly isEdgeDtProject?: boolean;
  readonly busy: boolean;
  readonly onFetch: (opts: {
    readonly seedRecordIds?: ReadonlyArray<string>;
    readonly enableProtocol8Filter: boolean;
    readonly sources: ReadonlyArray<SecondSourceName>;
  }) => Promise<boolean>;
  readonly onImport: (fetchRunId: string) => Promise<boolean>;
  readonly onClose: () => void;
}

export function SnowballSecondSourcePanel({
  seeds,
  preview,
  isEdgeDtProject = false,
  busy,
  onFetch,
  onImport,
  onClose,
}: SnowballSecondSourcePanelProps): React.ReactElement {
  const seedsWithDoi = useMemo(
    () => seeds.filter((s) => Boolean(s.doi && s.doi.trim().length > 0)),
    [seeds]
  );
  const [selectedSeedIds, setSelectedSeedIds] = useState<ReadonlySet<string>>(
    () => new Set(seedsWithDoi.map((s) => s.recordId))
  );
  const [selectedSources, setSelectedSources] = useState<ReadonlySet<SecondSourceName>>(
    () => new Set(['OPENCITATIONS', 'SEMANTIC_SCHOLAR', 'OPENALEX'])
  );
  const [enableProtocol8, setEnableProtocol8] = useState(isEdgeDtProject);
  const seedsNoDoiCount = seeds.length - seedsWithDoi.length;

  const canImport = Boolean(
    preview &&
      preview.status === 'PREVIEWED' &&
      (preview.newDoisCount > 0 ||
        preview.alreadyPresentCount > 0 ||
        preview.filteredTotalCount > 0)
  );

  const toggleSeed = (id: string) => setSelectedSeedIds((prev) => {
    const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n;
  });
  const toggleSource = (src: SecondSourceName) => setSelectedSources((prev) => {
    const n = new Set(prev); if (n.has(src)) n.delete(src); else n.add(src); return n;
  });

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 gap-4">
      <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3 gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Fetch citations (second source)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Queries OpenCitations, Semantic Scholar, and OpenAlex per seed DOI, with Crossref REST metadata fallback. Nothing is imported until you click Import new records.
          </p>
        </div>
        <button type="button" onClick={onClose} className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2.5 shrink-0`}>
          Back to seed details
        </button>
      </div>

      <div className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text-primary)]">
              {selectedSeedIds.size} / {seedsWithDoi.length} seed(s) with DOI selected
            </span>
            {seedsNoDoiCount > 0 ? ` · ${seedsNoDoiCount} without DOI skipped` : ''}
          </div>
          <button
            type="button"
            data-testid="run-second-source-fetch-btn"
            disabled={busy || selectedSeedIds.size === 0 || selectedSources.size === 0}
            onClick={() => void onFetch({
              seedRecordIds: Array.from(selectedSeedIds),
              enableProtocol8Filter: enableProtocol8,
              sources: Array.from(selectedSources),
            })}
            className={themeTokens.classes.buttonPrimary}
          >
            {busy ? 'Fetching...' : 'Fetch citations (second source)'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-[var(--border-default)]">
          <span className="font-semibold text-[var(--text-primary)]">Sources:</span>
          {([['OPENCITATIONS', 'OpenCitations'], ['SEMANTIC_SCHOLAR', 'Semantic Scholar'], ['OPENALEX', 'OpenAlex']] as const).map(([src, lbl]) => (
            <label key={src} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={selectedSources.has(src)} onChange={() => toggleSource(src)} />
              <span>{lbl}</span>
            </label>
          ))}
          <label className="inline-flex items-center gap-1.5 cursor-pointer ml-auto">
            <input type="checkbox" checked={enableProtocol8} onChange={(e) => setEnableProtocol8(e.target.checked)} />
            <span>Apply Protocol §8 filter (English articles/conference papers)</span>
          </label>
        </div>

        {seedsWithDoi.length > 0 && (
          <div className="pt-1 border-t border-[var(--border-default)] space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[var(--text-primary)]">Seeds to query:</span>
              <button type="button" onClick={() => setSelectedSeedIds(new Set(seedsWithDoi.map((s) => s.recordId)))} className="underline text-[var(--accent-primary)]">All</button>
              <button type="button" onClick={() => setSelectedSeedIds(new Set())} className="underline text-[var(--text-secondary)]">Clear</button>
            </div>
            <div className="max-h-24 overflow-y-auto flex flex-wrap gap-2">
              {seedsWithDoi.map((s) => (
                <label key={s.recordId} className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] max-w-[220px] truncate cursor-pointer">
                  <input type="checkbox" checked={selectedSeedIds.has(s.recordId)} onChange={() => toggleSeed(s.recordId)} />
                  <span className="truncate">{s.title}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      {preview && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Preview ({preview.fetchDate})
              </span>
              <StatusBadge status={preview.status === 'IMPORTED' ? 'include' : 'neutral'} label={preview.status === 'IMPORTED' ? 'Imported' : 'Ready to review'} />
            </div>
            <button type="button" data-testid="import-second-source-btn" disabled={busy || !canImport} onClick={() => void onImport(preview.fetchRunId)} className={themeTokens.classes.buttonPrimary}>
              Import new records
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]"><div className="text-[var(--text-secondary)]">New DOIs</div><div className="text-base font-bold text-[var(--status-success-text)]">{preview.newDoisCount}</div></div>
            <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]"><div className="text-[var(--text-secondary)]">Already in project</div><div className="text-base font-bold text-[var(--text-primary)]">{preview.alreadyPresentCount}</div></div>
            <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]"><div className="text-[var(--text-secondary)]">Protocol §8 filtered</div><div className="text-base font-bold text-[var(--text-primary)]">{preview.filteredTotalCount}</div></div>
            <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <div className="text-[var(--text-secondary)]">No metadata / abstract</div>
              <div className="text-base font-bold text-[var(--text-primary)]">{preview.missingMetadataOrAbstractCount}</div>
              <div className="text-xs text-[var(--text-tertiary)]">{preview.missingMetadataCount} no title · {preview.missingAbstractCount} no abstract</div>
            </div>
          </div>

          <div className="overflow-x-auto rounded border border-[var(--border-default)]">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <th className="py-1.5 px-2 font-semibold">Seed Study</th>
                  <th className="py-1.5 px-2 font-semibold text-right">OC B/F</th>
                  <th className="py-1.5 px-2 font-semibold text-right">S2 B/F</th>
                  <th className="py-1.5 px-2 font-semibold text-right">OA B/F</th>
                  <th className="py-1.5 px-2 font-semibold text-right">New</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Present</th>
                  <th className="py-1.5 px-2 font-semibold text-right">§8 Rem</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Errors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {preview.perSeed.map((row) => (
                  <tr key={row.seedRecordId}>
                    <td className="py-1.5 px-2 max-w-[180px] truncate" title={row.seedTitle}>
                      <div className="font-medium text-[var(--text-primary)] truncate">{row.seedTitle}</div>
                      <div className="font-mono text-[var(--text-tertiary)] truncate">{row.seedDoi}</div>
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono">{row.openCitationsBackward}/{row.openCitationsForward}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{row.semanticScholarBackward}/{row.semanticScholarForward}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{row.openAlexBackward ?? 0}/{row.openAlexForward ?? 0}</td>
                    <td className="py-1.5 px-2 text-right font-mono font-semibold text-[var(--status-success-text)]">{row.newDoisCount}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{row.alreadyPresentCount}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{row.filteredProtocol8Count}</td>
                    <td className="py-1.5 px-2 text-right font-mono" title={row.errors.join(' | ')}>
                      {row.errors.length > 0 ? <StatusBadge status="exclude" label={`${row.errors.length} err`} /> : '0'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <SnowballSecondSourceCandidates items={preview.items} />
        </div>
      )}
    </div>
  );
}
