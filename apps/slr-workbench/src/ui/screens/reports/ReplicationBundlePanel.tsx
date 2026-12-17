'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';
import { isBundleProgressActive } from '@/domain/reporting/bundle-progress';
import type { ReplicationManifest } from '@/domain/reporting/types';
import { themeTokens } from '@/ui/theme/tokens';
import { ReplicationBundleProgressBanner } from './ReplicationBundleProgressBanner';
import type {
  ReplicationBundleCompletedSummary,
  ReplicationBundleUiProgress,
} from './useReplicationBundleDownload';

export interface ReplicationBundlePanelProps {
  readonly manifest: ReplicationManifest | null;
  readonly onDownloadManifest: () => void;
  readonly onDownloadBundleZip: () => void;
  readonly bundleProgress?: ReplicationBundleUiProgress | null;
  readonly bundleError?: string | null;
  readonly lastCompletedSummary?: ReplicationBundleCompletedSummary | null;
  readonly onCancelBundle?: () => void;
  readonly onDismissBundleError?: () => void;
}

export function ReplicationBundlePanel({
  manifest,
  onDownloadManifest,
  onDownloadBundleZip,
  bundleProgress = null,
  bundleError = null,
  lastCompletedSummary = null,
  onCancelBundle,
  onDismissBundleError,
}: ReplicationBundlePanelProps): React.ReactElement {
  const isBusy = Boolean(bundleProgress && isBundleProgressActive(bundleProgress.phase));
  const isManifestBusy = isBusy && bundleProgress?.kind === 'manifest';
  const isZipBusy = isBusy && bundleProgress?.kind === 'zip';

  return (
    <div className={themeTokens.classes.surfaceCard}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] pb-3 mb-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Open Science Replication Bundle
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Self-contained ZIP replication archive including documentation, protocol hashes, decisions, full-text evidence quotes, methods log, and SHA-256 verification tree.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isBusy}
            data-testid="download-manifest-json-btn"
            onClick={onDownloadManifest}
            className={`${themeTokens.classes.buttonSecondary} text-xs py-1.5 px-3`}
          >
            {isManifestBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isManifestBusy ? 'Building Manifest...' : 'Download Manifest (JSON)'}
          </button>
          <button
            type="button"
            disabled={isBusy}
            data-testid="download-bundle-zip-btn"
            onClick={onDownloadBundleZip}
            className={`${themeTokens.classes.buttonPrimary} text-xs py-1.5 px-3`}
          >
            {isZipBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isZipBusy ? 'Building ZIP...' : 'Download Replication Bundle (ZIP)'}
          </button>
        </div>
      </div>

      <ReplicationBundleProgressBanner
        progress={bundleProgress}
        error={bundleError}
        completedSummary={lastCompletedSummary}
        onCancel={onCancelBundle}
        onDismissError={onDismissBundleError}
      />

      {!manifest ? (
        <p className="text-xs text-[var(--text-secondary)] italic">
          Archive is streamed on demand as a single ZIP file. Click either button to inspect the manifest or download the complete bundle.
        </p>
      ) : (
        <>
          {manifest.blindLock?.active && (
            <div className="mb-3 p-2.5 rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-text)] text-xs">
              D38 blind lock active: {manifest.blindLock.withheldRecordCount} record(s) withheld from Stage 4 exports, RMN synthesis, and evidence quotes.
            </div>
          )}

          {/* Manifest Overview */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 p-3.5 mb-4 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] text-xs">
            <div>
              <span className="text-xs text-[var(--text-secondary)] block">Protocol Version:</span>
              <span className="font-semibold text-[var(--text-primary)]">{manifest.protocolVersion}</span>
            </div>
            <div>
              <span className="text-xs text-[var(--text-secondary)] block">Protocol Hash:</span>
              <span className="font-mono text-xs text-[var(--text-primary)] truncate block" title={manifest.protocolSha256}>
                {manifest.protocolSha256.slice(0, 12)}...
              </span>
            </div>
            <div>
              <span className="text-xs text-[var(--text-secondary)] block">Canonical Records:</span>
              <span className="font-semibold text-[var(--text-primary)]">{manifest.counts.canonicalRecords}</span>
            </div>
            <div>
              <span className="text-xs text-[var(--text-secondary)] block">Included Studies:</span>
              <span className="font-semibold text-[var(--text-primary)]">{manifest.counts.studiesIncluded}</span>
            </div>
            <div>
              <span className="text-xs text-[var(--text-secondary)] block">Coded (of record):</span>
              <span className="font-semibold text-[var(--text-primary)]">{manifest.counts.codingRecordsOfRecord}</span>
            </div>
          </div>

          {/* Hash Tree Table */}
          <div
            tabIndex={0}
            role="region"
            aria-label="Replication Bundle Manifest Files"
            className="overflow-x-auto rounded border border-[var(--border-default)] focus:outline focus:outline-2 focus:outline-[var(--focus-ring)]"
          >
            <table className="w-full text-left border-collapse text-xs">
              <thead className="border-b border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] font-medium">
                <tr>
                  <th scope="col" className="py-2 px-3 font-semibold">File Path</th>
                  <th scope="col" className="py-2 px-3 font-semibold">Count</th>
                  <th scope="col" className="py-2 px-3 font-semibold">Size</th>
                  <th scope="col" className="py-2 px-3 font-semibold">SHA-256 Digest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {manifest.files.map((file) => (
                  <tr key={file.path} className="hover:bg-[var(--bg-subtle)] transition-colors">
                    <td data-identifier="true" className="py-2 px-3 font-mono text-xs font-semibold text-[var(--text-primary)]">
                      {file.path}
                    </td>
                    <td className="py-2 px-3 text-xs text-[var(--text-secondary)]">
                      {file.count !== undefined && file.unit ? `${file.count.toLocaleString()} ${file.unit}` : '—'}
                    </td>
                    <td className="py-2 px-3 text-xs text-[var(--text-secondary)]">
                      {file.sizeBytes >= 1024 ? `${(file.sizeBytes / 1024).toFixed(1)} KB` : `${file.sizeBytes} B`}
                    </td>
                    <td data-identifier="true" className="py-2 px-3 font-mono text-xs text-[var(--text-secondary)]">
                      {file.sha256}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
