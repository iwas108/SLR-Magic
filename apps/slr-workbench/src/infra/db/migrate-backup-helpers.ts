import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_AUTOMATIC_BACKUP_POLICY,
  formatBackupFileName,
  resolveAutomaticBackupPolicy,
  selectBackupsToPrune,
  type AutomaticBackupPolicy,
} from '@/domain/backup/backup-policy';
import { generateUlid } from '@/domain/shared/ulid';
import { SqliteBackupEngine, moveFileAtomically } from '../backup/backup-engine';
import { SqliteBackupRepository } from '../repositories/backup-repository';
import type { DatabaseHandle } from './connection';
import { appSettingsTable, auditEventsTable, backupsTable } from './schema';

export const LAST_PRE_MIGRATION_BATCH_KEY = 'system.lastPreMigrationBatchKey';
const LOCK_STALE_MS = 120_000;
const LOCK_WAIT_TIMEOUT_MS = 30_000;

const globalMigrationQueues = globalThis as unknown as {
  __slrMigrationQueues?: Map<string, Promise<unknown>>;
};

export async function runSerializedInProcess<T>(
  key: string,
  fn: () => Promise<T>
): Promise<T> {
  if (!globalMigrationQueues.__slrMigrationQueues) {
    globalMigrationQueues.__slrMigrationQueues = new Map();
  }
  const queues = globalMigrationQueues.__slrMigrationQueues;
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  queues.set(key, next);
  try {
    return await next;
  } finally {
    if (queues.get(key) === next) {
      queues.delete(key);
    }
  }
}

export async function withMigrationFileLock<T>(
  dbPath: string,
  fn: () => Promise<T>
): Promise<T> {
  if (dbPath === ':memory:') {
    return fn();
  }
  const lockPath = `${dbPath}.migrate.lock`;
  const startMs = Date.now();
  let acquired = false;

  while (!acquired) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      fs.writeSync(fd, `${process.pid}:${Date.now()}`);
      fs.closeSync(fd);
      acquired = true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw err;
      }
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - startMs > LOCK_WAIT_TIMEOUT_MS) {
        throw new Error(`Timed out waiting for migration lock: ${lockPath}`);
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  try {
    return await fn();
  } finally {
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // ignore unlock errors
    }
  }
}

export function readAutomaticBackupPolicyFromDb(
  handle: DatabaseHandle,
  override?: AutomaticBackupPolicy
): AutomaticBackupPolicy {
  if (override !== undefined) {
    return override;
  }
  try {
    const row = handle.sqlite
      .prepare("SELECT value_json FROM app_settings WHERE key = 'ui.settings'")
      .get() as { value_json?: string } | undefined;
    if (!row?.value_json) {
      return DEFAULT_AUTOMATIC_BACKUP_POLICY;
    }
    const parsed = JSON.parse(row.value_json) as { automaticBackups?: unknown };
    return resolveAutomaticBackupPolicy(parsed.automaticBackups);
  } catch {
    return DEFAULT_AUTOMATIC_BACKUP_POLICY;
  }
}

export function readLastPreMigrationBatchKey(handle: DatabaseHandle): string | null {
  try {
    const row = handle.sqlite
      .prepare('SELECT value_json FROM app_settings WHERE key = ?')
      .get(LAST_PRE_MIGRATION_BATCH_KEY) as { value_json?: string } | undefined;
    return row?.value_json ? (JSON.parse(row.value_json) as string) : null;
  } catch {
    return null;
  }
}

export function readLatestPreMigrationCreatedAt(handle: DatabaseHandle): string | null {
  try {
    const row = handle.sqlite
      .prepare(
        "SELECT created_at FROM backups WHERE trigger = 'PRE_MIGRATION' ORDER BY created_at DESC LIMIT 1"
      )
      .get() as { created_at?: string } | undefined;
    return row?.created_at ?? null;
  } catch {
    return null;
  }
}

export async function createAndVerifyPreMigrationSnapshot(
  handle: DatabaseHandle,
  backupDir: string
): Promise<{
  readonly filePath: string;
  readonly fileSha256: string;
  readonly sizeBytes: number;
  readonly createdAt: string;
  readonly verified: boolean;
}> {
  fs.mkdirSync(backupDir, { recursive: true });
  const nowIso = new Date().toISOString();
  const fileName = formatBackupFileName('PRE_MIGRATION', nowIso);
  const targetPath = path.join(backupDir, fileName);
  const tempPath = path.join(
    os.tmpdir(),
    `slr-premig-tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
  );

  try {
    await handle.sqlite.backup(tempPath, { progress: () => 100 });
    const bytes = fs.readFileSync(tempPath);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    moveFileAtomically(tempPath, targetPath);

    const engine = new SqliteBackupEngine(handle.sqlite, backupDir);
    const verification = await engine.verifyDatabaseBackupFile(targetPath);

    return {
      filePath: targetPath,
      fileSha256: sha256,
      sizeBytes: bytes.byteLength,
      createdAt: nowIso,
      verified: verification.ok && verification.integrityOk,
    };
  } finally {
    for (const candidate of [tempPath, `${tempPath}-wal`, `${tempPath}-shm`]) {
      try {
        if (fs.existsSync(candidate)) fs.unlinkSync(candidate);
      } catch {
        // ignore
      }
    }
  }
}

export async function recordAndPrunePreMigrationBackup(
  handle: DatabaseHandle,
  backupDir: string,
  meta: {
    readonly filePath: string;
    readonly fileSha256: string;
    readonly sizeBytes: number;
    readonly createdAt: string;
    readonly verified: boolean;
  },
  batchKey: string
): Promise<void> {
  const nowMs = Date.now();
  const backupId = generateUlid(nowMs, new Uint8Array(crypto.randomBytes(10)));
  handle.db
    .insert(backupsTable)
    .values({
      id: backupId,
      trigger: 'PRE_MIGRATION',
      filePath: meta.filePath,
      fileSha256: meta.fileSha256,
      sizeBytes: meta.sizeBytes,
      includesPdfs: 0,
      notes: 'Automatic backup before applying pending database migrations',
      createdAt: meta.createdAt,
    })
    .run();

  handle.db
    .insert(auditEventsTable)
    .values({
      id: generateUlid(nowMs, new Uint8Array(crypto.randomBytes(10))),
      projectId: null,
      eventType: 'BACKUP_CREATED',
      entityType: 'backup',
      entityId: backupId,
      payloadJson: JSON.stringify({
        trigger: 'PRE_MIGRATION',
        filePath: meta.filePath,
        fileSha256: meta.fileSha256,
        batchKey,
      }),
      createdAt: meta.createdAt,
    })
    .run();

  handle.db
    .insert(appSettingsTable)
    .values({
      key: LAST_PRE_MIGRATION_BATCH_KEY,
      valueJson: JSON.stringify(batchKey),
      updatedAt: meta.createdAt,
    })
    .onConflictDoUpdate({
      target: appSettingsTable.key,
      set: { valueJson: JSON.stringify(batchKey), updatedAt: meta.createdAt },
    })
    .run();

  if (!meta.verified) return;

  const repo = new SqliteBackupRepository(handle.db);
  const engine = new SqliteBackupEngine(handle.sqlite, backupDir);
  const toPrune = selectBackupsToPrune(repo.listAll(), 'PRE_MIGRATION');
  for (const old of toPrune) {
    await engine.deleteBackupFile(old.filePath);
    repo.deleteById(old.id);
    handle.db
      .insert(auditEventsTable)
      .values({
        id: generateUlid(nowMs, new Uint8Array(crypto.randomBytes(10))),
        projectId: null,
        eventType: 'BACKUP_DELETED',
        entityType: 'backup',
        entityId: old.id,
        payloadJson: JSON.stringify({
          trigger: old.trigger,
          filePath: old.filePath,
          reason: 'RETENTION_POLICY',
        }),
        createdAt: new Date().toISOString(),
      })
      .run();
  }
}
