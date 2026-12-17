import { eq, like } from 'drizzle-orm';
import type { AppSettingsRepositoryPort } from '@/application/ports';
import type { DrizzleDb } from '../db/connection';
import { appSettingsTable } from '../db/schema';

export class SqliteAppSettingsRepository implements AppSettingsRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  get<T>(key: string): T | null {
    const row = this.db
      .select()
      .from(appSettingsTable)
      .where(eq(appSettingsTable.key, key))
      .get();
    if (!row) {
      return null;
    }
    return JSON.parse(row.valueJson) as T;
  }

  set<T>(key: string, value: T, updatedAt: string): void {
    const serialized = JSON.stringify(value);
    this.db
      .insert(appSettingsTable)
      .values({
        key,
        valueJson: serialized,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: appSettingsTable.key,
        set: {
          valueJson: serialized,
          updatedAt,
        },
      })
      .run();
  }

  deleteKey(key: string): void {
    this.db.delete(appSettingsTable).where(eq(appSettingsTable.key, key)).run();
  }

  deleteByPrefix(prefix: string): number {
    const res = this.db
      .delete(appSettingsTable)
      .where(like(appSettingsTable.key, `${prefix}%`))
      .run();
    return res.changes;
  }
}
