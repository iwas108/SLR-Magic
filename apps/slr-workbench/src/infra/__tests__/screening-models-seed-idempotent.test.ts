import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createDatabaseHandle } from '@/infra/db/connection';
import { runMigrationsWithAutoBackup } from '@/infra/db/migrate';
import { ScreeningModelsRepository } from '@/infra/repositories/screening-models-repository';

describe('ScreeningModelsRepository seedDefaultModelDataIfEmpty idempotency', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('allows repeated repository construction on the same migrated database without unique constraint errors', async () => {
    const dbHandle = createDatabaseHandle(':memory:');
    try {
      await runMigrationsWithAutoBackup(dbHandle);

      const first = new ScreeningModelsRepository(dbHandle.db);
      const second = new ScreeningModelsRepository(dbHandle.db);
      const third = new ScreeningModelsRepository(dbHandle.db);

      expect(first.listModelSpecVersions('gemini-3.8-flash').map((s) => s.version)).toEqual([2, 1]);
      expect(second.listModelSpecVersions('gemini-4-argon').map((s) => s.version)).toEqual([1]);
      expect(third.listModelSpecVersions('gemini-3.8-flash').map((s) => s.version)).toEqual([2, 1]);
      expect(third.listAllModelSpecs().length).toBe(first.listAllModelSpecs().length);
    } finally {
      dbHandle.sqlite.close();
    }
  });

  it('remains idempotent across separate connections to the same file-backed database', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-model-seed-'));
    tempDirs.push(tmpDir);
    const dbPath = path.join(tmpDir, 'test-models.db');
    const textsDbPath = path.join(tmpDir, 'test-texts.db');
    const backupDir = path.join(tmpDir, 'backups');

    const c1 = await createContainer({ dbPath, textsDbPath, backupDir });
    const c2 = await createContainer({ dbPath, textsDbPath, backupDir });
    const h3 = createDatabaseHandle(dbPath);
    try {
      const repo3 = new ScreeningModelsRepository(h3.db);

      expect(c1.screening.listModelSpecVersions('gemini-3.8-flash').map((s) => s.version)).toEqual([2, 1]);
      expect(c2.screening.listModelSpecVersions('gemini-3.8-flash').map((s) => s.version)).toEqual([2, 1]);
      expect(repo3.listModelSpecVersions('gemini-3.8-flash').map((s) => s.version)).toEqual([2, 1]);
      expect(repo3.findModelPrices('gemini-3.8-flash')).toEqual(
        c1.screening.findModelPrices('gemini-3.8-flash')
      );
    } finally {
      h3.sqlite.close();
      c2.close();
      c1.close();
    }
  });
});
