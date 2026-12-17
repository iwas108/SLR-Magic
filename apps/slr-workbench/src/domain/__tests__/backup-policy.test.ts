import { describe, expect, it } from 'vitest';
import {
  evaluateAutomaticBackupPolicy,
  formatBackupFileName,
  isAutomaticBackupPolicy,
  isBackupTrigger,
  resolveAutomaticBackupPolicy,
  selectBackupsToPrune,
  shouldRunAutoMigrationBackup,
} from '@/domain/backup/backup-policy';

describe('Domain backup policy and retention', () => {
  it('validates triggers, policies, filenames, and auto-migration eligibility', () => {
    expect(isBackupTrigger('MANUAL')).toBe(true);
    expect(isBackupTrigger('INVALID')).toBe(false);
    expect(isAutomaticBackupPolicy('OFF')).toBe(true);
    expect(isAutomaticBackupPolicy('INVALID')).toBe(false);
    expect(resolveAutomaticBackupPolicy('ONCE_PER_DAY')).toBe('ONCE_PER_DAY');
    expect(resolveAutomaticBackupPolicy(null)).toBe('OFF');

    expect(
      formatBackupFileName('PRE_MIGRATION', '2026-10-17T10:20:30.400Z')
    ).toBe('slr-backup-pre_migration-2026-10-17T10-20-30-400Z.db');
    expect(() => formatBackupFileName('MANUAL', '   ')).toThrow(
      'cannot be empty'
    );

    expect(
      shouldRunAutoMigrationBackup({
        databaseExists: true,
        databaseSizeBytes: 4096,
        pendingMigrationsCount: 1,
        automaticBackups: 'EVERY_PRODUCTION_RUN',
      })
    ).toBe(true);
    expect(
      shouldRunAutoMigrationBackup({
        databaseExists: true,
        databaseSizeBytes: 4096,
        pendingMigrationsCount: 1,
        automaticBackups: 'OFF',
      })
    ).toBe(false);
    expect(
      shouldRunAutoMigrationBackup({
        databaseExists: true,
        databaseSizeBytes: 4096,
        pendingMigrationsCount: 1,
      })
    ).toBe(false);
    expect(
      shouldRunAutoMigrationBackup({
        databaseExists: false,
        databaseSizeBytes: 0,
        pendingMigrationsCount: 1,
        automaticBackups: 'EVERY_PRODUCTION_RUN',
      })
    ).toBe(false);
    expect(
      shouldRunAutoMigrationBackup({
        databaseExists: true,
        databaseSizeBytes: 4096,
        pendingMigrationsCount: 0,
        automaticBackups: 'EVERY_PRODUCTION_RUN',
      })
    ).toBe(false);
  });

  it('evaluates automatic backup policy and selects older backups to prune', () => {
    const nowMs = Date.parse('2026-11-24T12:00:00.000Z');
    expect(
      evaluateAutomaticBackupPolicy({
        policy: 'OFF',
        action: 'PRODUCTION_RUN',
        nowMs,
      })
    ).toEqual({ shouldBackup: false, reason: 'backup skipped by setting' });
    expect(
      evaluateAutomaticBackupPolicy({
        policy: 'EVERY_PRODUCTION_RUN',
        action: 'NON_PRODUCTION_RUN',
        nowMs,
      })
    ).toEqual({
      shouldBackup: false,
      reason: 'backup skipped for non-production run',
    });
    expect(
      evaluateAutomaticBackupPolicy({
        policy: 'ONCE_PER_DAY',
        action: 'PRODUCTION_RUN',
        nowMs,
        recentAutoBackupCreatedAt: '2026-11-24T10:00:00.000Z',
      })
    ).toEqual({ shouldBackup: false, reason: 'backup skipped by daily limit' });
    expect(
      evaluateAutomaticBackupPolicy({
        policy: 'ONCE_PER_DAY',
        action: 'PRODUCTION_RUN',
        nowMs,
        recentAutoBackupCreatedAt: '2026-11-23T10:00:00.000Z',
      })
    ).toEqual({ shouldBackup: true, reason: 'backup required' });
    expect(
      evaluateAutomaticBackupPolicy({
        policy: 'ONCE_PER_DAY',
        action: 'REMEDIATION_APPLY',
        nowMs,
        recentAutoBackupCreatedAt: 'not-a-date',
      })
    ).toEqual({ shouldBackup: true, reason: 'backup required' });

    const pruned = selectBackupsToPrune(
      [
        {
          id: 'b1',
          trigger: 'MANUAL',
          filePath: '/b1.db',
          fileSha256: 'a',
          sizeBytes: 1,
          includesPdfs: false,
          notes: '',
          createdAt: '2026-11-24T10:00:00.000Z',
        },
        {
          id: 'b2',
          trigger: 'MANUAL',
          filePath: '/b2.db',
          fileSha256: 'b',
          sizeBytes: 1,
          includesPdfs: false,
          notes: '',
          createdAt: '2026-11-24T10:00:00.000Z',
        },
        {
          id: 'b3',
          trigger: 'MANUAL',
          filePath: '/b3.db',
          fileSha256: 'c',
          sizeBytes: 1,
          includesPdfs: false,
          notes: '',
          createdAt: '2026-11-24T11:00:00.000Z',
        },
        {
          id: 'b4',
          trigger: 'MANUAL',
          filePath: '/b4.db',
          fileSha256: 'd',
          sizeBytes: 1,
          includesPdfs: false,
          notes: '',
          createdAt: '2026-11-24T12:00:00.000Z',
        },
      ],
      'MANUAL'
    );
    expect(pruned.map((b) => b.id)).toEqual(['b1']);
  });
});
