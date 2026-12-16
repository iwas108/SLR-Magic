import fs from 'node:fs';
import path from 'node:path';
import Database, { type Database as BetterSqliteDatabase } from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';
import { getWorkspaceRoot } from '../paths/workspace-paths';

export type DrizzleDb = BetterSQLite3Database<typeof schema>;

export interface DatabaseHandle {
  readonly sqlite: BetterSqliteDatabase;
  readonly db: DrizzleDb;
  readonly dbPath: string;
}

export function resolveDbPath(explicitPath?: string): string {
  const configured = explicitPath ?? process.env.SLR_DB_PATH;
  if (configured === ':memory:') {
    return ':memory:';
  }
  if (!configured) {
    return path.resolve(getWorkspaceRoot(), 'data/slr.db');
  }
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), configured);
}

export function isTestEnvironment(): boolean {
  return (
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.VITEST) ||
    Boolean(process.env.PLAYWRIGHT) ||
    Boolean(process.env.NEXT_DIST_DIR?.includes('e2e')) ||
    Boolean(process.env.NEXT_DIST_DIR?.includes('build')) ||
    process.env.PORT === '3100' ||
    process.env.PORT === '3200'
  );
}

export function createDatabaseHandle(explicitPath?: string): DatabaseHandle {
  const dbPath = resolveDbPath(explicitPath);
  if (dbPath !== ':memory:') {
    const defaultProdPaths = [
      path.resolve(getWorkspaceRoot(), 'data/slr.db'),
      path.resolve(process.cwd(), 'data/slr.db'),
    ];
    if (
      isTestEnvironment() &&
      defaultProdPaths.some((p) => path.normalize(dbPath).toLowerCase() === path.normalize(p).toLowerCase())
    ) {
      throw new Error(
        `Refusing to connect to production database "data/slr.db" while in test environment (NODE_ENV=${process.env.NODE_ENV}, VITEST=${process.env.VITEST}, PLAYWRIGHT=${process.env.PLAYWRIGHT}). Tests and test scripts must set SLR_DB_PATH to a dedicated test database (e.g. data/e2e-test.db) or :memory:.`
      );
    }
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const sqlite = new Database(dbPath);
  if (dbPath !== ':memory:') {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('synchronous = NORMAL');
    sqlite.pragma('cache_size = -64000');
    sqlite.pragma('temp_store = MEMORY');
    sqlite.pragma('mmap_size = 268435456');
  }
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 30000');
  const db = drizzle(sqlite, { schema });
  return { sqlite, db, dbPath };
}

export function createReadOnlyDatabaseHandle(explicitPath?: string): DatabaseHandle {
  const dbPath = path.resolve(resolveDbPath(explicitPath));
  const sqlite = new Database(dbPath, { readonly: true, fileMustExist: true });
  sqlite.pragma('query_only = ON');
  sqlite.pragma('cache_size = -64000');
  sqlite.pragma('temp_store = MEMORY');
  sqlite.pragma('mmap_size = 268435456');
  sqlite.pragma('busy_timeout = 30000');
  const db = drizzle(sqlite, { schema });
  return { sqlite, db, dbPath };
}
