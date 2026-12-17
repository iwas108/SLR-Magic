import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import BetterSqlite, { type Database as BetterSqliteDatabase } from 'better-sqlite3';
import type {
  BackupEnginePort,
  BackupProgressInfo,
  BackupVerificationResult,
} from '@/application/ports';

const MAIN_TABLES = [
  'records',
  'stage_results',
  'human_decisions',
  'llm_calls',
  'runs',
  'protocol_versions',
] as const;

const IMMUTABLE_RUN_TABLES = [
  'records',
  'protocol_versions',
  'human_decisions',
] as const;

export class SqliteBackupEngine implements BackupEnginePort {
  constructor(
    private readonly sqlite: BetterSqliteDatabase,
    private readonly backupDir: string,
    private readonly textsSqlite?: BetterSqliteDatabase
  ) {}

  async createDatabaseBackupFile(
    fileName: string,
    onProgress?: (progress: BackupProgressInfo) => void
  ): Promise<{
    readonly filePath: string;
    readonly fileSha256: string;
    readonly sizeBytes: number;
  }> {
    fs.mkdirSync(this.backupDir, { recursive: true });
    const targetPath = path.resolve(this.backupDir, fileName);
    const tempPath = path.join(
      os.tmpdir(),
      `slr-backup-tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
    );
    const textsTempPath = `${tempPath}.texts.db`;

    try {
      await this.sqlite.backup(tempPath, {
        progress: ({ totalPages, remainingPages }) => {
          onProgress?.({ totalPages, remainingPages });
          return 100;
        },
      });
      if (this.textsSqlite) {
        await this.textsSqlite.backup(textsTempPath);
      }

      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(tempPath);
      let sizeBytes = 0;
      await new Promise<void>((resolve, reject) => {
        stream.on('data', (chunk) => {
          hash.update(chunk);
          sizeBytes += chunk.length;
        });
        stream.on('end', () => resolve());
        stream.on('error', reject);
      });
      const fileSha256 = hash.digest('hex');

      moveFileAtomically(tempPath, targetPath);
      if (this.textsSqlite && fs.existsSync(textsTempPath)) {
        moveFileAtomically(textsTempPath, `${targetPath}.texts.db`);
      }

      return {
        filePath: targetPath,
        fileSha256,
        sizeBytes,
      };
    } finally {
      cleanupTempDbFiles(tempPath);
      cleanupTempDbFiles(textsTempPath);
    }
  }

  async deleteBackupFile(filePath: string): Promise<void> {
    for (const candidate of [filePath, `${filePath}.texts.db`]) {
      try {
        if (fs.existsSync(candidate)) {
          fs.unlinkSync(candidate);
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT') {
          throw err;
        }
      }
    }
  }

  async restoreDatabaseFromFile(sourceFilePath: string): Promise<void> {
    if (!fs.existsSync(sourceFilePath)) {
      throw new Error(`Backup file does not exist on disk: ${sourceFilePath}`);
    }

    restoreSqliteTables(this.sqlite, sourceFilePath);
    const pairedTextsPath = `${sourceFilePath}.texts.db`;
    if (this.textsSqlite && fs.existsSync(pairedTextsPath)) {
      restoreSqliteTables(this.textsSqlite, pairedTextsPath);
    }
  }

  async verifyDatabaseBackupFile(sourceFilePath: string): Promise<BackupVerificationResult> {
    if (!fs.existsSync(sourceFilePath)) {
      return {
        ok: false,
        integrityOk: false,
        migrationCountMatch: false,
        immutableTablesMatch: false,
        appliedMigrationsBackup: 0,
        appliedMigrationsLive: 0,
        tableCounts: {},
        error: `Backup file does not exist on disk: ${sourceFilePath}`,
      };
    }

    const tempFileName = `slr-verify-${Date.now()}-${Math.random().toString(36).slice(2)}.db`;
    const tempFilePath = path.join(os.tmpdir(), tempFileName);
    fs.copyFileSync(sourceFilePath, tempFilePath);

    let backupDb: BetterSqliteDatabase | null = null;
    try {
      backupDb = new BetterSqlite(tempFilePath, { readonly: true, fileMustExist: true });

      // 1. PRAGMA integrity_check
      const integrityRows = backupDb.pragma('integrity_check') as Array<{ integrity_check?: string } | string>;
      const firstRow = integrityRows[0];
      const integrityVal = typeof firstRow === 'object' && firstRow !== null ? firstRow.integrity_check : String(firstRow ?? '');
      const integrityOk = integrityVal === 'ok';

      // 2. Migration counts
      const countMigSql = "SELECT COUNT(*) as c FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'";
      const liveHasMig = (this.sqlite.prepare(countMigSql).get() as { c: number }).c > 0;
      const backupHasMig = (backupDb.prepare(countMigSql).get() as { c: number }).c > 0;

      const liveMigs = liveHasMig ? (this.sqlite.prepare('SELECT COUNT(*) as c FROM __drizzle_migrations').get() as { c: number }).c : 0;
      const backupMigs = backupHasMig ? (backupDb.prepare('SELECT COUNT(*) as c FROM __drizzle_migrations').get() as { c: number }).c : 0;
      const migrationCountMatch = liveMigs === backupMigs;

      // 3. Table row counts
      const tableCounts: Record<string, { backup: number; live: number }> = {};
      let _allMatch = true;
      let immutableMatch = true;

      for (const tbl of MAIN_TABLES) {
        const liveTblExists = (this.sqlite.prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type = 'table' AND name = ?").get(tbl) as { c: number }).c > 0;
        const backupTblExists = (backupDb.prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type = 'table' AND name = ?").get(tbl) as { c: number }).c > 0;

        const liveCount = liveTblExists ? (this.sqlite.prepare(`SELECT COUNT(*) as c FROM "${tbl}"`).get() as { c: number }).c : 0;
        const backupCount = backupTblExists ? (backupDb.prepare(`SELECT COUNT(*) as c FROM "${tbl}"`).get() as { c: number }).c : 0;

        tableCounts[tbl] = { backup: backupCount, live: liveCount };
        if (liveCount !== backupCount) {
          _allMatch = false;
          if ((IMMUTABLE_RUN_TABLES as readonly string[]).includes(tbl)) {
            immutableMatch = false;
          }
        }
      }

      const ok = integrityOk && backupHasMig;

      return {
        ok,
        integrityOk,
        migrationCountMatch,
        immutableTablesMatch: immutableMatch,
        appliedMigrationsBackup: backupMigs,
        appliedMigrationsLive: liveMigs,
        tableCounts,
      };
    } catch (err) {
      return {
        ok: false,
        integrityOk: false,
        migrationCountMatch: false,
        immutableTablesMatch: false,
        appliedMigrationsBackup: 0,
        appliedMigrationsLive: 0,
        tableCounts: {},
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      if (backupDb) {
        try { backupDb.close(); } catch { /* ignore */ }
      }
      cleanupTempDbFiles(tempFilePath);
    }
  }
}

export function moveFileAtomically(sourcePath: string, targetPath: string): void {
  try {
    fs.renameSync(sourcePath, targetPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EXDEV') {
      throw err;
    }
    const stagingPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
    try {
      fs.copyFileSync(sourcePath, stagingPath);
      fs.renameSync(stagingPath, targetPath);
      fs.unlinkSync(sourcePath);
    } catch (copyErr) {
      cleanupTempDbFiles(stagingPath);
      throw copyErr;
    }
  }
}

function restoreSqliteTables(
  targetDb: BetterSqliteDatabase,
  sourceFilePath: string
): void {
  targetDb.pragma('foreign_keys = OFF');
  targetDb.prepare('ATTACH DATABASE ? AS restore_source').run(sourceFilePath);
  try {
    const liveTables = targetDb
      .prepare(
        "SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations'"
      )
      .all() as Array<{ name: string }>;
    const backupTables = new Set(
      (
        targetDb
          .prepare(
            "SELECT name FROM restore_source.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations'"
          )
          .all() as Array<{ name: string }>
      ).map((t) => t.name)
    );
    const tx = targetDb.transaction(() => {
      for (const { name } of [...liveTables].reverse()) {
        const safeIdent = `"${name.replace(/"/g, '""')}"`;
        targetDb.prepare(`DELETE FROM main.${safeIdent}`).run();
      }
      for (const { name } of liveTables) {
        if (!backupTables.has(name)) continue;
        const safeIdent = `"${name.replace(/"/g, '""')}"`;
        const mainCols = (
          targetDb.prepare(`PRAGMA main.table_info(${safeIdent})`).all() as Array<{ name: string }>
        ).map((c) => c.name);
        const srcCols = new Set(
          (
            targetDb.prepare(`PRAGMA restore_source.table_info(${safeIdent})`).all() as Array<{ name: string }>
          ).map((c) => c.name)
        );
        const common = mainCols.filter((c) => srcCols.has(c));
        if (common.length === 0) continue;
        const colList = common.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
        targetDb
          .prepare(`INSERT INTO main.${safeIdent} (${colList}) SELECT ${colList} FROM restore_source.${safeIdent}`)
          .run();
      }
    });
    tx();
  } finally {
    targetDb.prepare('DETACH DATABASE restore_source').run();
    targetDb.pragma('foreign_keys = ON');
  }
}

function cleanupTempDbFiles(filePath: string): void {
  for (const candidate of [filePath, `${filePath}-wal`, `${filePath}-shm`]) {
    try {
      if (fs.existsSync(candidate)) fs.unlinkSync(candidate);
    } catch {
      // ignore cleanup errors
    }
  }
}
