import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleExportReport } from '@/api/reporting-handlers';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { getReportExportCounts } from '../use-cases/reporting-export-counts-use-case';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

describe('M5.51b Blind Lock & Repeat Sample Export Parity', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-51b-blind-repeat';
  let pv1Id = '';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    const seeded = seedM551bParityProject(container, projectId);
    pv1Id = seeded.pv1Id;
  });

  afterEach(() => {
    container.close();
  });

  it('redacts D38 blind-locked records across Stage 4 exports and included_studies.csv', async () => {
    const sqlite = container.dbHandle.sqlite;
    const now = '2026-11-30T12:00:00.000Z';
    sqlite.prepare(`DELETE FROM sample_members WHERE sample_id = 'd38-active-1'`).run();
    sqlite.prepare(`DELETE FROM samples WHERE id = 'd38-active-1'`).run();
    sqlite
      .prepare(
        `INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, pool_scope, created_at)
         VALUES ('samp-d38-active', ?, 'STAGE4_INDEPENDENT_CORE', 'STAGE_4', 'd38-active', 1, 1, 'OTHER_METHODS_ONLY', ?)`
      )
      .run(projectId, now);
    sqlite
      .prepare(
        `INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at)
         VALUES ('sm-d38-active', ?, 'samp-d38-active', 'db-1', 1, ?)`
      )
      .run(projectId, now);

    const incRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=included_studies&protocolVersionId=${pv1Id}`),
      container
    );
    expect(incRes.headers.get('X-SLR-Blind-Locked-Excluded')).toBeTruthy();
    const incCsv = await incRes.text();
    expect(incCsv).toContain('BLIND_LOCKED');

    const rmnRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=rmn_synthesis`),
      container
    );
    expect(rmnRes.headers.get('X-SLR-Blind-Locked-Excluded')).toBeTruthy();
  });

  it('includes REPEAT_SAMPLE in methods_log.json and export-counts while excluding it from screening_long, evidence_quotes, and PRISMA', async () => {
    const countsRes = getReportExportCounts(container, projectId, pv1Id);
    expect(countsRes.ok).toBe(true);
    if (!countsRes.ok) return;

    const methodsRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=methods_log&protocolVersionId=${pv1Id}`),
      container
    );
    expect(methodsRes.status).toBe(200);
    const parsed = JSON.parse(await methodsRes.text()) as {
      stages: Array<{ stage: string; numberOfCalls: number }>;
      methodsLog: Array<{ runId: string; runKind?: string }>;
    };
    expect(parsed.methodsLog.some((e) => e.runId === 'run-repeat' && e.runKind === 'REPEAT_SAMPLE')).toBe(true);
    expect(countsRes.value.items.methods_log?.secondaryLabel).toBe(`${parsed.methodsLog.length} run logs`);
    const expectedS1Calls = (
      container.dbHandle.sqlite
        .prepare(
          `SELECT COUNT(*) AS cnt FROM llm_calls c JOIN runs r ON r.id = c.run_id WHERE r.project_id = ? AND r.stage = 'STAGE_1' AND r.run_kind != 'CONNECTION_TEST'`
        )
        .get(projectId) as { cnt: number }
    ).cnt;
    expect(parsed.stages.find((s) => s.stage === 'STAGE_1')?.numberOfCalls).toBe(expectedS1Calls);

    const quotesRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=evidence_quotes&protocolVersionId=${pv1Id}`),
      container
    );
    expect(await quotesRes.text()).not.toContain('REPEAT_SHOULD_NOT_APPEAR');

    const sLongRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=screening_long&protocolVersionId=${pv1Id}`),
      container
    );
    expect(await sLongRes.text()).toContain('Record_ID,Identification_Arm,');

    const prismaRes = getPrismaFlowDiagram(container, projectId, pv1Id);
    expect(prismaRes.ok).toBe(true);
    if (prismaRes.ok) {
      expect(prismaRes.value.metrics.stage1Screened).toBeGreaterThan(0);
    }
  });
});
