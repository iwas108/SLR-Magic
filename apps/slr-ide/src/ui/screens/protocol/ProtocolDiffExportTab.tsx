'use client';

import React, { useState } from 'react';
import type { ProtocolDiffUiDto, ProtocolVersionUiDto } from '@/ui/types';
import { DataTable, type DataTableColumn } from '@/ui/primitives/DataTable';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { themeTokens } from '@/ui/theme/tokens';
import type { ProtocolDiffChange } from '@/domain/protocol/protocol-diff';

export interface ProtocolDiffExportTabProps {
  readonly projectId: string;
  readonly activeVersion: ProtocolVersionUiDto;
  readonly versions: ReadonlyArray<ProtocolVersionUiDto>;
}

export function ProtocolDiffExportTab({
  projectId,
  activeVersion,
  versions,
}: ProtocolDiffExportTabProps): React.ReactElement {
  const [baseId, setBaseId] = useState<string>(
    versions[versions.length - 1]?.id ?? activeVersion.id
  );
  const [targetId, setTargetId] = useState<string>(activeVersion.id);
  const [diffResult, setDiffResult] = useState<ProtocolDiffUiDto | null>(null);
  const [exportPreview, setExportPreview] = useState<{
    readonly title: string;
    readonly content: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const handleCompare = async (): Promise<void> => {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/protocols/diff?baseId=${encodeURIComponent(
          baseId
        )}&targetId=${encodeURIComponent(targetId)}`
      );
      if (res.ok) {
        const data = (await res.json()) as { diff: ProtocolDiffUiDto };
        setDiffResult(data.diff);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (
    format: 'json' | 'markdown' | 'codebook_csv' | 'codebook_md',
    label: string
  ): Promise<void> => {
    setBusy(true);
    try {
      const url = `/api/projects/${projectId}/protocols/${activeVersion.id}/export?format=${format}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const text = await res.text();
      setExportPreview({ title: `${label} (v${activeVersion.semver})`, content: text });
    } finally {
      setBusy(false);
    }
  };

  const diffColumns: ReadonlyArray<DataTableColumn<ProtocolDiffChange>> = [
    {
      id: 'section',
      header: 'Section',
      render: (r) => <span className="font-mono text-xs">{r.section}</span>,
    },
    {
      id: 'target',
      header: 'Target',
      render: (r) => <span className="font-mono font-semibold">{r.target}</span>,
    },
    {
      id: 'changeType',
      header: 'Change',
      render: (r) => (
        <StatusBadge
          status={
            r.changeType === 'ADDED'
              ? 'include'
              : r.changeType === 'REMOVED'
                ? 'exclude'
                : 'needs_review'
          }
          label={r.changeType}
        />
      ),
    },
    {
      id: 'summary',
      header: 'Summary',
      render: (r) => <span>{r.summary}</span>,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="protocol-export-heading"
        className={`${themeTokens.classes.surfaceCard} flex flex-col gap-4`}
      >
        <div>
          <h2 id="protocol-export-heading" className="text-base font-semibold">
            Export Protocol &amp; Supplementary Codebook Tables (v
            {activeVersion.semver})
          </h2>
          <p className="text-sm text-[var(--text-secondary)] readable-measure">
            Generate archival protocol packages with SHA-256 digests or export
            the Stage 4 codebook in Markdown and CSV formats for the manuscript
            supplement.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExport('json', 'Protocol JSON Package')}
            className={themeTokens.classes.buttonPrimary}
          >
            Export Protocol JSON
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void handleExport('markdown', 'Protocol Markdown Document')
            }
            className={themeTokens.classes.buttonSecondary}
          >
            Export Protocol Markdown
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void handleExport('codebook_csv', 'Codebook Supplement CSV')
            }
            className={themeTokens.classes.buttonSecondary}
          >
            Export Codebook CSV
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void handleExport('codebook_md', 'Codebook Supplement Markdown')
            }
            className={themeTokens.classes.buttonSecondary}
          >
            Export Codebook Markdown
          </button>
        </div>

        {exportPreview && (
          <div className="flex flex-col gap-2 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">
                {exportPreview.title}
              </span>
              <span className="text-xs font-mono text-[var(--text-secondary)]">
                {exportPreview.content.length} chars
              </span>
            </div>
            <pre
              aria-label="Export output preview"
              className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] font-mono text-xs overflow-x-auto max-h-64 whitespace-pre-wrap"
            >
              {exportPreview.content}
            </pre>
          </div>
        )}
      </section>

      <section
        aria-labelledby="protocol-diff-heading"
        className={`${themeTokens.classes.surfaceCard} flex flex-col gap-4`}
      >
        <div>
          <h2 id="protocol-diff-heading" className="text-base font-semibold">
            Compare Protocol Versions
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Inspect structured changes across eligibility criteria, prompts, QA
            thresholds, and codebook fields between any two protocol versions.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label htmlFor="diff-base-version" className={themeTokens.classes.label}>
              Base version
            </label>
            <select
              id="diff-base-version"
              value={baseId}
              onChange={(e) => setBaseId(e.target.value)}
              className={themeTokens.classes.input}
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.semver} ({v.status}) — #{v.versionNumber}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="diff-target-version"
              className={themeTokens.classes.label}
            >
              Target version
            </label>
            <select
              id="diff-target-version"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className={themeTokens.classes.input}
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.semver} ({v.status}) — #{v.versionNumber}
                </option>
              ))}
            </select>
          </div>

          <div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCompare()}
              className={themeTokens.classes.buttonSecondary}
            >
              Compare versions
            </button>
          </div>
        </div>

        {diffResult && (
          <div className="flex flex-col gap-3">
            <div className="text-xs font-mono text-[var(--text-secondary)]">
              Comparing v{diffResult.baseSemver} ({diffResult.baseSha256.slice(0, 12)}
              …) vs v{diffResult.targetSemver} ({diffResult.targetSha256.slice(0, 12)}
              …) · {diffResult.changes.length} change(s)
            </div>
            <DataTable
              caption="Protocol version differences"
              columns={diffColumns}
              rows={diffResult.changes}
              getRowKey={(r) => `${r.section}-${r.target}-${r.changeType}`}
              emptyMessage="No differences detected between the selected protocol versions."
            />
          </div>
        )}
      </section>
    </div>
  );
}
