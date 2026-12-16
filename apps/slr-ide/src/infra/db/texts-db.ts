import fs from 'node:fs';
import path from 'node:path';
import Database, { type Database as BetterSqliteDatabase } from 'better-sqlite3';
import { isTestEnvironment } from './connection';
import { getWorkspaceRoot } from '../paths/workspace-paths';

export interface TextsDatabaseHandle {
  readonly sqlite: BetterSqliteDatabase;
  readonly dbPath: string;
  close(): void;
}

export function resolveTextsDbPath(explicitPath?: string): string {
  const configured = explicitPath ?? process.env.SLR_TEXTS_DB_PATH;
  if (configured === ':memory:') {
    return ':memory:';
  }
  if (!configured) {
    return path.resolve(getWorkspaceRoot(), 'data/slr_texts.db');
  }
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), configured);
}

export function initTextsDbSchema(sqlite: BetterSqliteDatabase): void {
  sqlite.exec(`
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
}

export function createTextsDatabaseHandle(explicitPath?: string): TextsDatabaseHandle {
  const dbPath = resolveTextsDbPath(explicitPath);
  if (dbPath !== ':memory:') {
    const defaultProdPaths = [
      path.resolve(getWorkspaceRoot(), 'data/slr_texts.db'),
      path.resolve(process.cwd(), 'data/slr_texts.db'),
    ];
    if (
      isTestEnvironment() &&
      defaultProdPaths.some((p) => path.normalize(dbPath).toLowerCase() === path.normalize(p).toLowerCase())
    ) {
      throw new Error(
        `Refusing to connect to production database "data/slr_texts.db" while in test environment (NODE_ENV=${process.env.NODE_ENV}, VITEST=${process.env.VITEST}, PLAYWRIGHT=${process.env.PLAYWRIGHT}). Tests and test scripts must set SLR_TEXTS_DB_PATH to a dedicated test database or :memory:.`
      );
    }
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const sqlite = new Database(dbPath);
  if (dbPath !== ':memory:') {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('synchronous = NORMAL');
  }
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 30000');
  initTextsDbSchema(sqlite);

  return {
    sqlite,
    dbPath,
    close(): void {
      sqlite.close();
    },
  };
}
