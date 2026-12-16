import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { freezeProtocol } from '../use-cases/protocol-freeze-use-cases';
import {
  exportMethodsLog,
  getPrismaFlowDiagram,
  getPrismaFlowPdf,
  getReplicationBundle,
} from '../use-cases/reporting-use-cases';
import { linkCompanionStudyRecord } from '../use-cases/study-grouping-use-cases';

async function extractPdfText(pdfBytes: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: pdfBytes.slice(), useSystemFonts: true }).promise;
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  return content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
}

function seedArmRecords(params: {
  readonly container: AppContainer;
  readonly projectId: string;
  readonly dbCount: number;
  readonly omCount: number;
}): { dbIds: string[]; omIds: string[] } {
  const now = '2026-11-30T09:00:00.000Z';
  const sqlite = params.container.dbHandle.sqlite;

  sqlite
    .prepare(
      `INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, created_at)
       VALUES ('s-db', ?, 'Scopus', 'S1', 'DATABASES', 'API', '2026-10-13', ?, ?),
              ('s-om', ?, 'Citation chasing', 'BACKWARD_CITATION', 'OTHER_METHODS', 'Manual', '2026-11-20', ?, ?)`
    )
    .run(params.projectId, params.dbCount, now, params.projectId, params.omCount, now);

  sqlite
    .prepare(
      `INSERT INTO import_batches (id, project_id, search_id, format, file_name, file_sha256, rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted, created_at)
       VALUES ('b-db', ?, 's-db', 'CSV', 'db.csv', 'sha-db', ?, 0, 0, 0, ?, ?),
              ('b-om', ?, 's-om', 'CSV', 'om.csv', 'sha-om', ?, 0, 0, 0, ?, ?)`
    )
    .run(params.projectId, params.dbCount, params.dbCount, now, params.projectId, params.omCount, params.omCount, now);

  const insSr = sqlite.prepare(
    `INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_row_json, created_at) VALUES (?, ?, ?, ?, ?, '{}', ?)`
  );
  const insRec = sqlite.prepare(
    `INSERT INTO records (id, project_id, title, title_norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insSrc = sqlite.prepare(
    `INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, created_at) VALUES (?, ?, ?, ?, ?, 'PRIMARY', ?)`
  );
  const insDec = sqlite.prepare(
    `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, created_at) VALUES (?, ?, ?, ?, 'STANDARD', 'INCLUDE', ?)`
  );
  const insFile = sqlite.prepare(
    `INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, matched_by, created_at) VALUES (?, ?, ?, ?, ?, 'sha', 100, 'MANUAL', ?)`
  );

  const insertOne = (id: string, batchId: string, index: number) => {
    insSr.run(`sr-${id}`, params.projectId, batchId, index, id, now);
    insRec.run(id, params.projectId, `Study ${id}`, `study ${id}`, now, now);
    insSrc.run(`rs-${id}`, params.projectId, batchId, `sr-${id}`, id, now);
    insDec.run(`hd1-${id}`, params.projectId, id, 'STAGE_1', now);
    insFile.run(`f-${id}`, params.projectId, id, `pdfs/${id}.pdf`, `${id}.pdf`, now);
    insDec.run(`hd2-${id}`, params.projectId, id, 'STAGE_2', now);
  };

  const dbIds = Array.from({ length: params.dbCount }, (_, i) => `db-${i + 1}`);
  const omIds = Array.from({ length: params.omCount }, (_, i) => `om-${i + 1}`);
  dbIds.forEach((id, i) => insertOne(id, 'b-db', i));
  omIds.forEach((id, i) => insertOne(id, 'b-om', i));

  return { dbIds, omIds };
}

describe('M5.49 Integration: PRISMA other-methods studies vs reports across SVG, PDF, methods_log, and bundle', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-49';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    container.projects.insert({
      id: projectId,
      name: 'M5.49 PRISMA D23 Studies vs Reports',
      description: 'Integration test for per-arm D23 study vs report counting',
      createdAt: container.clock.nowIso(),
      updatedAt: container.clock.nowIso(),
    });
    const seeded = seedProtocolFromDocs(container, projectId);
    if (!seeded.ok) throw new Error(seeded.error);
    freezeProtocol(container, projectId, seeded.value.id);
  });

  afterEach(() => {
    container.close();
  });

  it('reports 16 studies and 17 reports in other-methods for same-arm D23 grouping across SVG, PDF, methods_log, and bundle', async () => {
    const { omIds } = seedArmRecords({ container, projectId, dbCount: 41, omCount: 17 });
    const linkRes = linkCompanionStudyRecord(container, projectId, {
      recordId: omIds[1]!,
      primaryStudyRecordId: omIds[0]!,
      note: 'Same-arm companion report',
    });
    expect(linkRes.ok).toBe(true);

    const flowRes = getPrismaFlowDiagram(container, projectId);
    expect(flowRes.ok).toBe(true);
    if (!flowRes.ok) return;

    const { metrics, svg } = flowRes.value;
    expect(metrics.databaseStudiesIncluded).toBe(41);
    expect(metrics.databaseReportsOfIncludedStudies).toBe(41);
    expect(metrics.databaseAdditionalReports).toBe(0);
    expect(metrics.otherMethodsStudiesIncluded).toBe(16);
    expect(metrics.otherMethodsReportsOfIncludedStudies).toBe(17);
    expect(metrics.otherMethodsAdditionalReports).toBe(1);
    expect(metrics.totalStudiesIncluded).toBe(57);
    expect(metrics.totalReportsOfIncludedStudies).toBe(58);
    expect(metrics.additionalReportsOfIncludedStudies).toBe(1);
    expect(metrics.reconciliation.isConsistent).toBe(true);
    expect(metrics.reconciliation.status).toBe('Consistent');
    expect(metrics.reconciliation.includedStudiesSumDiff).toBe(0);
    expect(metrics.reconciliation.databaseIncludedReportsDiff).toBe(0);
    expect(metrics.reconciliation.otherIncludedReportsDiff).toBe(0);

    expect(svg).toContain('Studies included in review: n = 57');
    expect(svg).toContain('Reports of included studies: n = 58');
    expect(svg).toContain('• Additional report of included studies: n = 1');
    expect(svg).toContain('Studies included: n = 16');
    expect(svg).toContain('Reports of included studies: n = 17');
    expect(svg).toContain('• Additional report: n = 1');
    expect(svg).not.toContain('Combined included total');

    const pdfRes = await getPrismaFlowPdf(container, projectId);
    expect(pdfRes.ok).toBe(true);
    if (pdfRes.ok) {
      const pdfText = await extractPdfText(pdfRes.value.pdfBytes);
      expect(pdfText).toContain('Studies included: n = 16');
      expect(pdfText).toContain('Reports of included studies: n = 17');
      expect(pdfText).toContain('Additional report: n = 1');
      expect(pdfText).not.toContain('Combined included total');
    }

    const methodsRes = exportMethodsLog(container, projectId);
    expect(methodsRes.ok).toBe(true);
    if (methodsRes.ok) {
      const parsed = JSON.parse(methodsRes.value.json);
      expect(parsed.prismaFlow.databases.studiesIncluded).toBe(41);
      expect(parsed.prismaFlow.otherMethods.studiesIncluded).toBe(16);
      expect(parsed.prismaFlow.otherMethods.reportsOfIncludedStudies).toBe(17);
      expect(parsed.prismaFlow.otherMethods.additionalReports).toBe(1);
      expect(parsed.prismaFlow.totalStudiesIncluded).toBe(57);
      expect(parsed.prismaFlow.reconciliation.includedStudiesSumDiff).toBe(0);
    }

    const bundleRes = await getReplicationBundle(container, projectId);
    expect(bundleRes.ok).toBe(true);
    if (bundleRes.ok) {
      const bundleLog = JSON.parse(bundleRes.value.bundleFiles['methods_log.json']!);
      expect(bundleLog.prismaFlow.otherMethods.studiesIncluded).toBe(16);
      expect(bundleLog.prismaFlow.otherMethods.reportsOfIncludedStudies).toBe(17);
      expect(bundleRes.value.bundleFiles['prisma_2020_flow.svg']).toContain('Studies included: n = 16');
    }
  });

  it('attributes cross-arm companions to the primary study arm for studies and own arm for reports', () => {
    const { dbIds, omIds } = seedArmRecords({ container, projectId, dbCount: 3, omCount: 2 });
    // Link one OM companion to DB primary, and one DB companion to OM primary
    expect(
      linkCompanionStudyRecord(container, projectId, {
        recordId: omIds[1]!,
        primaryStudyRecordId: dbIds[0]!,
        note: 'OM companion linked to DB primary',
      }).ok
    ).toBe(true);
    expect(
      linkCompanionStudyRecord(container, projectId, {
        recordId: dbIds[2]!,
        primaryStudyRecordId: omIds[0]!,
        note: 'DB companion linked to OM primary',
      }).ok
    ).toBe(true);

    const flowRes = getPrismaFlowDiagram(container, projectId);
    expect(flowRes.ok).toBe(true);
    if (!flowRes.ok) return;

    const { metrics, svg } = flowRes.value;
    // DB has 2 own studies (db-1, db-2) + 1 companion (db-3 -> om-1) = 2 studies, 3 reports, 1 additional
    // OM has 1 own study (om-1) + 1 companion (om-2 -> db-1) = 1 study, 2 reports, 1 additional
    expect(metrics.databaseStudiesIncluded).toBe(2);
    expect(metrics.databaseReportsOfIncludedStudies).toBe(3);
    expect(metrics.databaseAdditionalReports).toBe(1);
    expect(metrics.otherMethodsStudiesIncluded).toBe(1);
    expect(metrics.otherMethodsReportsOfIncludedStudies).toBe(2);
    expect(metrics.otherMethodsAdditionalReports).toBe(1);
    expect(metrics.totalStudiesIncluded).toBe(3);
    expect(metrics.totalReportsOfIncludedStudies).toBe(5);
    expect(metrics.reconciliation.isConsistent).toBe(true);
    expect(svg).toContain('Studies included: n = 1');
    expect(svg).toContain('Reports of included studies: n = 2');
    expect(svg).not.toContain('Combined included total');
  });

  it('keeps studies equal to reports when there are no companions', () => {
    seedArmRecords({ container, projectId, dbCount: 4, omCount: 3 });

    const flowRes = getPrismaFlowDiagram(container, projectId);
    expect(flowRes.ok).toBe(true);
    if (!flowRes.ok) return;

    const { metrics, svg } = flowRes.value;
    expect(metrics.databaseStudiesIncluded).toBe(4);
    expect(metrics.otherMethodsStudiesIncluded).toBe(3);
    expect(metrics.otherMethodsReportsOfIncludedStudies).toBe(3);
    expect(metrics.otherMethodsAdditionalReports).toBe(0);
    expect(metrics.totalStudiesIncluded).toBe(7);
    expect(metrics.reconciliation.isConsistent).toBe(true);
    expect(svg).not.toContain('Additional report');
  });
});
