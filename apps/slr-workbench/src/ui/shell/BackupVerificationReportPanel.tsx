'use client';

import React from 'react';

export interface BackupVerificationResultDto {
  readonly backupId: string;
  readonly filePath: string;
  readonly createdAt: string;
  readonly trigger: string;
  readonly integrityOk: boolean;
  readonly migrationCountMatch: boolean;
  readonly immutableTablesMatch: boolean;
  readonly appliedMigrationsBackup: number;
  readonly appliedMigrationsLive: number;
  readonly tableCounts: Readonly<Record<string, { readonly backup: number; readonly live: number }>>;
  readonly verifiedAt: string;
}

export function BackupVerificationReportPanel({
  verification,
}: {
  readonly verification: BackupVerificationResultDto;
}): React.ReactElement {
  const entries = Object.entries(verification.tableCounts);
  return (
    <div
      role="region"
      aria-label="Backup verification report"
      className="p-3 rounded border border-default bg-subtle text-xs flex flex-col gap-2"
    >
      <h4 className="font-semibold text-primary">Verification Report</h4>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div>
          Integrity check:{' '}
          <strong
            className={
              verification.integrityOk
                ? 'text-[var(--status-include-fg)]'
                : 'text-[var(--status-exclude-fg)]'
            }
          >
            {verification.integrityOk ? 'OK' : 'FAIL'}
          </strong>
        </div>
        <div>
          Applied migrations: {verification.appliedMigrationsBackup} (live:{' '}
          {verification.appliedMigrationsLive})
        </div>
      </div>
      <div className="pt-1 border-t border-default space-y-1">
        <span className="font-medium text-muted">Table row counts (backup vs live):</span>
        <div
          data-identifier="true"
          className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs font-mono"
        >
          {entries.map(([table, counts]) => (
            <div key={table} className="flex justify-between">
              <span className="truncate pr-1 text-muted">{table}:</span>
              <span>
                {counts.backup} / {counts.live}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
