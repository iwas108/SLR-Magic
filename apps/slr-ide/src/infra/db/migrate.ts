import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import {
  evaluateAutomaticBackupPolicy,
  shouldRunAutoMigrationBackup,
  type AutomaticBackupPolicy,
} from '@/domain/backup/backup-policy';
import { generateUlid } from '@/domain/shared/ulid';
import type { DatabaseHandle } from './connection';
import {
  createAndVerifyPreMigrationSnapshot,
  readAutomaticBackupPolicyFromDb,
  readLastPreMigrationBatchKey,
  readLatestPreMigrationCreatedAt,
  recordAndPrunePreMigrationBackup,
  runSerializedInProcess,
  withMigrationFileLock,
} from './migrate-backup-helpers';
import { auditEventsTable } from './schema';
import { getBackupRoot, getIdeRoot } from '../paths/workspace-paths';

export interface MigrationResult {
  readonly preMigrationBackupPath: string | null;
  readonly migrationsFolder: string;
  readonly deferredPendingCount?: number;
}

function getPendingMigrationInfo(
  handle: DatabaseHandle,
  migrationsFolder: string
): { readonly pendingCount: number; readonly batchKey: string } {
  const journalPath = path.join(migrationsFolder, 'meta', '_journal.json');
  if (!fs.existsSync(journalPath)) {
    return { pendingCount: 0, batchKey: '' };
  }
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf-8')) as {
    entries?: Array<{ tag: string }>;
  };
  const entries = journal.entries ?? [];

  const tableExists = handle.sqlite
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'"
    )
    .get() as { name: string } | undefined;

  const appliedCount = tableExists
    ? (
        handle.sqlite
          .prepare('SELECT COUNT(*) as count FROM __drizzle_migrations')
          .get() as { count: number }
      ).count
    : 0;

  const pendingEntries = entries.slice(appliedCount);
  const pendingCount = Math.max(0, pendingEntries.length);
  const batchKey = pendingEntries.map((e) => e.tag).join('|');
  return { pendingCount, batchKey };
}

export async function runMigrationsWithAutoBackup(
  handle: DatabaseHandle,
  options?: {
    readonly migrationsFolder?: string;
    readonly backupDir?: string;
    readonly isHotReloadRebuild?: boolean;
    readonly automaticBackups?: AutomaticBackupPolicy;
  }
): Promise<MigrationResult> {
  return runSerializedInProcess(handle.dbPath, () =>
    withMigrationFileLock(handle.dbPath, async () => {
      const migrationsFolder =
        options?.migrationsFolder ?? path.resolve(getIdeRoot(), 'drizzle');
      const backupDir =
        options?.backupDir ?? getBackupRoot();

      const { pendingCount, batchKey } = getPendingMigrationInfo(
        handle,
        migrationsFolder
      );
      if (pendingCount === 0) {
        return { preMigrationBackupPath: null, migrationsFolder };
      }

      if (options?.isHotReloadRebuild) {
        let runningRuns = 0;
        try {
          const row = handle.sqlite
            .prepare("SELECT COUNT(*) as count FROM runs WHERE status = 'RUNNING'")
            .get() as { count: number } | undefined;
          runningRuns = row?.count ?? 0;
        } catch {
          // ignore if runs table doesn't exist
        }
        if (runningRuns > 0) {
          return {
            preMigrationBackupPath: null,
            migrationsFolder,
            deferredPendingCount: pendingCount,
          };
        }
      }

      const isMemory = handle.dbPath === ':memory:';
      const dbExists = !isMemory && fs.existsSync(handle.dbPath);
      const dbSize = dbExists ? fs.statSync(handle.dbPath).size : 0;
      const userTablesCount = (
        handle.sqlite
          .prepare(
            "SELECT COUNT(*) as count FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
          )
          .get() as { count: number }
      ).count;

      const policy = readAutomaticBackupPolicyFromDb(
        handle,
        options?.automaticBackups
      );
      const lastBatchKey = readLastPreMigrationBatchKey(handle);
      const alreadyBackedUpBatch =
        batchKey.length > 0 && lastBatchKey === batchKey;

      const dailyCheck = evaluateAutomaticBackupPolicy({
        policy,
        action: 'PRODUCTION_RUN',
        nowMs: Date.now(),
        recentAutoBackupCreatedAt: readLatestPreMigrationCreatedAt(handle),
      });

      const needsBackup =
        !alreadyBackedUpBatch &&
        dailyCheck.shouldBackup &&
        shouldRunAutoMigrationBackup({
          databaseExists: dbExists && userTablesCount > 0,
          databaseSizeBytes: dbSize,
          pendingMigrationsCount: pendingCount,
          automaticBackups: policy,
        });

      const preMigrationBackupMeta = needsBackup
        ? await createAndVerifyPreMigrationSnapshot(handle, backupDir)
        : null;

      migrate(handle.db, { migrationsFolder });

      if (preMigrationBackupMeta) {
        await recordAndPrunePreMigrationBackup(
          handle,
          backupDir,
          preMigrationBackupMeta,
          batchKey
        );
      } else if (dbExists && userTablesCount > 0 && policy === 'OFF') {
        handle.db
          .insert(auditEventsTable)
          .values({
            id: generateUlid(
              Date.now(),
              new Uint8Array(crypto.randomBytes(10))
            ),
            projectId: null,
            eventType: 'BACKUP_SKIPPED',
            entityType: 'backup',
            entityId: 'PRE_MIGRATION',
            payloadJson: JSON.stringify({
              trigger: 'PRE_MIGRATION',
              reason: 'backup skipped by setting',
              policy,
              batchKey,
            }),
            createdAt: new Date().toISOString(),
          })
          .run();
      }

      return {
        preMigrationBackupPath: preMigrationBackupMeta?.filePath ?? null,
        migrationsFolder,
      };
    })
  );
}
