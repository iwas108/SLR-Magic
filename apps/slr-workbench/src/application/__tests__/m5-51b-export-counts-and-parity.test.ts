import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  handleExportReport,
  handleGetPrismaPdf,
  handleGetPrismaSvg,
} from '@/api/reporting-handlers';
import { handleGetReportExportCounts } from '@/api/reporting-export-counts-handler';
import { countCsvDataRows } from '@/domain/reporting/additional-exports';
import { sha256Hex } from '@/domain/shared/sha256';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { writeVerificationPackFiles } from '@/infra/reporting/verification-pack-writer';
import { EXPORT_CATALOG } from '@/ui/screens/reports/export-catalog';
import { readExpectedDecisionsRangeFromDocs } from '@/test-support/decisions-log-docs-helper';
import { getReportExportCounts } from '../use-cases/reporting-export-counts-use-case';
import { getPrismaFlowDiagram, getReplicationBundle } from '../use-cases/reporting-use-cases';
import { exportVerificationPackToDisk } from '../use-cases/verification-pack-use-case';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

describe('M5.51b Export Counts, Parity, Bug Fixes & Missing Exports', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-51b-parity';
  let pv1Id = '';
  let pv2Id = '';
  let tmpExportsDir = '';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    tmpExportsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m551b-pack-'));
    const seeded = seedM551bParityProject(container, projectId);
    pv1Id = seeded.pv1Id;
    pv2Id = seeded.pv2Id;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tmpExportsDir, { recursive: true, force: true });
  });

  it('matches server export-counts with every downloaded export and fixes bundle, dedup, evidence_quotes, dual-arm & decisions_log', async () => {
    const countsHttp = await handleGetReportExportCounts(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export-counts?protocolVersionId=${pv1Id}`),
      container
    );
    expect(countsHttp.status).toBe(200);
    const countsRes = getReportExportCounts(container, projectId, pv1Id);
    expect(countsRes.ok).toBe(true);
    if (!countsRes.ok) return;
    const counts = countsRes.value;

    expect(counts.supersededD38Samples).toHaveLength(1);
    expect(counts.items.included_studies?.unit).toBe('reports');

    const prismaRes = getPrismaFlowDiagram(container, projectId, pv1Id);
    expect(prismaRes.ok).toBe(true);
    if (!prismaRes.ok) return;
    const metrics = prismaRes.value.metrics;

    // Verify EVERY export in EXPORT_CATALOG
    for (const item of EXPORT_CATALOG) {
      const cardCount = counts.items[item.id];
      expect(cardCount, `missing count entry for ${item.id}`).toBeDefined();
      if (!cardCount) continue;

      if (item.exportType) {
        const res = await handleExportReport(
          projectId,
          new Request(
            `http://127.0.0.1/api/projects/${projectId}/reports/export?type=${item.exportType}&protocolVersionId=${pv1Id}`
          ),
          container
        );
        expect(res.status, `export failed for ${item.exportType}`).toBe(200);
        const body = await res.text();

        if (item.format === 'CSV') {
          expect(countCsvDataRows(body), `row count parity failed for ${item.id}`).toBe(cardCount.count);
        } else if (item.id === 'protocol_files') {
          const parsed = JSON.parse(body) as {
            codebookVersion: string;
            files: Array<{ path: string; content: string; sha256: string }>;
          };
          expect(parsed.files).toHaveLength(cardCount.count);
          expect(parsed.files.some((f) => f.path === 'protocol/codebook_v1.0.0.json' || f.path.startsWith('protocol/codebook_v'))).toBe(true);
          expect(parsed.files.some((f) => f.path === 'codebook_v1.json')).toBe(false);
          for (const pf of parsed.files) {
            expect(sha256Hex(pf.content)).toBe(pf.sha256);
          }
        } else if (item.id === 'decisions_log') {
          const expectedDecisions = readExpectedDecisionsRangeFromDocs();
          expect(cardCount.secondaryLabel).toBe(expectedDecisions.rangeLabel);
          expect(body).toContain(expectedDecisions.heading);
          expect(body).toContain(expectedDecisions.firstId);
          expect(body).toContain('D11');
          expect(body).toContain(expectedDecisions.lastId);
        } else if (item.id === 'prisma_counts_json') {
          const parsed = JSON.parse(body) as { inclusion: { totalStudiesIncluded: number } };
          expect(parsed.inclusion.totalStudiesIncluded).toBe(metrics.totalStudiesIncluded);
        } else if (item.id === 'methods_log') {
          const parsed = JSON.parse(body) as {
            prismaFlow?: unknown;
            stages: Array<{ stage: string; numberOfCalls: number }>;
            methodsLog: Array<{ runId: string; runKind?: string }>;
          };
          expect('prismaFlow' in parsed).toBe(true);
          expect(parsed.methodsLog.some((e) => e.runId === 'run-repeat' && e.runKind === 'REPEAT_SAMPLE')).toBe(true);
          expect(cardCount.secondaryLabel).toBe(`${parsed.methodsLog.length} run logs`);
          expect(parsed.stages.find((s) => s.stage === 'STAGE_1')?.numberOfCalls).toBe(
            container.dbHandle.sqlite
              .prepare(
                `SELECT COUNT(*) AS cnt FROM llm_calls c JOIN runs r ON r.id = c.run_id WHERE r.project_id = ? AND r.stage = 'STAGE_1' AND r.run_kind != 'CONNECTION_TEST'`
              )
              .get(projectId)
              ? (
                  container.dbHandle.sqlite
                    .prepare(
                      `SELECT COUNT(*) AS cnt FROM llm_calls c JOIN runs r ON r.id = c.run_id WHERE r.project_id = ? AND r.stage = 'STAGE_1' AND r.run_kind != 'CONNECTION_TEST'`
                    )
                    .get(projectId) as { cnt: number }
                ).cnt
              : -1
          );
        }
      }
    }

    // Also verify pv2 protocol_files specifically emits codebook_v2.3.0.json
    const pv2ProtoRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=protocol_files&protocolVersionId=${pv2Id}`),
      container
    );
    const pv2ProtoJson = (await pv2ProtoRes.json()) as { files: Array<{ path: string }> };
    expect(pv2ProtoJson.files.some((f) => f.path === 'protocol/codebook_v2.3.0.json')).toBe(true);

    // Deduplication log includes both arms + import-time + post-import manual merge, without altering PRISMA counts
    const dedupRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=deduplication_log`),
      container
    );
    const dedupCsv = await dedupRes.text();
    expect(dedupCsv).toContain('DATABASES');
    expect(dedupCsv).toContain('OTHER_METHODS');
    expect(dedupCsv).toContain('MANUAL_MERGE');
    expect(dedupCsv).toContain('Manual Merged Paper');

    // Evidence quotes excludes REPEAT_SAMPLE and non-active protocol run
    const quotesRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=evidence_quotes&protocolVersionId=${pv1Id}`),
      container
    );
    const quotesCsv = await quotesRes.text();
    expect(quotesCsv).not.toContain('REPEAT_SHOULD_NOT_APPEAR');
    expect(quotesCsv).not.toContain('WRONG_PV_SHOULD_NOT_APPEAR');

    // Stage 1 decisions & screening_long include both arms with Identification_Arm / identification_arm
    const s1Res = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=stage1_decisions&protocolVersionId=${pv1Id}`),
      container
    );
    const s1Csv = await s1Res.text();
    expect(s1Csv).toContain('record_id,identification_arm,');
    expect(s1Csv).toContain('DATABASES');
    expect(s1Csv).toContain('OTHER_METHODS');

    const sLongRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=screening_long&protocolVersionId=${pv1Id}`),
      container
    );
    const sLongCsv = await sLongRes.text();
    expect(sLongCsv).toContain('Record_ID,Identification_Arm,');
    expect(sLongCsv).toContain('OTHER_METHODS');

    // Included studies includes companion report role & primary study link
    const incRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=included_studies&protocolVersionId=${pv1Id}`),
      container
    );
    const incCsv = await incRes.text();
    expect(incCsv).toContain('GNJBP4CP');
    expect(incCsv).toContain('COMPANION,MSZBEKKY');

    // Superseded D38 download via sampleId
    const supRes = await handleExportReport(
      projectId,
      new Request(
        `http://127.0.0.1/api/projects/${projectId}/reports/export?type=independent_core_summary&sampleId=d38-superseded-1`
      ),
      container
    );
    expect(supRes.status).toBe(200);
    expect(await supRes.text()).toContain('d38-superseded-1,SUPERSEDED,D38-rev1');

    // Replication bundle uses active protocol (pv2Id -> codebook_v2.3.0.json) + new exports + agreement CSVs
    const bundleRes = await getReplicationBundle(container, projectId, pv2Id);
    expect(bundleRes.ok).toBe(true);
    if (bundleRes.ok) {
      expect(bundleRes.value.bundleFiles['protocol/codebook_v2.3.0.json']).toBeDefined();
      expect(bundleRes.value.bundleFiles['codebook_v1.json']).toBeUndefined();
      expect(bundleRes.value.bundleFiles['included_studies.csv']).toBeDefined();
      expect(bundleRes.value.bundleFiles['fulltext_exclusions.csv']).toBeDefined();
      expect(bundleRes.value.bundleFiles['retrieval_log.csv']).toBeDefined();
      expect(bundleRes.value.bundleFiles['prisma_counts.csv']).toBeDefined();
      expect(bundleRes.value.bundleFiles['prisma_counts.json']).toBeDefined();
      expect(bundleRes.value.bundleFiles['decisions_log.md']).toBeDefined();
      expect(bundleRes.value.bundleFiles['d38_independent_core_agreement.csv']).toBeDefined();
    }

    // Verification pack writes 5 files for primary studies only into tmpExportsDir
    const packRes = exportVerificationPackToDisk(container, projectId, writeVerificationPackFiles, {
      protocolVersionId: pv1Id,
      exportsRootDir: tmpExportsDir,
    });
    expect(packRes.ok).toBe(true);
    if (packRes.ok) {
      expect(packRes.value.includedCount).toBe(metrics.totalStudiesIncluded);
      expect(packRes.value.files).toHaveLength(5);
    }

    // SVG and PDF handlers succeed
    const svgRes = await handleGetPrismaSvg(projectId, undefined, container);
    expect(svgRes.status).toBe(200);
    const pdfRes = await handleGetPrismaPdf(projectId, undefined, container);
    expect(pdfRes.status).toBe(200);
  });
});
