'use client';

import React, { useEffect, useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';

export interface DiscardDraftDialogProps {
  readonly open: boolean;
  readonly semver: string;
  readonly versionNumber: number;
  readonly busy: boolean;
  readonly onConfirm: (typedSemver: string, reason?: string) => Promise<boolean>;
  readonly onCancel: () => void;
}

export function DiscardDraftDialog({
  open,
  semver,
  versionNumber,
  busy,
  onConfirm,
  onCancel,
}: DiscardDraftDialogProps): React.ReactElement | null {
  const [typedSemver, setTypedSemver] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!open) {
      setTypedSemver('');
      setReason('');
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onCancel]);

  if (!open) {
    return null;
  }

  const matchesSemver = typedSemver.trim() === semver;

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!matchesSemver || busy) return;
    const ok = await onConfirm(typedSemver.trim(), reason.trim() || undefined);
    if (ok) {
      setTypedSemver('');
      setReason('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="discard-draft-title"
        aria-describedby="discard-draft-desc"
        data-testid="discard-draft-dialog"
        className="w-full max-w-[480px] bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded p-6 flex flex-col gap-4"
      >
        <h2 id="discard-draft-title" className="text-base font-semibold">
          Discard draft v{semver}
        </h2>
        <p
          id="discard-draft-desc"
          className="text-sm text-[var(--text-secondary)] readable-measure"
        >
          This permanently deletes draft{' '}
          <strong className="text-[var(--text-primary)]">
            v{semver} (#{versionNumber})
          </strong>
          . Frozen versions and recorded runs are unaffected. Type{' '}
          <code data-identifier="true" className="font-mono font-semibold text-[var(--text-primary)]">
            {semver}
          </code>{' '}
          below to confirm.
        </p>

        <div className="flex flex-col gap-1">
          <label htmlFor="discard-draft-confirm-input" className={themeTokens.classes.label}>
            Confirm version number
          </label>
          <input
            id="discard-draft-confirm-input"
            data-testid="discard-draft-confirm-input"
            type="text"
            autoFocus
            value={typedSemver}
            onChange={(e) => setTypedSemver(e.target.value)}
            placeholder={semver}
            className={`${themeTokens.classes.input} font-mono`}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="discard-draft-reason-input" className={themeTokens.classes.label}>
            Reason (optional)
          </label>
          <input
            id="discard-draft-reason-input"
            data-testid="discard-draft-reason-input"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Superseded by new draft from v1.4.0"
            className={themeTokens.classes.input}
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className={themeTokens.classes.buttonSecondary}
          >
            Cancel
          </button>
          <button
            type="submit"
            data-testid="discard-draft-confirm-button"
            disabled={!matchesSemver || busy}
            className={themeTokens.classes.buttonDanger}
          >
            Discard draft
          </button>
        </div>
      </form>
    </div>
  );
}
