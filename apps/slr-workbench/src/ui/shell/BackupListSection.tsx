'use client';

import React from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { BackupDto } from '@/ui/types';

export interface BackupListSectionProps {
  readonly backups: ReadonlyArray<BackupDto>;
  readonly busy: boolean;
  readonly onVerify: (backupId: string) => void;
  readonly onRequestRestore: (backup: BackupDto) => void;
  readonly onDelete?: (backupId: string) => void;
}

export function BackupListSection({
  backups,
  busy,
  onVerify,
  onRequestRestore,
  onDelete,
}: BackupListSectionProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">
        Available Backups ({backups.length})
      </h3>
      {backups.length === 0 ? (
        <p className="text-xs text-[var(--text-secondary)]">
          No backups taken yet. Backups are stored with SHA-256 integrity
          digests.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {backups.map((b) => (
            <li
              key={b.id}
              className="p-3 border border-[var(--border-default)] rounded bg-[var(--bg-subtle)] flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono font-semibold">
                  {formatEnumLabel(b.trigger)} · {b.createdAt}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onVerify(b.id)}
                    className={themeTokens.classes.buttonSecondary}
                  >
                    Verify
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRequestRestore(b)}
                    className={themeTokens.classes.buttonSecondary}
                  >
                    Restore
                  </button>
                  {onDelete && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onDelete(b.id)}
                      className={themeTokens.classes.buttonSecondary}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
              {b.notes && <p className="text-xs">{b.notes}</p>}
              <div className={themeTokens.classes.monoText} data-identifier="true">
                ID: {b.id} · SHA-256: {b.fileSha256.slice(0, 16)}… ·{' '}
                {(b.sizeBytes / 1024).toFixed(1)} KB
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
