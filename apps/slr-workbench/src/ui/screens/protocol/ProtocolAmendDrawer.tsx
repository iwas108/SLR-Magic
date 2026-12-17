'use client';

import React, { useState } from 'react';
import { Drawer } from '@/ui/primitives/Drawer';
import { themeTokens } from '@/ui/theme/tokens';
import type { ProtocolVersionUiDto } from '@/ui/types';
import type { ProtocolDiffChangeDto } from './ProtocolVersionBar';

export interface ProtocolAmendDrawerProps {
  readonly amendMode: 'parent' | 'docs' | null;
  readonly activeVersion: ProtocolVersionUiDto;
  readonly busy: boolean;
  readonly diffChanges: ReadonlyArray<ProtocolDiffChangeDto> | null;
  readonly diffLoading: boolean;
  readonly onSubmit: (input: {
    readonly bumpKind: 'minor' | 'patch' | 'major';
    readonly changeNote: string;
    readonly source: 'parent' | 'docs';
  }) => Promise<boolean>;
  readonly onClose: () => void;
}

export function ProtocolAmendDrawer({
  amendMode,
  activeVersion,
  busy,
  diffChanges,
  diffLoading,
  onSubmit,
  onClose,
}: ProtocolAmendDrawerProps): React.ReactElement {
  const [amendBumpKind, setAmendBumpKind] = useState<'minor' | 'patch' | 'major'>('minor');
  const [amendNote, setAmendNote] = useState('');
  const isDraft = activeVersion.status === 'DRAFT';
  const isFrozen = activeVersion.status === 'FROZEN';

  const handleAmendSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const ok = await onSubmit({
      bumpKind: amendBumpKind,
      changeNote: amendNote,
      source: amendMode === 'docs' ? 'docs' : 'parent',
    });
    if (ok) {
      setAmendNote('');
      onClose();
    }
  };

  return (
    <Drawer
      open={amendMode !== null}
      title={amendMode === 'docs' ? 'New draft from docs/ files' : 'New draft from this version'}
      onClose={onClose}
    >
      <form onSubmit={handleAmendSubmit} className="flex flex-col gap-4">
        {amendMode === 'docs' && (
          <div className="p-3 rounded border border-default bg-subtle space-y-2">
            <span className="text-xs font-semibold text-primary block">
              Diff against current parent (v{activeVersion.semver} #{activeVersion.versionNumber}):
            </span>
            {diffLoading ? (
              <p className="text-xs text-[var(--text-secondary)] italic">Computing differences...</p>
            ) : diffChanges && diffChanges.length > 0 ? (
              <ul className="text-xs space-y-1 max-h-48 overflow-y-auto font-mono">
                {diffChanges.map((ch, idx) => (
                  <li key={idx} className="text-primary">
                    <span className="font-semibold uppercase text-xs text-[var(--text-secondary)]">[{ch.section}]</span> {ch.summary}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">No differences. Content matches docs/ files exactly.</p>
            )}
          </div>
        )}

        {isDraft && (
          <div className="p-2.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-default)] text-xs text-secondary">
            Parent draft #{activeVersion.versionNumber} will be marked as <strong className="text-primary">SUPERSEDED</strong>.
            Version semver remains <strong className="text-primary">v{activeVersion.semver}</strong> (#{activeVersion.versionNumber + 1}).
          </div>
        )}

        {isFrozen && (
          <div>
            <label htmlFor="amend-bump-kind" className={themeTokens.classes.label}>
              Semver increment
            </label>
            <select
              id="amend-bump-kind"
              value={amendBumpKind}
              onChange={(e) => setAmendBumpKind(e.target.value as 'minor' | 'patch' | 'major')}
              className={themeTokens.classes.input}
            >
              <option value="minor">Minor (e.g. 1.0.0 -&gt; 1.1.0)</option>
              <option value="patch">Patch (e.g. 1.0.0 -&gt; 1.0.1)</option>
              <option value="major">Major (e.g. 1.0.0 -&gt; 2.0.0)</option>
            </select>
          </div>
        )}

        <div>
          <label htmlFor="amend-change-note" className={themeTokens.classes.label}>
            Change note (required)
          </label>
          <textarea
            id="amend-change-note"
            rows={3}
            required
            value={amendNote}
            onChange={(e) => setAmendNote(e.target.value)}
            className={themeTokens.classes.input}
            placeholder={amendMode === 'docs' ? 'Describe changes loaded from docs/ files...' : 'Describe why a new draft is being created...'}
          />
        </div>

        <div className="flex items-center gap-3">
          <button type="submit" disabled={busy} className={themeTokens.classes.buttonPrimary}>
            {amendMode === 'docs' ? 'Create draft from docs/' : 'Create draft from this version'}
          </button>
          <button type="button" onClick={onClose} className={themeTokens.classes.buttonSecondary}>
            Cancel
          </button>
        </div>
      </form>
    </Drawer>
  );
}
