import { describe, expect, it } from 'vitest';
import { createContainer } from '../container';

const EXPECTED_INDEXES = [
  'idx_audit_events_project_entity',
  'idx_audit_events_project_type',
  'idx_dedupe_decisions_project_b',
  'idx_record_sources_project_source_row',
  'idx_records_project_updated',
  'idx_stage_results_project_run_rec',
  'idx_coding_records_project_active',
] as const;

describe('M5.55 performance indexes migration', () => {
  it('applies migration 0038 indexes and uses them in EXPLAIN QUERY PLAN', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const idxRows = container.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
        .all() as Array<{ name: string }>;
      const names = new Set(idxRows.map((r) => r.name));
      for (const idxName of EXPECTED_INDEXES) {
        expect(names.has(idxName)).toBe(true);
      }

      const planAuditEntity = container.sqlite
        .prepare('EXPLAIN QUERY PLAN SELECT id FROM audit_events WHERE project_id = ? AND entity_id = ?')
        .all('p1', 'r1') as Array<{ detail: string }>;
      expect(planAuditEntity.map((r) => r.detail).join(' ')).toContain('idx_audit_events_project_entity');

      const planAuditType = container.sqlite
        .prepare("EXPLAIN QUERY PLAN SELECT entity_id FROM audit_events WHERE project_id = ? AND event_type = 'RECORD_DOI_EDITED'")
        .all('p1') as Array<{ detail: string }>;
      expect(planAuditType.map((r) => r.detail).join(' ')).toContain('idx_audit_events_project_type');

      const planDedupeB = container.sqlite
        .prepare('EXPLAIN QUERY PLAN SELECT id FROM dedupe_decisions WHERE project_id = ? AND record_b_id = ?')
        .all('p1', 'r1') as Array<{ detail: string }>;
      expect(planDedupeB.map((r) => r.detail).join(' ')).toContain('idx_dedupe_decisions_project_b');

      const planRecSourceRow = container.sqlite
        .prepare('EXPLAIN QUERY PLAN SELECT record_id FROM record_sources WHERE project_id = ? AND source_row_id = ?')
        .all('p1', 'sr1') as Array<{ detail: string }>;
      expect(planRecSourceRow.map((r) => r.detail).join(' ')).toContain('idx_record_sources_project_source_row');

      const planRecUpdated = container.sqlite
        .prepare('EXPLAIN QUERY PLAN SELECT MAX(updated_at) FROM records WHERE project_id = ?')
        .all('p1') as Array<{ detail: string }>;
      expect(planRecUpdated.map((r) => r.detail).join(' ')).toContain('idx_records_project_updated');
    } finally {
      container.close();
    }
  });
});
