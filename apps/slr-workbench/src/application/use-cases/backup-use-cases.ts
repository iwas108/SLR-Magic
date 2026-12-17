import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  formatBackupFileName,
  type BackupRecord,
  type BackupTrigger,
} from '@/domain/backup/backup-policy';
import type { ValidationResult } from '@/domain/project/project';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AuditEventRepositoryPort,
  BackupEnginePort,
  BackupProgressInfo,
  BackupRepositoryPort,
  ClockPort,
} from '../ports';

export interface BackupUseCaseDeps {
  readonly clock: ClockPort;
  readonly backups: BackupRepositoryPort;
  readonly backupEngine: BackupEnginePort;
  readonly auditEvents: AuditEventRepositoryPort;
}

export function listBackups(deps: BackupUseCaseDeps): BackupRecord[] {
  return deps.backups.listAll();
}

export async function createBackup(
  deps: BackupUseCaseDeps,
  input: {
    readonly trigger: BackupTrigger;
    readonly notes?: string;
    readonly onProgress?: (progress: BackupProgressInfo) => void;
  }
): Promise<ValidationResult<BackupRecord>> {
  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const id = generateUlid(nowMs, deps.clock.randomBytes(10));
  const fileName = formatBackupFileName(input.trigger, nowIso);

  const fileMeta = await deps.backupEngine.createDatabaseBackupFile(
    fileName,
    input.onProgress
  );
  const record: BackupRecord = {
    id,
    trigger: input.trigger,
    filePath: fileMeta.filePath,
    fileSha256: fileMeta.fileSha256,
    sizeBytes: fileMeta.sizeBytes,
    includesPdfs: false,
    notes: (input.notes ?? '').trim(),
    createdAt: nowIso,
  };

  deps.backups.insert(record);
  deps.auditEvents.insertGlobal({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'BACKUP_CREATED',
    entityType: 'backup',
    entityId: record.id,
    payloadJson: JSON.stringify({
      trigger: record.trigger,
      filePath: record.filePath,
      fileSha256: record.fileSha256,
      sizeBytes: record.sizeBytes,
    }),
    createdAt: nowIso,
  });

  return { ok: true, value: record };
}

export async function restoreBackup(
  deps: BackupUseCaseDeps,
  input: { readonly backupId: string }
): Promise<
  ValidationResult<{
    readonly restoredBackupId: string;
    readonly filePath: string;
  }>
> {
  const existing = deps.backups.findById(input.backupId);
  if (!existing) {
    return {
      ok: false,
      error: `Backup not found (id: ${input.backupId}). Check the backup list and try again.`,
    };
  }

  if (fs.existsSync(existing.filePath)) {
    const actualSha = crypto
      .createHash('sha256')
      .update(fs.readFileSync(existing.filePath))
      .digest('hex');
    if (actualSha !== existing.fileSha256) {
      return {
        ok: false,
        error: `Backup integrity SHA-256 mismatch (expected ${existing.fileSha256.slice(0, 12)}…, got ${actualSha.slice(0, 12)}…). Restore aborted.`,
      };
    }
  }

  await deps.backupEngine.restoreDatabaseFromFile(existing.filePath);

  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  // Ensure the backup record itself and the restore audit event are present in the restored DB
  if (!deps.backups.findById(existing.id)) {
    deps.backups.insert(existing);
  }
  deps.auditEvents.insertGlobal({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'BACKUP_RESTORED',
    entityType: 'backup',
    entityId: existing.id,
    payloadJson: JSON.stringify({
      restoredFromPath: existing.filePath,
      fileSha256: existing.fileSha256,
    }),
    createdAt: nowIso,
  });

  return {
    ok: true,
    value: {
      restoredBackupId: existing.id,
      filePath: existing.filePath,
    },
  };
}

export async function deleteBackup(
  deps: BackupUseCaseDeps,
  backupId: string
): Promise<ValidationResult<{ readonly deletedBackupId: string }>> {
  const existing = deps.backups.findById(backupId);
  if (!existing) {
    return { ok: false, error: `Backup not found (id: ${backupId}).` };
  }
  await deps.backupEngine.deleteBackupFile(existing.filePath);
  deps.backups.deleteById(existing.id);
  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  deps.auditEvents.insertGlobal({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'BACKUP_DELETED',
    entityType: 'backup',
    entityId: existing.id,
    payloadJson: JSON.stringify({
      trigger: existing.trigger,
      filePath: existing.filePath,
      reason: 'MANUAL_DELETE',
    }),
    createdAt: nowIso,
  });
  return { ok: true, value: { deletedBackupId: existing.id } };
}

export interface BackupVerificationReport {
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

export async function verifyBackup(
  deps: BackupUseCaseDeps,
  backupId: string
): Promise<ValidationResult<BackupVerificationReport>> {
  const existing = deps.backups.findById(backupId);
  if (!existing) {
    return { ok: false, error: `Backup not found (id: ${backupId}).` };
  }

  const result = await deps.backupEngine.verifyDatabaseBackupFile(existing.filePath);
  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();

  deps.auditEvents.insertGlobal({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: result.ok ? 'BACKUP_VERIFIED' : 'BACKUP_VERIFY_FAILED',
    entityType: 'backup',
    entityId: existing.id,
    payloadJson: JSON.stringify({
      integrityOk: result.integrityOk,
      migrationCountMatch: result.migrationCountMatch,
      immutableTablesMatch: result.immutableTablesMatch,
      appliedMigrationsBackup: result.appliedMigrationsBackup,
      appliedMigrationsLive: result.appliedMigrationsLive,
      tableCounts: result.tableCounts,
      error: result.error ?? null,
    }),
    createdAt: nowIso,
  });

  if (!result.ok) {
    return {
      ok: false,
      error: result.error ?? 'Backup verification failed (integrity check failed).',
    };
  }

  return {
    ok: true,
    value: {
      backupId: existing.id,
      filePath: existing.filePath,
      createdAt: existing.createdAt,
      trigger: existing.trigger,
      integrityOk: result.integrityOk,
      migrationCountMatch: result.migrationCountMatch,
      immutableTablesMatch: result.immutableTablesMatch,
      appliedMigrationsBackup: result.appliedMigrationsBackup,
      appliedMigrationsLive: result.appliedMigrationsLive,
      tableCounts: result.tableCounts,
      verifiedAt: nowIso,
    },
  };
}

export async function verifyLatestBackup(
  deps: BackupUseCaseDeps
): Promise<ValidationResult<BackupVerificationReport>> {
  const all = deps.backups.listAll();
  if (all.length === 0) {
    return { ok: false, error: 'No backups exist to verify.' };
  }
  const latest = all[0]!;
  return verifyBackup(deps, latest.id);
}

export {
  applyBackupRetention,
  createAndVerifyBackup,
  findRecentAutoBackupCreatedAt,
  getAutomaticBackupPolicySetting,
  logBackupSkipped,
  maybeCreatePreRunBackup,
} from './backup-retention-use-cases';
