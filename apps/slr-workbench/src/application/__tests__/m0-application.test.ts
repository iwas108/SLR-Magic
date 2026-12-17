import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createDatabaseHandle } from '@/infra/db/connection';
import { runMigrationsWithAutoBackup } from '@/infra/db/migrate';
import {
  createProject,
  deleteProject,
  listProjects,
  renameProject,
} from '../use-cases/project-use-cases';
import {
  getVaultStatus,
  lockVault,
  saveVaultSecret,
  setVaultPassword,
  unlockVault,
} from '../use-cases/vault-use-cases';
import {
  createBackup,
  listBackups,
  restoreBackup,
} from '../use-cases/backup-use-cases';
import {
  getSystemStatus,
  updateSystemSettings,
} from '../use-cases/system-use-cases';
import { writeWorkerHeartbeat } from '@/worker';

describe('M0 application use cases and SQLite migrations', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-v2-m0-test-'));
    container = await createContainer({
      dbPath: ':memory:',
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('creates, renames, lists, and deletes projects with cascade delete on project-scoped audit_events', () => {
    expect(listProjects(container)).toEqual([]);

    const invalidCreate = createProject(container, { name: '   ' });
    expect(invalidCreate.ok).toBe(false);

    const created = createProject(container, {
      name: 'Edge Digital Twins in Agriculture',
      description: 'Systematic review protocol v2',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const projectId = created.value.id;
    expect(listProjects(container)).toHaveLength(1);
    expect(container.auditEvents.listByProject(projectId)).toHaveLength(1);

    const renamed = renameProject(container, {
      projectId,
      name: 'Edge Digital Twins SLR (2026)',
      description: 'Updated protocol note',
    });
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;
    expect(renamed.value.name).toBe('Edge Digital Twins SLR (2026)');
    expect(container.auditEvents.listByProject(projectId)).toHaveLength(2);

    const missingRename = renameProject(container, {
      projectId: '01J00000000000000000000000',
      name: 'Missing',
    });
    expect(missingRename.ok).toBe(false);

    const renameValidationFail = renameProject(container, {
      projectId,
      name: '   ',
    });
    expect(renameValidationFail.ok).toBe(false);

    // Delete project -> verify cascade deletion of project-scoped audit_events
    const deleted = deleteProject(container, { projectId });
    expect(deleted).toEqual({ ok: true, value: { deletedId: projectId } });
    expect(listProjects(container)).toEqual([]);
    expect(container.auditEvents.listByProject(projectId)).toEqual([]);

    // Global audit event for PROJECT_DELETED remains
    const globalEvents = container.auditEvents.listGlobal();
    expect(globalEvents.some((e) => e.eventType === 'PROJECT_DELETED')).toBe(
      true
    );

    const missingDelete = deleteProject(container, { projectId });
    expect(missingDelete.ok).toBe(false);
  });

  it('initializes AES-256-GCM vault, masks secrets, rotates password, and rejects bad passwords', () => {
    const initialStatus = getVaultStatus(container);
    expect(initialStatus.initialized).toBe(false);
    expect(initialStatus.unlocked).toBe(false);

    const unlockBeforeInit = unlockVault(container, {
      password: 'valid-password-123',
    });
    expect(unlockBeforeInit.ok).toBe(false);

    const saveBeforeInit = saveVaultSecret(container, {
      key: 'GEMINI_API_KEY',
      value: 'AIzaSyTestKey123456',
    });
    expect(saveBeforeInit.ok).toBe(false);

    const shortPwd = setVaultPassword(container, { newPassword: 'short' });
    expect(shortPwd.ok).toBe(false);

    const initialized = setVaultPassword(container, {
      newPassword: 'researcher-master-password',
    });
    expect(initialized.ok).toBe(true);
    if (!initialized.ok) return;
    expect(initialized.value.initialized).toBe(true);
    expect(initialized.value.unlocked).toBe(true);

    // Save secret while unlocked
    const savedKey = saveVaultSecret(container, {
      key: 'GEMINI_API_KEY',
      value: 'AIzaSyTestKey987654321',
    });
    expect(savedKey.ok).toBe(true);
    if (!savedKey.ok) return;
    expect(savedKey.value.secrets.GEMINI_API_KEY).toEqual({
      configured: true,
      maskedPreview: '••••••••4321',
    });

    // Ensure raw secret is never stored in plaintext in the DB row
    const rawRow = container.vaultRepo.getRow();
    expect(rawRow).not.toBeNull();
    expect(JSON.stringify(rawRow)).not.toContain('AIzaSyTestKey987654321');
    expect(JSON.stringify(rawRow)).not.toContain('researcher-master-password');

    // Lock vault
    const lockedStatus = lockVault(container);
    expect(lockedStatus.unlocked).toBe(false);
    expect(lockedStatus.secrets.GEMINI_API_KEY.configured).toBe(false);

    // Saving while locked without password fails
    const saveWhileLocked = saveVaultSecret(container, {
      key: 'UNPAYWALL_EMAIL',
      value: 'researcher@example.edu',
    });
    expect(saveWhileLocked.ok).toBe(false);

    // Saving while locked with wrong explicit password fails
    const saveBadExplicitPwd = saveVaultSecret(container, {
      key: 'UNPAYWALL_EMAIL',
      value: 'researcher@example.edu',
      password: 'wrong-password-123',
    });
    expect(saveBadExplicitPwd.ok).toBe(false);

    // Wrong password fails to unlock
    const badUnlock = unlockVault(container, { password: 'wrong-password-123' });
    expect(badUnlock.ok).toBe(false);

    // Wrong current password fails to rotate password
    const badRotate = setVaultPassword(container, {
      currentPassword: 'wrong-password-123',
      newPassword: 'new-master-password-456',
    });
    expect(badRotate.ok).toBe(false);

    // Unlock and rotate using session password (no currentPassword passed)
    unlockVault(container, { password: 'researcher-master-password' });
    const rotated = setVaultPassword(container, {
      newPassword: 'new-master-password-456',
    });
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    expect(rotated.value.secrets.GEMINI_API_KEY.maskedPreview).toBe(
      '••••••••4321'
    );
  });

  it('creates manual database backups and restores database state', async () => {
    const p1 = createProject(container, {
      name: 'Project Before Backup',
      description: 'Will be restored',
    });
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;

    const backupRes = await createBackup(container, {
      trigger: 'MANUAL',
    });
    expect(backupRes.ok).toBe(true);
    if (!backupRes.ok) return;
    expect(fs.existsSync(backupRes.value.filePath)).toBe(true);
    expect(backupRes.value.fileSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(listBackups(container)).toHaveLength(1);

    // Mutate DB after backup: delete p1 and create p2
    deleteProject(container, { projectId: p1.value.id });
    createProject(container, { name: 'Ephemeral Project After Backup' });
    expect(listProjects(container).map((p) => p.name)).toEqual([
      'Ephemeral Project After Backup',
    ]);

    // Missing backup ID returns error
    const missingRestore = await restoreBackup(container, {
      backupId: 'non-existent-id',
    });
    expect(missingRestore.ok).toBe(false);

    // Restore from backup
    const restored = await restoreBackup(container, {
      backupId: backupRes.value.id,
    });
    expect(restored.ok).toBe(true);

    const projectsAfterRestore = listProjects(container);
    expect(projectsAfterRestore).toHaveLength(1);
    expect(projectsAfterRestore[0]?.id).toBe(p1.value.id);
    expect(projectsAfterRestore[0]?.name).toBe('Project Before Backup');
  });

  it('performs automatic PRE_MIGRATION backup when pending migrations exist on a non-empty DB', async () => {
    const dbFile = path.join(tempDir, 'auto-backup.db');
    const backupDir = path.join(tempDir, 'auto-backups');

    // Create a non-empty SQLite database with a pre-existing user table and no __drizzle_migrations table yet
    const seedSqlite = new Database(dbFile);
    seedSqlite.exec('CREATE TABLE legacy_marker (id TEXT PRIMARY KEY);');
    seedSqlite.close();

    const handle = createDatabaseHandle(dbFile);
    try {
      const result = await runMigrationsWithAutoBackup(handle, {
        backupDir,
        automaticBackups: 'EVERY_PRODUCTION_RUN',
      });
      expect(result.preMigrationBackupPath).not.toBeNull();
      expect(
        result.preMigrationBackupPath &&
          fs.existsSync(result.preMigrationBackupPath)
      ).toBe(true);
    } finally {
      handle.sqlite.close();
    }
  });

  it('reports system status, worker heartbeat liveness, and persists app settings', () => {
    const initial = getSystemStatus(container);
    expect(initial.worker.state).toBe('OFFLINE');
    expect(initial.settings.theme).toBe('light');
    expect(initial.settings.pdfishEnabled).toBe(false);

    writeWorkerHeartbeat(container, {
      pid: 9999,
      startedAt: container.clock.nowIso(),
      status: 'IDLE',
    });

    const updatedSettings = updateSystemSettings(container, {
      theme: 'dark',
      unpaywallEnabled: true,
      unpaywallEmail: 'researcher@university.org',
    });
    expect(updatedSettings).toEqual({
      theme: 'dark',
      unpaywallEnabled: true,
      unpaywallEmail: 'researcher@university.org',
      pdfishEnabled: false,
      pdfishBaseUrl: 'http://localhost:5000',
      automaticBackups: 'OFF',
      maxPdfSizeMb: 50,
    });

    const partialUpdate = updateSystemSettings(container, {
      theme: 'light',
    });
    expect(partialUpdate.unpaywallEmail).toBe('researcher@university.org');

    const afterBeat = getSystemStatus(container);
    expect(afterBeat.worker.online).toBe(true);
    expect(afterBeat.worker.state).toBe('ONLINE');
    expect(afterBeat.worker.pid).toBe(9999);
    expect(afterBeat.settings.theme).toBe('light');
    expect(afterBeat.settings.pdfishEnabled).toBe(false);
  });
});
