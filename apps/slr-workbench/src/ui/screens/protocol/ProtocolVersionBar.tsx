'use client';

import React, { useMemo, useState } from 'react';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { ConfirmDialog } from '@/ui/primitives/ConfirmDialog';
import { DiscardDraftDialog } from './DiscardDraftDialog';
import { ProtocolAmendDrawer } from './ProtocolAmendDrawer';
import { themeTokens } from '@/ui/theme/tokens';
import { formatStageInheritanceSummary } from '@/domain/protocol/protocol-diff';
import type { ProtocolVersion } from '@/domain/protocol/protocol-version';
import type { ProtocolVersionUiDto } from '@/ui/types';

export interface ProtocolDiffChangeDto {
  readonly section: string;
  readonly target: string;
  readonly changeType: string;
  readonly summary: string;
}

export interface ProtocolVersionBarProps {
  readonly activeVersion: ProtocolVersionUiDto;
  readonly versions: ReadonlyArray<ProtocolVersionUiDto>;
  readonly busy: boolean;
  readonly onSelectVersion: (version: ProtocolVersionUiDto) => void;
  readonly onSaveDraft: () => void;
  readonly onFreezeConfirm: () => void;
  readonly onDiscardDraft: (confirmSemver: string, reason?: string) => Promise<boolean>;
  readonly onCreateAmendment: (input: {
    readonly bumpKind: 'minor' | 'patch' | 'major';
    readonly changeNote: string;
    readonly source?: 'parent' | 'docs';
  }) => Promise<boolean>;
  readonly onFetchDocsDiff?: () => Promise<ReadonlyArray<ProtocolDiffChangeDto> | null>;
}

export function ProtocolVersionBar({
  activeVersion,
  versions,
  busy,
  onSelectVersion,
  onSaveDraft,
  onFreezeConfirm,
  onDiscardDraft,
  onCreateAmendment,
  onFetchDocsDiff,
}: ProtocolVersionBarProps): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const [confirmFreezeOpen, setConfirmFreezeOpen] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [amendMode, setAmendMode] = useState<'parent' | 'docs' | null>(null);
  const [diffChanges, setDiffChanges] = useState<ReadonlyArray<ProtocolDiffChangeDto> | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  const isDraft = activeVersion.status === 'DRAFT';
  const isFrozen = activeVersion.status === 'FROZEN';
  const isSuperseded = activeVersion.status === 'SUPERSEDED';

  const parentVersion = activeVersion.parentVersionId
    ? versions.find((v) => v.id === activeVersion.parentVersionId)
    : null;

  const stageInheritanceSummary = useMemo(() => {
    if (!parentVersion) return null;
    return formatStageInheritanceSummary(
      activeVersion as unknown as ProtocolVersion,
      parentVersion as unknown as ProtocolVersion
    );
  }, [activeVersion, parentVersion]);

  const handleOpenDocsAmend = async (): Promise<void> => {
    setAmendMode('docs');
    setDiffChanges(null);
    if (onFetchDocsDiff) {
      setDiffLoading(true);
      const changes = await onFetchDocsDiff();
      setDiffChanges(changes);
      setDiffLoading(false);
    }
  };

  return (
    <>
      <section
        aria-label="Active protocol version controls"
        className={`${themeTokens.classes.surfaceCard} flex flex-wrap items-center justify-between gap-4`}
      >
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <label htmlFor="protocol-version-select" className="sr-only">
              Protocol version
            </label>
            <select
              id="protocol-version-select"
              value={activeVersion.id}
              onChange={(e) => {
                const next = versions.find((v) => v.id === e.target.value);
                if (next) onSelectVersion(next);
              }}
              className={`${themeTokens.classes.input} w-64 font-mono`}
            >
              {versions.map((v) => {
                const label = v.status === 'FROZEN' ? 'Frozen' : v.status === 'SUPERSEDED' ? 'Superseded' : 'Draft';
                return (
                  <option key={v.id} value={v.id}>
                    v{v.semver} ({label}) — #{v.versionNumber}
                  </option>
                );
              })}
            </select>
          </div>
          <StatusBadge
            status={isFrozen ? 'frozen' : isSuperseded ? 'needs_review' : 'draft'}
            label={`v${activeVersion.semver} ${isFrozen ? 'Frozen' : isSuperseded ? 'Superseded' : 'Draft'}`}
          />
          <div className="flex flex-col">
            <span className="text-xs uppercase tracking-wider text-[var(--text-secondary)]">
              Content SHA-256
            </span>
            <span data-testid="protocol-content-sha256" className={themeTokens.classes.monoText}>
              {activeVersion.contentSha256}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {isReadOnly ? (
            <StatusBadge status="frozen" label="Read-Only Archive" />
          ) : (
            <>
              {isDraft && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onSaveDraft}
                    className={themeTokens.classes.buttonSecondary}
                  >
                    Save draft
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmFreezeOpen(true)}
                    className={themeTokens.classes.buttonPrimary}
                  >
                    Freeze protocol
                  </button>
                  <button
                    type="button"
                    data-testid="discard-draft-button"
                    disabled={busy}
                    onClick={() => setConfirmDiscardOpen(true)}
                    className={themeTokens.classes.buttonDanger}
                  >
                    Discard draft
                  </button>
                </>
              )}
              {!isSuperseded && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setAmendMode('parent')}
                    className={themeTokens.classes.buttonSecondary}
                  >
                    New draft from this version
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleOpenDocsAmend()}
                    className={themeTokens.classes.buttonPrimary}
                  >
                    New draft from docs/ files
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={confirmFreezeOpen}
        title="Freeze protocol version"
        description={[
          `Freeze protocol version v${activeVersion.semver}? Once frozen, components are permanently locked and immutable.`,
          activeVersion.changeNote ? `Change note: "${activeVersion.changeNote}"` : '',
          stageInheritanceSummary ?? '',
          `Content SHA-256: ${activeVersion.contentSha256}. Further modifications will require creating a new amendment.`,
        ].filter(Boolean).join('\n\n')}
        confirmLabel="Freeze protocol"
        onConfirm={() => {
          setConfirmFreezeOpen(false);
          onFreezeConfirm();
        }}
        onCancel={() => setConfirmFreezeOpen(false)}
      />

      <DiscardDraftDialog
        open={confirmDiscardOpen}
        semver={activeVersion.semver}
        versionNumber={activeVersion.versionNumber}
        busy={busy}
        onConfirm={async (typedSemver, reason) => {
          const ok = await onDiscardDraft(typedSemver, reason);
          if (ok) {
            setConfirmDiscardOpen(false);
          }
          return ok;
        }}
        onCancel={() => setConfirmDiscardOpen(false)}
      />

      <ProtocolAmendDrawer
        amendMode={amendMode}
        activeVersion={activeVersion}
        busy={busy}
        diffChanges={diffChanges}
        diffLoading={diffLoading}
        onSubmit={onCreateAmendment}
        onClose={() => {
          setAmendMode(null);
          setDiffChanges(null);
        }}
      />
    </>
  );
}
