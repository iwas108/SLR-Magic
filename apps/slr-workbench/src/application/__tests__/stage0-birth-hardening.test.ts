import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { createBackup, deleteBackup, restoreBackup } from '../use-cases/backup-use-cases';
import { getSystemStatus, updateSystemSettings } from '../use-cases/system-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { configureProjectHosting, getProjectHosting } from '../use-cases/hosting-and-sync-use-cases';
import { saveVaultSecret, setVaultPassword } from '../use-cases/vault-use-cases';
import { writeWorkerHeartbeat } from '@/worker';

describe('Stage 0: Birth, Backup, Vault, Settings & Hosting Hardening', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('snapshots and restores both slr.db and separate slr_texts.db, and deletes paired files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-stage0-backup-'));
    tempDirs.push(tmpDir);
    const c = await createContainer({
      dbPath: path.join(tmpDir, 'main.db'),
      textsDbPath: path.join(tmpDir, 'texts.db'),
      backupDir: path.join(tmpDir, 'backups'),
    });
    try {
      const proj = createProject(c, { name: 'Dual DB Test' });
      expect(proj.ok).toBe(true);
      if (!proj.ok) return;

      const recRes = createManualRecord(c, proj.value.id, {
        title: 'Paper One',
        authors: 'Doe, J.',
        year: '2025',
        doi: '10.1000/1',
        abstract: 'Abstract',
      });
      expect(recRes.ok).toBe(true);
      if (!recRes.ok || !recRes.value.recordId) return;
      const recId = recRes.value.recordId;

      c.fulltexts.insertFileTexts(proj.value.id, [
        {
          id: 'ft1',
          projectId: proj.value.id,
          fileId: 'file1',
          pageNumber: 1,
          textRaw: '[Page 1]\nHello world',
          textNorm: '[page 1] hello world',
          extractorVersion: 3,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ]);

      const bkp = await createBackup(c, { trigger: 'MANUAL', notes: 'dual db' });
      expect(bkp.ok).toBe(true);
      if (!bkp.ok) return;
      expect(fs.existsSync(`${bkp.value.filePath}.texts.db`)).toBe(true);

      c.fulltexts.deleteTextsByProject(proj.value.id);
      c.dbHandle.sqlite.prepare('DELETE FROM records WHERE id = ?').run(recId);
      expect(c.fulltexts.listFileTextsByFile(proj.value.id, 'file1')).toHaveLength(0);

      const res = await restoreBackup(c, { backupId: bkp.value.id });
      expect(res.ok).toBe(true);
      expect(c.fulltexts.listFileTextsByFile(proj.value.id, 'file1')).toHaveLength(1);
      const rec = c.dbHandle.sqlite.prepare('SELECT title FROM records WHERE id = ?').get(recId) as { title: string } | undefined;
      expect(rec?.title).toBe('Paper One');

      const del = await deleteBackup(c, bkp.value.id);
      expect(del.ok).toBe(true);
      expect(fs.existsSync(bkp.value.filePath)).toBe(false);
      expect(fs.existsSync(`${bkp.value.filePath}.texts.db`)).toBe(false);
    } finally {
      c.close();
    }
  });

  it('aborts restoreBackup when backup file SHA-256 on disk mismatches', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-stage0-tamper-'));
    tempDirs.push(tmpDir);
    const c = await createContainer({
      dbPath: path.join(tmpDir, 'main.db'),
      textsDbPath: path.join(tmpDir, 'texts.db'),
      backupDir: path.join(tmpDir, 'backups'),
    });
    try {
      const bkp = await createBackup(c, { trigger: 'MANUAL' });
      expect(bkp.ok).toBe(true);
      if (!bkp.ok) return;

      fs.appendFileSync(bkp.value.filePath, 'tampered');
      const res = await restoreBackup(c, { backupId: bkp.value.id });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain('SHA-256 mismatch');
      }
    } finally {
      c.close();
    }
  });

  it('clamps maxPdfSizeMb, tracks split-brain vault status, and persists hosting port', async () => {
    const c = await createContainer({ dbPath: ':memory:' });
    try {
      const updated = updateSystemSettings(c, { maxPdfSizeMb: 900, automaticBackups: 'ONCE_PER_DAY' });
      expect(updated.maxPdfSizeMb).toBe(500);
      expect(updated.automaticBackups).toBe('ONCE_PER_DAY');

      const setRes = setVaultPassword(c, { newPassword: 'password123' });
      expect(setRes.ok).toBe(true);
      saveVaultSecret(c, { key: 'GEMINI_API_KEY', value: 'gk-test-123' });
      writeWorkerHeartbeat(c, { pid: 99, startedAt: c.clock.nowIso() });
      c.vaultSession.clear();

      const status = getSystemStatus(c);
      expect(status.settings.maxPdfSizeMb).toBe(500);
      expect(status.vault.webUnlocked).toBe(false);
      expect(status.vault.workerUnlocked).toBe(true);

      const proj = createProject(c, { name: 'Hosting Test' });
      expect(proj.ok).toBe(true);
      if (!proj.ok) return;
      const saved = configureProjectHosting(c, {
        projectId: proj.value.id,
        mode: 'lan',
        port: 3456,
        lanWarningAcknowledged: true,
      });
      expect(saved.ok).toBe(true);
      const loaded = getProjectHosting(c, proj.value.id);
      expect(loaded.ok).toBe(true);
      if (loaded.ok) {
        expect(loaded.value.binding).toEqual({ mode: 'lan', host: '0.0.0.0', port: 3456 });
        expect(loaded.value.launchCommand).toContain('--hostname 0.0.0.0 --port 3456');
      }
    } finally {
      c.close();
    }
  });
});
