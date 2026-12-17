'use client';

import React from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type { BackupDto } from '@/ui/types';

export interface BackupRestoreDialogProps {
  readonly pendingRestore: BackupDto;
  readonly activeProjectName?: string | null;
  readonly confirmProjectName: string;
  readonly busy: boolean;
  readonly onChangeConfirmProjectName: (value: string) => void;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

export function BackupRestoreDialog({
  pendingRestore,
  activeProjectName,
  confirmProjectName,
  busy,
  onChangeConfirmProjectName,
  onCancel,
  onConfirm,
}: BackupRestoreDialogProps): React.ReactElement {
  const requiredPhrase = activeProjectName?.trim() || 'RESTORE';
  const phraseMatches = confirmProjectName.trim() === requiredPhrase;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-[480px] bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded p-6 flex flex-col gap-4 shadow-lg">
        <h2 className="text-base font-semibold">Restore database backup</h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Replace current database contents with backup{' '}
          <strong className="font-mono text-xs">{pendingRestore.id}</strong> (
          {pendingRestore.createdAt})? All uncommitted data will be overwritten.
        </p>
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="restore-confirm-name"
            className="text-xs font-medium"
          >
            {activeProjectName?.trim()
              ? <>To confirm restore, type the active project name &ldquo;<strong>{requiredPhrase}</strong>&rdquo;:</>
              : <>To confirm restore, type &ldquo;<strong>RESTORE</strong>&rdquo;:</>}
          </label>
          <input
            id="restore-confirm-name"
            type="text"
            value={confirmProjectName}
            onChange={(e) => onChangeConfirmProjectName(e.target.value)}
            placeholder={requiredPhrase}
            className={themeTokens.classes.input}
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className={themeTokens.classes.buttonSecondary}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || !phraseMatches}
            onClick={onConfirm}
            className={`${themeTokens.classes.buttonPrimary} bg-[var(--status-error-border)] hover:opacity-90`}
          >
            Restore backup
          </button>
        </div>
      </div>
    </div>
  );
}
