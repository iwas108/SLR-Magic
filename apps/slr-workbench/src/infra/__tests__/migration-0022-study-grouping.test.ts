import { describe, expect, it } from 'vitest';
import { createDatabaseHandle } from '@/infra/db/connection';
import { runMigrationsWithAutoBackup } from '@/infra/db/migrate';

describe('Migration 0022 study grouping', () => {
  it('applies migration 0022 and creates primary_study_record_id column and index on copies', async () => {
    const handle = createDatabaseHandle(':memory:');
    try {
      await runMigrationsWithAutoBackup(handle);

      // 1. Column presence check
      const columns = handle.sqlite
        .prepare('PRAGMA table_info(records)')
        .all() as Array<{ name: string; type: string }>;
      const columnNames = new Set(columns.map((c) => c.name));
      expect(columnNames.has('primary_study_record_id')).toBe(true);

      // 2. Index presence check
      const rows = handle.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .all() as { name: string }[];
      const indexNames = new Set(rows.map((r) => r.name));
      expect(indexNames.has('idx_records_project_primary_study')).toBe(true);

      // 3. Insert project and test grouping 2 reports into 1 study
      const now = new Date().toISOString();
      handle.sqlite
        .prepare(
          'INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run('p1', 'Study Grouping Project', 'Testing 0022 grouping', now, now);

      handle.sqlite
        .prepare(
          `INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at, primary_study_record_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('rec-1', 'p1', 'Report A (Main Study)', 'report a main study', 2024, 'Author 1', 'Venue A', '10.1001/a', now, now, null);

      handle.sqlite
        .prepare(
          `INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at, primary_study_record_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('rec-2', 'p1', 'Report B (Companion Paper)', 'report b companion paper', 2024, 'Author 1', 'Venue B', '10.1001/b', now, now, 'rec-1');

      const inserted = handle.sqlite
        .prepare('SELECT id, primary_study_record_id FROM records WHERE project_id = ? ORDER BY id')
        .all('p1') as Array<{ id: string; primary_study_record_id: string | null }>;

      expect(inserted).toHaveLength(2);
      expect(inserted[0]!.primary_study_record_id).toBeNull();
      expect(inserted[1]!.primary_study_record_id).toBe('rec-1');

      // The unique studies count for these 2 reports is 1 study:
      const uniqueStudies = new Set(
        inserted.map((r) => r.primary_study_record_id ?? r.id)
      );
      expect(uniqueStudies.size).toBe(1);
    } finally {
      handle.sqlite.close();
    }
  });
});
