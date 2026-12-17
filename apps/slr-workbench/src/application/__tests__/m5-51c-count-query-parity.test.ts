import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleExportReport } from '@/api/reporting-handlers';
import { countCsvDataRows, PRISMA_COUNTS_CSV_ROW_COUNT } from '@/domain/reporting/additional-exports';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { DEDUP_SOURCE_STATUSES } from '@/infra/repositories/reporting-dedup-log-query';
import { buildActiveEvidenceStageResultsSql } from '@/infra/repositories/reporting-evidence-quotes-query';
import { EXPORT_CATALOG } from '@/ui/screens/reports/export-catalog';
import { clearReportExportCountsCache, getReportExportCounts } from '../use-cases/reporting-export-counts-use-case';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

describe('M5.51c Fast Export-Counts Query Parity & Cache Invalidation', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-51c-parity';
  let pv1Id = '';

  beforeEach(async () => {
    clearReportExportCountsCache();
    container = await createContainer({ dbPath: ':memory:' });
    const seeded = seedM551bParityProject(container, projectId);
    pv1Id = seeded.pv1Id;
  });

  afterEach(() => {
    clearReportExportCountsCache();
    container.close();
  });

  it('fast SQL/shared-pass counts match every downloaded export and invalidate cache on DB mutation', async () => {
    const first = getReportExportCounts(container, projectId, pv1Id);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    // Cache HIT returns exact same DTO reference
    const second = getReportExportCounts(container, projectId, pv1Id);
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.value).toBe(first.value);
    }

    // Verify PRISMA constant and shared query builder helpers are wired
    expect(PRISMA_COUNTS_CSV_ROW_COUNT).toBe(43);
    expect(DEDUP_SOURCE_STATUSES).toEqual(['DUP_WITHIN_FILE', 'DUP_EXISTING', 'POST_IMPORT_MERGED']);
    expect(buildActiveEvidenceStageResultsSql(projectId, null).cteSql).toContain('ROW_NUMBER()');

    // Verify EVERY CSV export in EXPORT_CATALOG strictly matches fast SQL count
    for (const item of EXPORT_CATALOG) {
      if (!item.exportType || item.format !== 'CSV') continue;
      const res = await handleExportReport(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=${item.exportType}&protocolVersionId=${pv1Id}`),
        container
      );
      expect(res.status, `export failed for ${item.exportType}`).toBe(200);
      const csv = await res.text();
      expect(countCsvDataRows(csv), `count parity mismatch for ${item.id}`).toBe(first.value.items[item.id]?.count);
    }

    // Mutate DB (add a new canonical record) and verify cache invalidates immediately
    const now = '2026-12-01T09:00:00.000Z';
    container.sqlite
      .prepare(`INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, created_at, updated_at) VALUES ('rec-new-mut', ?, NULL, 'New Mutated', 'new mutated', ?, ?)`)
      .run(projectId, now, now);

    const third = getReportExportCounts(container, projectId, pv1Id);
    expect(third.ok).toBe(true);
    if (third.ok) {
      expect(third.value).not.toBe(first.value);
      const baseScreeningCount = first.value.items.screening_decisions?.count;
      expect(typeof baseScreeningCount).toBe('number');
      expect(third.value.items.screening_decisions?.count).toBe(Number(baseScreeningCount) + 1);
    }
  });
});
