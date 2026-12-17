'use client';

import React from 'react';
import type { ProtocolVersionUiDto } from '@/ui/types';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { themeTokens } from '@/ui/theme/tokens';
import { formatReadableDateTime } from '@/ui/lib/utils';

export interface ProtocolVersionsTabProps {
  readonly versions: ReadonlyArray<ProtocolVersionUiDto>;
  readonly activeVersionId: string;
  readonly isReadOnly?: boolean;
  readonly onSelectVersion: (version: ProtocolVersionUiDto) => void;
  readonly onFreezeConfirm?: () => void;
  readonly onOpenAmendmentDrawer: (parentVersion?: ProtocolVersionUiDto) => void;
}

export function ProtocolVersionsTab({
  versions,
  activeVersionId,
  isReadOnly = false,
  onSelectVersion,
  onFreezeConfirm: _onFreezeConfirm,
  onOpenAmendmentDrawer,
}: ProtocolVersionsTabProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="version-history-heading"
        className={`${themeTokens.classes.surfaceCard} flex flex-col gap-4`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="version-history-heading" className="text-base font-semibold">
              Protocol Versions &amp; Immutability Log
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              All protocol versions, their lifecycle status, content hash (SHA-256), and amendment history.
            </p>
          </div>
          {!isReadOnly && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenAmendmentDrawer()}
                className={themeTokens.classes.buttonSecondary}
              >
                New draft version
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
          <table
            data-testid="protocol-versions-table"
            className="w-full border-collapse text-left text-sm"
          >
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="py-2.5 px-4 w-32">Version</th>
                <th className="py-2.5 px-4 w-32">Status</th>
                <th className="py-2.5 px-4 w-48">Created / Frozen</th>
                <th className="py-2.5 px-4">Amendment Reason &amp; Change Note</th>
                <th className="py-2.5 px-4 w-64">Content SHA-256</th>
                <th className="py-2.5 px-4 w-28 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {versions.map((v) => {
                const isSelected = v.id === activeVersionId;
                const isFrozen = v.status === 'FROZEN';
                return (
                  <tr
                    key={v.id}
                    data-testid={`protocol-version-row-${v.semver}`}
                    className={isSelected ? 'bg-[var(--bg-subtle)]' : 'hover:bg-[var(--bg-subtle)]'}
                  >
                    <td className="py-3 px-4 font-mono font-semibold align-top">
                      v{v.semver}
                      <span className="block text-xs font-normal text-[var(--text-secondary)]">
                        #{v.versionNumber}
                      </span>
                    </td>
                    <td className="py-3 px-4 align-top">
                      <StatusBadge
                        status={isFrozen ? 'frozen' : v.status === 'SUPERSEDED' ? 'needs_review' : 'draft'}
                        label={isFrozen ? 'Frozen' : v.status === 'SUPERSEDED' ? 'Superseded' : 'Draft'}
                      />
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--text-secondary)] align-top">
                      <div>Created: {formatReadableDateTime(v.createdAt)}</div>
                      {v.frozenAt && (
                        <div className="text-[var(--text-primary)]">
                          Frozen: {formatReadableDateTime(v.frozenAt)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top">
                      <p className="text-sm font-medium text-[var(--text-primary)]">
                        {v.changeNote || (v.versionNumber === 1 ? 'Initial protocol seed from docs/' : 'No amendment note specified')}
                      </p>
                      {v.stageInheritance && (
                        <div className="mt-1 flex flex-wrap gap-1 text-[11px]" data-testid={`version-lineage-${v.semver}`}>
                          {(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4'] as const).map((stKey) => {
                            const entry = v.stageInheritance?.[stKey];
                            if (!entry) return null;
                            const label = stKey.replace('STAGE_', 'Stage ');
                            const isInherited = entry.status === 'inherited';
                            return (
                              <span key={stKey} className={`px-1.5 py-0.5 rounded border ${isInherited ? 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-default)]' : 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border-blue-200'}`}>
                                {label}: {isInherited ? `inherited from v${entry.sourceSemver}` : 'own'}
                              </span>
                            );
                          })}
                        </div>
                      )}
                      {v.parentVersionId && (() => {
                        const parent = versions.find((p) => p.id === v.parentVersionId);
                        return (
                          <span className="text-xs text-[var(--text-secondary)] block mt-0.5">
                            Parent: {parent ? `v${parent.semver} (#${parent.versionNumber})` : `version #${v.versionNumber - 1}`}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4 align-top font-mono text-xs">
                      {isFrozen ? (
                        <span
                          data-testid={`version-sha256-${v.semver}`}
                          className="font-mono text-xs text-[var(--text-primary)] break-all"
                        >
                          {v.contentSha256}
                        </span>
                      ) : (
                        <span className="text-[var(--text-secondary)]">— (Draft)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top text-right">
                      <div className="flex flex-col gap-1 items-end">
                        {isSelected ? (
                          <span className="text-xs font-semibold text-[var(--accent-primary)]">
                            Active
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSelectVersion(v)}
                            className={themeTokens.classes.buttonSecondary}
                          >
                            Select
                          </button>
                        )}
                        {!isReadOnly && isFrozen && (
                          <button
                            type="button"
                            data-testid={`new-version-from-${v.semver}`}
                            onClick={() => onOpenAmendmentDrawer(v)}
                            className="text-[11px] text-[var(--accent-primary)] hover:underline whitespace-nowrap cursor-pointer mt-0.5"
                          >
                            New version from v{v.semver}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section
        aria-labelledby="amendment-log-heading"
        className={`${themeTokens.classes.surfaceCard} flex flex-col gap-3`}
      >
        <h3 id="amendment-log-heading" className="text-sm font-semibold">
          Amendment Log
        </h3>
        <p className="text-xs text-[var(--text-secondary)]">
          Chronological record of protocol amendments with dates, rationale, and target version.
        </p>
        <div className="overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="py-2 px-3 w-32">Date</th>
                <th className="py-2 px-3 w-28">Target Version</th>
                <th className="py-2 px-3">Change &amp; Reason</th>
                <th className="py-2 px-3 w-32">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {versions.map((v) => (
                <tr key={`amend-${v.id}`}>
                  <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                    {formatReadableDateTime(v.frozenAt ?? v.createdAt)}
                  </td>
                  <td className="py-2.5 px-3 font-mono font-medium">
                    v{v.semver}
                  </td>
                  <td className="py-2.5 px-3">
                    {v.changeNote || (v.versionNumber === 1 ? 'Initial protocol established from specifications' : 'Amendment to protocol definition')}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="text-xs font-medium">
                      {v.status === 'FROZEN' ? 'Frozen' : v.status === 'SUPERSEDED' ? 'Superseded' : 'Draft'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
