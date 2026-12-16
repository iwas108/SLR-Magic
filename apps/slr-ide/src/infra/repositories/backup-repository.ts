import { desc, eq } from 'drizzle-orm';
import type { BackupRepositoryPort } from '@/application/ports';
import {
  isBackupTrigger,
  type BackupRecord,
} from '@/domain/backup/backup-policy';
import type { DrizzleDb } from '../db/connection';
import { backupsTable } from '../db/schema';

export class SqliteBackupRepository implements BackupRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  insert(record: BackupRecord): void {
    this.db
      .insert(backupsTable)
      .values({
        id: record.id,
        trigger: record.trigger,
        filePath: record.filePath,
        fileSha256: record.fileSha256,
        sizeBytes: record.sizeBytes,
        includesPdfs: record.includesPdfs ? 1 : 0,
        notes: record.notes,
        createdAt: record.createdAt,
      })
      .run();
  }

  listAll(): BackupRecord[] {
    const rows = this.db
      .select()
      .from(backupsTable)
      .orderBy(desc(backupsTable.createdAt))
      .all();

    return rows.map((row) => ({
      id: row.id,
      trigger: isBackupTrigger(row.trigger) ? row.trigger : 'MANUAL',
      filePath: row.filePath,
      fileSha256: row.fileSha256,
      sizeBytes: row.sizeBytes,
      includesPdfs: row.includesPdfs === 1,
      notes: row.notes,
      createdAt: row.createdAt,
    }));
  }

  findById(id: string): BackupRecord | null {
    const row = this.db
      .select()
      .from(backupsTable)
      .where(eq(backupsTable.id, id))
      .get();
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      trigger: isBackupTrigger(row.trigger) ? row.trigger : 'MANUAL',
      filePath: row.filePath,
      fileSha256: row.fileSha256,
      sizeBytes: row.sizeBytes,
      includesPdfs: row.includesPdfs === 1,
      notes: row.notes,
      createdAt: row.createdAt,
    };
  }

  deleteById(id: string): void {
    this.db.delete(backupsTable).where(eq(backupsTable.id, id)).run();
  }
}
