import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabaseHandle } from '@/infra/db/connection';
import { runMigrationsWithAutoBackup } from '@/infra/db/migrate';

describe('Pre-migration backup policy and deduplication', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-mig-backup-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('skips pre-migration backup when OFF (default)', async () => {
    const dbOff = path.join(tempDir, 'mig-off.db');
    const seedOff = new Database(dbOff);
    seedOff.exec('CREATE TABLE legacy_marker (id TEXT PRIMARY KEY);');
    seedOff.close();

    const handleOff = createDatabaseHandle(dbOff);
    try {
      const resOff = await runMigrationsWithAutoBackup(handleOff, {
        backupDir: path.join(tempDir, 'mig-off-backups'),
      });
      expect(resOff.preMigrationBackupPath).toBeNull();
      expect(fs.existsSync(path.join(tempDir, 'mig-off-backups'))).toBe(false);
    } finally {
      handleOff.sqlite.close();
    }
  });

  it('creates at most one pre-migration backup per migration batch under concurrent calls', async () => {
    const dbOn = path.join(tempDir, 'mig-on.db');
    const migOnBackupDir = path.join(tempDir, 'mig-on-backups');
    const seedOn = new Database(dbOn);
    seedOn.exec('CREATE TABLE legacy_marker (id TEXT PRIMARY KEY);');
    seedOn.close();

    const handleOn = createDatabaseHandle(dbOn);
    try {
      const results = await Promise.all([
        runMigrationsWithAutoBackup(handleOn, {
          backupDir: migOnBackupDir,
          automaticBackups: 'EVERY_PRODUCTION_RUN',
        }),
        runMigrationsWithAutoBackup(handleOn, {
          backupDir: migOnBackupDir,
          automaticBackups: 'EVERY_PRODUCTION_RUN',
        }),
        runMigrationsWithAutoBackup(handleOn, {
          backupDir: migOnBackupDir,
          automaticBackups: 'EVERY_PRODUCTION_RUN',
        }),
      ]);
      const createdBackups = results.filter(
        (r) => r.preMigrationBackupPath !== null
      );
      expect(createdBackups).toHaveLength(1);
      expect(fs.readdirSync(migOnBackupDir)).toHaveLength(1);
    } finally {
      handleOn.sqlite.close();
    }
  });
});
