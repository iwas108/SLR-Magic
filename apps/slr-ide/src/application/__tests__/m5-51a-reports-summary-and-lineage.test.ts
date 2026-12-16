import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetReportsSummary } from '@/api/reporting-summary-handler';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { getReportsSummary } from '../use-cases/reporting-summary-use-case';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { seedRegressionProject } from './helpers/m5-51a-fixture-seed';

describe('M5.51a Reports Summary, Protocol Lineage, Exclusion Audit & D38/D23 Integration', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-51a-summary';
  let pv1Id = '';
  let pv2Id = '';
  let pv3Id = '';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    container.projects.insert({
      id: projectId,
      name: 'Summary Integration Project',
      description: 'M5.51a integration test project',
      createdAt: '2026-10-13T10:00:00.000Z',
      updatedAt: '2026-11-30T10:00:00.000Z',
    });

    const p1 = seedProtocolFromDocs(container, projectId);
    if (!p1.ok) throw new Error(p1.error);
    pv1Id = p1.value.id;
    pv2Id = 'pv-frozen-v100';
    pv3Id = 'pv-frozen-v141';

    const sqlite = container.dbHandle.sqlite;
    sqlite
      .prepare(`UPDATE protocol_versions SET status = 'SUPERSEDED', created_at = '2026-10-15T00:00:00.000Z' WHERE id = ?`)
      .run(pv1Id);

    const insProto = sqlite.prepare(
      `INSERT INTO protocol_versions (
         id, project_id, version_number, semver, status, parent_version_id,
         criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json,
         content_sha256, change_note, created_at, frozen_at
       )
       SELECT ?, project_id, ?, ?, 'FROZEN', ?,
              criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json,
              content_sha256, ?, ?, ?
       FROM protocol_versions WHERE id = ?`
    );
    insProto.run(pv2Id, 2, '1.0.0', pv1Id, 'Frozen v1.0.0', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z', pv1Id);
    insProto.run(pv3Id, 3, '1.4.1', pv1Id, 'Frozen v1.4.1', '2026-11-15T00:00:00.000Z', '2026-11-15T00:00:00.000Z', pv1Id);

    seedRegressionProject(container, projectId, pv1Id);
  });

  afterEach(() => {
    container.close();
  });

  it('returns NOT_FOUND for unknown project and exposes Stage 4 lineage, availableProtocols dates, and D23 companion links', async () => {
    const missing = getReportsSummary(container, 'missing-proj');
    expect(missing.ok).toBe(false);
    const missingHttp = await handleGetReportsSummary('missing-proj', undefined, container);
    expect(missingHttp.status).toBe(404);

    const diag = getPrismaFlowDiagram(container, projectId, pv3Id);
    expect(diag.ok).toBe(true);
    if (!diag.ok) return;

    expect(diag.value.metrics.stageSources?.stage4).toBe('1.0.0');
    expect(diag.value.metrics.rmnDimensionCounts?.LATENCY).toEqual({ R: 2, M: 1, N: 1 });
    expect(diag.value.availableProtocols?.length).toBe(3);
    expect(diag.value.availableProtocols?.some((p) => p.semver === '1.0.0' && p.status === 'SUPERSEDED' && p.createdAt.startsWith('2026-10-15'))).toBe(true);
    expect(diag.value.availableProtocols?.some((p) => p.semver === '1.0.0' && p.status === 'FROZEN' && p.frozenAt?.startsWith('2026-11-01'))).toBe(true);

    const summaryRes = getReportsSummary(container, projectId, pv3Id);
    expect(summaryRes.ok).toBe(true);
    if (!summaryRes.ok) return;

    expect(summaryRes.value.stageSources?.stage4).toBe('1.0.0');
    expect(summaryRes.value.validationSummary.d23CompanionLinks).toEqual({
      count: 1,
      links: [
        {
          companionRecordId: 'GNJBP4CP',
          companionShortId: 'GNJBP4CP',
          companionTitle: 'OM Study GNJBP4CP',
          primaryStudyRecordId: 'MSZBEKKY',
          primaryShortId: 'MSZBEKKY',
          primaryTitle: 'OM Study MSZBEKKY',
        },
      ],
    });

    const httpRes = await handleGetReportsSummary(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/summary?protocolVersionId=${pv2Id}`),
      container
    );
    expect(httpRes.status).toBe(200);
    const json = (await httpRes.json()) as { validationSummary: { d23CompanionLinks: { count: number } } };
    expect(json.validationSummary.d23CompanionLinks.count).toBe(1);
  });

  it('uses STAGE1_EXCLUSION_AUDIT specifically even when samples[0] is another sample type, and respects D38 blind lock', () => {
    const sqlite = container.dbHandle.sqlite;
    const now = '2026-11-30T11:00:00.000Z';

    sqlite
      .prepare(`INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('samp-s2', projectId, 'STAGE2_EXCLUSION_AUDIT', 'STAGE_2', 's2-seed', 1, 1, now);
    sqlite
      .prepare(`INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at) VALUES (?, ?, ?, ?, 1, ?)`)
      .run('m-s2', projectId, 'samp-s2', 'db-3', now);

    sqlite
      .prepare(`INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('samp-s1', projectId, 'STAGE1_EXCLUSION_AUDIT', 'STAGE_1', 's1-seed', 1, 1, '2026-11-30T11:05:00.000Z');
    sqlite
      .prepare(`INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at) VALUES (?, ?, ?, ?, 1, ?)`)
      .run('m-s1', projectId, 'samp-s1', 'db-7', '2026-11-30T11:05:00.000Z');
    sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, sample_id, decision, primary_code, all_codes_json, rationale, protocol_version_id, created_at)
         VALUES ('hd-blind-db7', ?, 'db-7', 'STAGE_1', 'BLIND', 'samp-s1', 'INCLUDE', 'NONE', '[]', 'fn', ?, ?)`
      )
      .run(projectId, pv1Id, now);

    sqlite
      .prepare(`INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, pool_scope, created_at) VALUES (?, ?, 'STAGE4_INDEPENDENT_CORE', 'STAGE_4', 'd38-s', 1, 1, 'OTHER_METHODS_ONLY', ?)`)
      .run('samp-d38', projectId, now);
    sqlite
      .prepare(`INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at) VALUES (?, ?, 'samp-d38', 'om-1', 1, ?)`)
      .run('m-d38', projectId, now);

    const summaryRes = getReportsSummary(container, projectId, pv2Id);
    expect(summaryRes.ok).toBe(true);
    if (!summaryRes.ok) return;

    expect(summaryRes.value.validationSummary.stage1ExclusionAudit?.falseNegativeCount).toBe(1);
    expect(summaryRes.value.validationSummary.stage1ExclusionAudit?.completedCount).toBe(1);
    expect(summaryRes.value.validationSummary.d38IndependentCore?.status).toBe('BLIND_LOCKED');
    expect(summaryRes.value.blindLock.active).toBe(true);
    expect(summaryRes.value.blindLock.withheldRecordCount).toBe(1);
  });
});
