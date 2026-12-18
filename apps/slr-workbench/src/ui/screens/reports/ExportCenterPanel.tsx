'use client';

import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { ReportExportCountsDto } from '@/domain/reporting/types';
import { getDefaultDecisionsSinceDate } from '@/domain/reporting/verification-pack-decisions';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { themeTokens } from '@/ui/theme/tokens';
import { EXPORT_CATALOG, formatExportCountBadge } from './export-catalog';
import { ExplorerExportStatusBanner } from './ExplorerExportStatusBanner';
import type { ExplorerMetaDto } from './reporting-downloads';
import type { ReportingExportType } from './reporting-workbench-types';
import type {
  ExplorerExportActiveState,
  ExplorerExportCompletedSummary,
} from './useExplorerHtmlExport';

export interface ExportCenterPanelProps {
  readonly exportCounts?: ReportExportCountsDto | null;
  readonly exportCountsBusy?: boolean;
  readonly onExportType: (type: ReportingExportType, extraParams?: Record<string, string>) => void;
  readonly onExportVerificationPack?: (since?: string) => void;
  readonly verificationPackBusy?: boolean;
  readonly lastVerificationPackDir?: string | null;
  readonly onDownloadSvg: () => void;
  readonly onDownloadPdf?: () => void;
  readonly onDownloadZoteroZip?: (scope: 'included' | 'assessed') => void;
  readonly onFetchExplorerMeta?: (
    variant: 'light' | 'full',
    includeHumanNotes: boolean,
    signal?: AbortSignal
  ) => Promise<ExplorerMetaDto | null>;
  readonly onDownloadExplorer?: (variant: 'light' | 'full', includeHumanNotes: boolean) => void;
  readonly explorerExportBusy?: boolean;
  readonly explorerExportState?: ExplorerExportActiveState | null;
  readonly explorerExportError?: string | null;
  readonly lastExplorerCompleted?: ExplorerExportCompletedSummary | null;
  readonly onCancelExplorerExport?: () => void;
  readonly onDismissExplorerExportError?: () => void;
}

export function ExportCenterPanel({
  exportCounts = null,
  exportCountsBusy = false,
  onExportType,
  onExportVerificationPack,
  verificationPackBusy = false,
  lastVerificationPackDir = null,
  onDownloadSvg,
  onDownloadPdf,
  onDownloadZoteroZip,
  onFetchExplorerMeta,
  onDownloadExplorer,
  explorerExportBusy = false,
  explorerExportState = null,
  explorerExportError = null,
  lastExplorerCompleted = null,
  onCancelExplorerExport,
  onDismissExplorerExportError,
}: ExportCenterPanelProps): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const [verificationPackSince, setVerificationPackSince] = useState<string>(() =>
    getDefaultDecisionsSinceDate(new Date().toISOString())
  );
  const [zoteroScope, setZoteroScope] = useState<'included' | 'assessed'>('included');
  const [explorerVariant, setExplorerVariant] = useState<'light' | 'full'>('full');
  const [explorerNotes, setExplorerNotes] = useState(true);
  const [explorerMeta, setExplorerMeta] = useState<ExplorerMetaDto | null>(null);
  const [explorerMetaBusy, setExplorerMetaBusy] = useState(false);
  const [excludeLowQuality, setExcludeLowQuality] = useState(false);

  useEffect(() => {
    if (isReadOnly || !onFetchExplorerMeta) return;
    const controller = new AbortController();
    setExplorerMetaBusy(true);
    void onFetchExplorerMeta(explorerVariant, explorerNotes, controller.signal)
      .then((m) => {
        if (!controller.signal.aborted) setExplorerMeta(m);
      })
      .catch((err) => {
        if (controller.signal.aborted || (err as { name?: string })?.name === 'AbortError') return;
        setExplorerMeta(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setExplorerMetaBusy(false);
      });
    return () => {
      controller.abort();
    };
  }, [isReadOnly, onFetchExplorerMeta, explorerVariant, explorerNotes]);

  const supersededD38 = exportCounts?.supersededD38Samples ?? [];
  const includedCount = exportCounts?.items?.included_studies?.count;
  const assessedCount =
    includedCount !== undefined && exportCounts?.items?.fulltext_exclusions?.count !== undefined
      ? includedCount + exportCounts.items.fulltext_exclusions.count
      : undefined;

  const handleAction = (item: (typeof EXPORT_CATALOG)[number]) => {
    if (item.specialAction === 'svg') { onDownloadSvg(); return; }
    if (item.specialAction === 'pdf') { (onDownloadPdf ?? onDownloadSvg)(); return; }
    if (item.specialAction === 'verification_pack') { onExportVerificationPack?.(verificationPackSince || undefined); return; }
    if (item.specialAction === 'zotero_zip') { onDownloadZoteroZip?.(zoteroScope); return; }
    if (item.specialAction === 'review_explorer') { onDownloadExplorer?.(explorerVariant, explorerNotes); return; }
    if (item.exportType) {
      const extra =
        (item.id === 'quality_appraisal' || item.id === 'stage3_decisions') && excludeLowQuality
          ? { excludeLowQuality: 'true' }
          : undefined;
      onExportType(item.exportType, extra);
    }
  };

  return (
    <div className={themeTokens.classes.surfaceCard}>
      <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3 mb-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Audit &amp; Synthesis Exports
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Data tables, logs, protocol files, and diagrams with server-computed counts matching each downloaded file.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {EXPORT_CATALOG.map((item) => {
          if (item.specialAction === 'verification_pack' && !onExportVerificationPack) return null;
          if (
            isReadOnly &&
            (item.specialAction === 'review_explorer' ||
              item.specialAction === 'verification_pack' ||
              item.specialAction === 'zotero_zip')
          ) {
            return null;
          }
          const countEntry = exportCounts?.items?.[item.id];
          const isUnavailable = Boolean(countEntry && !countEntry.available);
          const disabled =
            item.specialAction === 'verification_pack'
              ? verificationPackBusy
              : item.specialAction === 'review_explorer'
                ? explorerExportBusy
                : isUnavailable;
          const displayFile =
            item.specialAction === 'verification_pack' && lastVerificationPackDir
              ? lastVerificationPackDir
              : item.fileName;
          const btnText =
            item.specialAction === 'verification_pack' && verificationPackBusy
              ? 'Exporting...'
              : item.specialAction === 'review_explorer' && explorerExportBusy
                ? 'Exporting HTML...'
                : item.buttonText;

          return (
            <div
              key={item.id}
              data-testid={`export-item-${item.id}`}
              className="p-3.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] flex flex-col justify-between gap-2.5"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-xs text-[var(--text-primary)]">{item.name}</span>
                  <div className="flex items-center gap-1.5 font-mono text-xs text-[var(--text-secondary)]">
                    <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-default)] font-semibold">
                      {item.format}
                    </span>
                    <span data-testid={`export-count-${item.id}`} className="font-medium text-[var(--text-primary)]">
                      {formatExportCountBadge(countEntry, exportCountsBusy)}
                    </span>
                  </div>
                </div>
                <code data-identifier="true" className="font-mono text-xs text-[var(--text-secondary)] mt-1 block">
                  {displayFile}
                </code>
                <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                  {item.description}
                </p>
                {(item.id === 'independent_core_agreement' || item.id === 'independent_core_summary') &&
                  supersededD38.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {supersededD38.map((sup) => (
                        <button
                          key={sup.id}
                          type="button"
                          onClick={() =>
                            item.exportType && onExportType(item.exportType, { sampleId: sup.id })
                          }
                          className="text-xs px-2 py-0.5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Download superseded ({sup.seed})
                        </button>
                      ))}
                    </div>
                  )}
              </div>

              <div className="pt-2 border-t border-[var(--border-default)] flex flex-wrap items-center justify-between gap-2">
                {(item.id === 'quality_appraisal' || item.id === 'stage3_decisions') && !isReadOnly && (
                  <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                    <input type="checkbox" checked={excludeLowQuality} onChange={(e) => setExcludeLowQuality(e.target.checked)} />
                    <span>Exclude low quality</span>
                  </label>
                )}
                {item.specialAction === 'verification_pack' && (
                  <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <span>Changes since</span>
                    <input
                      type="date" aria-label="Stage 2 decision changes since date" data-testid="verification-pack-since-input"
                      value={verificationPackSince} onChange={(e) => setVerificationPackSince(e.target.value)}
                      className="h-7 px-2 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                    />
                  </label>
                )}
                {item.specialAction === 'zotero_zip' && (
                  <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <span>Scope</span>
                    <select
                      aria-label="Zotero export scope"
                      data-testid="zotero-scope-select"
                      value={zoteroScope}
                      onChange={(e) => setZoteroScope(e.target.value === 'assessed' ? 'assessed' : 'included')}
                      className="h-7 px-2 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                    >
                      <option value="included">
                        Included reports{includedCount !== undefined ? ` (${includedCount})` : ''}
                      </option>
                      <option value="assessed">
                        All full-text assessed (BibTeX only){assessedCount !== undefined ? ` (${assessedCount})` : ''}
                      </option>
                    </select>
                  </label>
                )}
                {item.specialAction === 'review_explorer' && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <label className="flex items-center gap-1.5">
                      <span>Variant</span>
                      <select
                        aria-label="Review explorer variant"
                        data-testid="explorer-variant-select"
                        disabled={explorerExportBusy}
                        value={explorerVariant}
                        onChange={(e) => setExplorerVariant(e.target.value === 'full' ? 'full' : 'light')}
                        className="h-7 px-2 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs disabled:opacity-60"
                      >
                        <option value="full">Full (all records &amp; Stage 0–4 journey)</option>
                        <option value="light">Light (compact included + assessed)</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        disabled={explorerExportBusy}
                        checked={explorerNotes}
                        onChange={(e) => setExplorerNotes(e.target.checked)}
                      />
                      <span>Human notes</span>
                    </label>
                    {explorerMetaBusy ? (
                      <span className="font-mono text-[var(--text-secondary)]">estimating…</span>
                    ) : explorerMeta && explorerMeta.available !== false ? (
                      <span data-testid="explorer-size-label" className="font-mono">
                        ~{(explorerMeta.byteLength / (1024 * 1024)).toFixed(2)} MB
                        {explorerMeta.exceeds50Mb ? ' (large > 50 MB)' : ''}
                      </span>
                    ) : null}
                  </div>
                )}
                <button
                  type="button"
                  disabled={disabled} aria-busy={item.specialAction === 'review_explorer' ? explorerExportBusy : undefined}
                  data-testid={item.specialAction === 'verification_pack' ? 'export-verification-pack-btn' : item.specialAction === 'zotero_zip' ? 'export-zotero-zip-btn' : item.specialAction === 'review_explorer' ? 'export-review-explorer-btn' : undefined}
                  onClick={() => handleAction(item)} className={`${themeTokens.classes.buttonSecondary} inline-flex items-center gap-1.5 text-xs py-1 px-2.5 ml-auto`} aria-label={`${btnText} (${item.name})`}>
                  {item.specialAction === 'review_explorer' && explorerExportBusy && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  )}
                  <span>{btnText}</span>
                </button>
              </div>
              {item.specialAction === 'review_explorer' && (
                <ExplorerExportStatusBanner
                  state={explorerExportState}
                  error={explorerExportError}
                  completed={lastExplorerCompleted}
                  onCancel={onCancelExplorerExport}
                  onDismissError={onDismissExplorerExportError}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
