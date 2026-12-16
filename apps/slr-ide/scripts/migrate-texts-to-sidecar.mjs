import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

export function migrateTextsToSidecar(options = {}) {
  const rootDir = process.cwd();
  const sourceDbPath =
    options.sourceDbPath ??
    process.env.SLR_DB_PATH ??
    path.join(rootDir, 'data', 'slr.db');
  const targetDbPath =
    options.targetDbPath ??
    process.env.SLR_TEXTS_DB_PATH ??
    path.join(rootDir, 'data', 'slr_texts.db');
  const isDryRun = Boolean(options.dryRun);

  console.log(`[migrate-texts] Source DB: ${sourceDbPath}`);
  console.log(`[migrate-texts] Target DB: ${targetDbPath}`);
  if (isDryRun) {
    console.log('[migrate-texts] Mode: DRY RUN (no modifications will be made)');
  }

  if (!fs.existsSync(sourceDbPath)) {
    console.log(`[migrate-texts] Source database does not exist (${sourceDbPath}). Nothing to migrate.`);
    return { migratedCount: 0, status: 'NO_SOURCE_DB' };
  }

  const initialSourceStats = fs.statSync(sourceDbPath);
  const initialSourceSizeMb = (initialSourceStats.size / (1024 * 1024)).toFixed(2);

  const sourceDb = new Database(sourceDbPath);
  sourceDb.pragma('busy_timeout = 10000');

  const tableExists = sourceDb
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='file_texts'")
    .get();

  if (!tableExists) {
    console.log('[migrate-texts] Table file_texts does not exist in source database. Already migrated or absent.');
    sourceDb.close();
    return { migratedCount: 0, status: 'ALREADY_MIGRATED' };
  }

  const countRow = sourceDb.prepare('SELECT COUNT(*) AS total FROM file_texts').get();
  const totalRows = countRow ? countRow.total : 0;
  console.log(`[migrate-texts] Found ${totalRows} rows in ${sourceDbPath} file_texts.`);

  if (isDryRun) {
    const sizeEstRow = sourceDb
      .prepare('SELECT COALESCE(SUM(LENGTH(text_raw)), 0) AS totalRawChars FROM file_texts')
      .get();
    const rawCharsMb = ((sizeEstRow?.totalRawChars ?? 0) / (1024 * 1024)).toFixed(2);
    console.log(`[migrate-texts] [DRY RUN] Estimated text volume to extract: ~${rawCharsMb} MB of raw text across ${totalRows} pages.`);
    console.log(`[migrate-texts] [DRY RUN] Current source DB: ${initialSourceSizeMb} MB. Projected reduction: ~90-95%.`);
    sourceDb.close();
    return {
      migratedCount: 0,
      totalRows,
      initialSizeMb: initialSourceSizeMb,
      status: 'DRY_RUN',
    };
  }

  // Check columns in source table
  const sourceColumns = sourceDb.prepare('PRAGMA table_info(file_texts)').all().map((c) => c.name);
  const hasExtractorVer = sourceColumns.includes('extractor_version');

  fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
  const targetDb = new Database(targetDbPath);
  targetDb.pragma('journal_mode = WAL');
  targetDb.pragma('synchronous = NORMAL');
  targetDb.pragma('foreign_keys = ON');
  targetDb.pragma('busy_timeout = 10000');

  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS file_texts (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      file_id TEXT NOT NULL,
      page_number INTEGER NOT NULL,
      text_raw TEXT NOT NULL,
      extractor_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_file_texts_project_file_ver
      ON file_texts (project_id, file_id, page_number, extractor_version);
    CREATE INDEX IF NOT EXISTS idx_file_texts_project_file
      ON file_texts (project_id, file_id);
  `);

  const selectSql = hasExtractorVer
    ? 'SELECT rowid, id, project_id, file_id, page_number, text_raw, extractor_version, created_at FROM file_texts WHERE rowid > ? ORDER BY rowid ASC LIMIT ?'
    : 'SELECT rowid, id, project_id, file_id, page_number, text_raw, 1 AS extractor_version, created_at FROM file_texts WHERE rowid > ? ORDER BY rowid ASC LIMIT ?';

  const insertStmt = targetDb.prepare(`
    INSERT OR REPLACE INTO file_texts (id, project_id, file_id, page_number, text_raw, extractor_version, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const batchSize = 1000;
  let lastRowid = 0;
  let copiedCount = 0;

  while (copiedCount < totalRows) {
    const rows = sourceDb.prepare(selectSql).all(lastRowid, batchSize);
    if (!rows || rows.length === 0) break;

    const tx = targetDb.transaction(() => {
      for (const row of rows) {
        insertStmt.run(
          row.id,
          row.project_id,
          row.file_id,
          row.page_number,
          row.text_raw,
          row.extractor_version ?? 1,
          row.created_at
        );
      }
    });
    tx();

    lastRowid = rows[rows.length - 1].rowid;
    copiedCount += rows.length;
    if (totalRows > 5000 && copiedCount % 5000 === 0) {
      console.log(`[migrate-texts] Copied ${copiedCount} / ${totalRows} rows...`);
    }
  }

  const targetCountRow = targetDb.prepare('SELECT COUNT(*) AS total FROM file_texts').get();
  const targetCount = targetCountRow ? targetCountRow.total : 0;
  console.log(`[migrate-texts] Verified target has ${targetCount} rows.`);

  targetDb.close();

  if (targetCount < totalRows) {
    sourceDb.close();
    throw new Error(
      `Migration verification failed: target has ${targetCount} rows, expected at least ${totalRows} rows. Aborting drop.`
    );
  }

  console.log('[migrate-texts] Dropping file_texts table and associated indexes from source database...');
  sourceDb.exec(`
    DROP INDEX IF EXISTS idx_file_texts_project_file_ver;
    DROP INDEX IF EXISTS idx_file_texts_project_file;
    DROP TABLE file_texts;
  `);

  console.log('[migrate-texts] Running VACUUM on source database to reclaim disk space...');
  sourceDb.exec('VACUUM;');
  sourceDb.close();

  const finalSourceStats = fs.statSync(sourceDbPath);
  const finalSourceSizeMb = (finalSourceStats.size / (1024 * 1024)).toFixed(2);
  const freedMb = (initialSourceStats.size - finalSourceStats.size) / (1024 * 1024);

  console.log(`[migrate-texts] Migration completed successfully.`);
  console.log(`[migrate-texts] Source DB size: ${initialSourceSizeMb} MB -> ${finalSourceSizeMb} MB (${freedMb.toFixed(2)} MB reclaimed).`);
  console.log(`[migrate-texts] Migrated ${copiedCount} rows to sidecar DB.`);

  return {
    migratedCount: copiedCount,
    freedBytes: initialSourceStats.size - finalSourceStats.size,
    initialSizeMb: initialSourceSizeMb,
    finalSizeMb: finalSourceSizeMb,
    status: 'SUCCESS',
  };
}

const isDirectRun =
  process.argv[1] &&
  fileURLToPath(import.meta.url).toLowerCase() === path.resolve(process.argv[1]).toLowerCase();

if (isDirectRun) {
  try {
    const rawArgs = process.argv.slice(2);
    const dryRun = rawArgs.includes('--dry-run');
    const positional = rawArgs.filter((a) => !a.startsWith('--'));
    const sourceDbPath = positional[0];
    const targetDbPath = positional[1];
    migrateTextsToSidecar({ sourceDbPath, targetDbPath, dryRun });
  } catch (err) {
    console.error('[migrate-texts] Error during migration:', err);
    process.exit(1);
  }
}
