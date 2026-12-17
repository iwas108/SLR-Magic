import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import BetterSqlite from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createBackup, verifyBackup, verifyLatestBackup } from '../use-cases/backup-use-cases';

function snapshotDirectory(dirPath: string): Map<string, { sha256: string; bytes: Buffer }> {
  const entries = fs.readdirSync(dirPath).sort();
  const map = new Map<string, { sha256: string; bytes: Buffer }>();
  for (const name of entries) {
    const fullPath = path.join(dirPath, name);
    const bytes = fs.readFileSync(fullPath);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    map.set(name, { sha256, bytes });
  }
  return map;
}

describe('M5.6.1 A1: Backup verification leaves backup folder byte-for-byte unchanged', () => {
  let tempDir: string;
  let backupDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m561-backup-'));
    backupDir = path.join(tempDir, 'backups');
    container = await createContainer({
      dbPath: path.join(tempDir, 'live.db'),
      backupDir,
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('leaves the backup folder with the exact same files, same SHA-256, same bytes, and no -wal/-shm sidecars', async () => {
    const projRes = createProject(container, {
      name: 'Backup Verification Integrity Project',
      description: 'M5.6.1 A1 verification test',
    });
    expect(projRes.ok).toBe(true);

    const created = await createBackup(container, {
      trigger: 'MANUAL',
      notes: 'Immutable backup test',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const beforeSnapshot = snapshotDirectory(backupDir);
    expect(beforeSnapshot.size).toBe(1);
    const backupFileName = path.basename(created.value.filePath);
    expect(beforeSnapshot.get(backupFileName)?.sha256).toBe(created.value.fileSha256);

    const verified = await verifyLatestBackup(container);
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.value.integrityOk).toBe(true);
      expect(verified.value.migrationCountMatch).toBe(true);
      expect(verified.value.immutableTablesMatch).toBe(true);
    }

    const afterSnapshot = snapshotDirectory(backupDir);
    expect(Array.from(afterSnapshot.keys())).toEqual(Array.from(beforeSnapshot.keys()));
    for (const [name, beforeFile] of beforeSnapshot.entries()) {
      expect(name.endsWith('-wal')).toBe(false);
      expect(name.endsWith('-shm')).toBe(false);
      const afterFile = afterSnapshot.get(name);
      expect(afterFile).toBeDefined();
      expect(afterFile?.sha256).toBe(beforeFile.sha256);
      expect(afterFile?.bytes.equals(beforeFile.bytes)).toBe(true);
    }
  });

  it('does not touch or create sidecar files in backupDir even when backup file has WAL header flags', async () => {
    const created = await createBackup(container, {
      trigger: 'MANUAL',
      notes: 'WAL header backup test',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // Prepare a WAL-marked backup file and remove any sidecars before freezing its bytes
    const prepDb = new BetterSqlite(created.value.filePath);
    prepDb.pragma('journal_mode = WAL');
    prepDb.close();
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = `${created.value.filePath}${suffix}`;
      if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
    }

    const beforeSnapshot = snapshotDirectory(backupDir);
    expect(beforeSnapshot.size).toBe(1);

    const verified = await verifyBackup(container, created.value.id);
    expect(verified.ok).toBe(true);

    const afterSnapshot = snapshotDirectory(backupDir);
    expect(Array.from(afterSnapshot.keys())).toEqual(Array.from(beforeSnapshot.keys()));
    for (const [name, beforeFile] of beforeSnapshot.entries()) {
      expect(name.endsWith('-wal')).toBe(false);
      expect(name.endsWith('-shm')).toBe(false);
      const afterFile = afterSnapshot.get(name);
      expect(afterFile?.sha256).toBe(beforeFile.sha256);
      expect(afterFile?.bytes.equals(beforeFile.bytes)).toBe(true);
    }
  });
});
