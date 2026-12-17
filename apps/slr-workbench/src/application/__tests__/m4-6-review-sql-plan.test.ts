import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { buildBaseRecordStatusCte } from '@/infra/repositories/screening-review-sql';
import { getBaseCteBindings } from '@/infra/repositories/screening-review-repository';

describe('M4.6 EXPLAIN QUERY PLAN verification', () => {
  it('verifies EXPLAIN QUERY PLAN uses indexes for count and page queries with no unindexed full scan of stage_results', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m4-6-eq-plan-'));
    const container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const projectId = 'proj_eq_plan';
    container.projects.insert({
      id: projectId,
      name: 'Plan Test',
      description: '',
      createdAt: '2026-10-24T00:00:00Z',
      updatedAt: '2026-10-24T00:00:00Z',
    });
    const seed = seedProtocolFromDocs(container, projectId);
    if (!seed.ok) throw new Error('seed failed');
    const pvId = seed.value.id;

    const sqlite = container.dbHandle.sqlite;
    for (const stage of ['STAGE_1', 'STAGE_2', 'STAGE_3'] as const) {
      const baseCte = buildBaseRecordStatusCte(stage);
      const baseParams = getBaseCteBindings(projectId, stage, pvId);
      const countSql = `EXPLAIN QUERY PLAN ${baseCte} SELECT COUNT(*) FROM record_status`;
      const countPlan = sqlite
        .prepare(countSql)
        .all(...baseParams) as Array<{
        detail: string;
      }>;
      const countDetails = countPlan.map((p) => p.detail).join('\n');

      expect(countDetails).not.toMatch(/SCAN (?:TABLE )?stage_results\b(?!.*USING INDEX)/);
      expect(countDetails).not.toMatch(/SCAN (?:TABLE )?human_decisions\b(?!.*USING INDEX)/);
      expect(countDetails).not.toMatch(/SCAN (?:TABLE )?reference_decisions\b(?!.*USING INDEX)/);
      expect(countDetails).not.toContain('MATERIALIZE latest_sr');
      expect(countDetails).not.toContain('MATERIALIZE latest_hd');
      expect(countDetails).not.toContain('MATERIALIZE ref_v1');

      const pageSql = `EXPLAIN QUERY PLAN ${baseCte} SELECT * FROM record_status ORDER BY effective_needs_human DESC, record_id ASC LIMIT 100`;
      const pagePlan = sqlite
        .prepare(pageSql)
        .all(...baseParams) as Array<{
        detail: string;
      }>;
      const pageDetails = pagePlan.map((p) => p.detail).join('\n');

      expect(pageDetails).not.toMatch(/SCAN (?:TABLE )?stage_results\b(?!.*USING INDEX)/);
      expect(pageDetails).not.toMatch(/SCAN (?:TABLE )?human_decisions\b(?!.*USING INDEX)/);
    }

    const s1Cte = buildBaseRecordStatusCte('STAGE_1');
    const s1Params = getBaseCteBindings(projectId, 'STAGE_1', pvId);
    const exportPlan = sqlite
      .prepare(
        `EXPLAIN QUERY PLAN ${s1Cte}
         SELECT rs.record_id,
           COALESCE((
             SELECT s.prisma_column
             FROM record_sources rsrc
             INNER JOIN import_batches ib ON ib.id = rsrc.batch_id AND ib.project_id = rsrc.project_id
             INNER JOIN searches s ON s.id = ib.search_id AND s.project_id = ib.project_id
             WHERE rsrc.project_id = rs.project_id AND rsrc.record_id = rs.record_id AND +rsrc.status = 'PRIMARY'
             ORDER BY rsrc.created_at ASC, rsrc.rowid ASC
             LIMIT 1
           ), 'DATABASES') AS identification_arm
         FROM record_status rs`
      )
      .all(...s1Params) as Array<{ detail: string }>;
    const exportDetails = exportPlan.map((p) => p.detail).join('\n');
    expect(exportDetails).not.toMatch(/SCAN (?:TABLE )?record_sources\b(?!.*USING INDEX)/);
    expect(exportDetails).not.toContain('MATERIALIZE primary_arm');

    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});
