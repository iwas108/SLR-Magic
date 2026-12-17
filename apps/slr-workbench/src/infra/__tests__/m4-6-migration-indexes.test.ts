import { describe, expect, it } from 'vitest';
import { createDatabaseHandle } from '@/infra/db/connection';
import { runMigrationsWithAutoBackup } from '@/infra/db/migrate';

describe('M4.6 review indexes migration', () => {
  it('applies migration 0020 and creates all 4 required performance indexes', async () => {
    const handle = createDatabaseHandle(':memory:');
    try {
      await runMigrationsWithAutoBackup(handle);
      const rows = handle.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .all() as { name: string }[];
      const indexNames = new Set(rows.map((r) => r.name));

      expect(indexNames.has('idx_stage_results_scope')).toBe(true);
      expect(indexNames.has('idx_human_decisions_scope')).toBe(true);
      expect(indexNames.has('idx_runs_id_pv')).toBe(true);
      expect(indexNames.has('idx_record_tags_proj_rec')).toBe(true);
    } finally {
      handle.sqlite.close();
    }
  });
});
