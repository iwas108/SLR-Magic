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

async function extractPdfText(pdfBytes: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: pdfBytes.slice(), useSystemFonts: true }).promise;
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  return content.items
    .map((item) => ('str' in item ? item.str : ''))
    .join(' ');
}

describe('M5.48 Integration: PRISMA other-methods not-retrieved breakdown across diagram, PDF, and methods_log', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-48';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    container.projects.insert({
      id: projectId,
      name: 'M5.48 PRISMA Other Methods Breakdown',
      description: 'Regression test for other-methods not-retrieved reasons',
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

  it('computes identical per-arm not-retrieved reason breakdowns including NULL reasons and exposes them in SVG, PDF, methods_log.json, and bundle', async () => {
    const now = '2026-11-30T09:00:00.000Z';
    const sqlite = container.dbHandle.sqlite;

    sqlite.prepare(
      `INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, created_at)
       VALUES ('s-db', ?, 'Scopus', 'S1', 'DATABASES', 'API', '2026-10-13', 3, ?),
              ('s-om', ?, 'Citation chasing', 'BACKWARD_CITATION', 'OTHER_METHODS', 'Manual', '2026-11-20', 7, ?)`
    ).run(projectId, now, projectId, now);

    sqlite.prepare(
      `INSERT INTO import_batches (id, project_id, search_id, format, file_name, file_sha256, rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted, created_at)
       VALUES ('b-db', ?, 's-db', 'CSV', 'db.csv', 'sha-db', 3, 0, 0, 0, 3, ?),
              ('b-om', ?, 's-om', 'CSV', 'om.csv', 'sha-om', 7, 0, 0, 0, 7, ?)`
    ).run(projectId, now, projectId, now);

    const insSr = sqlite.prepare(`INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_row_json, created_at) VALUES (?, ?, ?, ?, ?, '{}', ?)`);
    const insRec = sqlite.prepare(`INSERT INTO records (id, project_id, title, title_norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`);
    const insSrc = sqlite.prepare(`INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, created_at) VALUES (?, ?, ?, ?, ?, 'PRIMARY', ?)`);
    const insDec = sqlite.prepare(`INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, created_at) VALUES (?, ?, ?, ?, 'STANDARD', 'INCLUDE', ?)`);
    const insRet = sqlite.prepare(`INSERT INTO retrieval_events (id, project_id, record_id, status, source, not_retrieved_reason, detail_json, created_at) VALUES (?, ?, ?, 'NOT_RETRIEVED', 'MANUAL', ?, '{}', ?)`);
    const insFile = sqlite.prepare(`INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, matched_by, created_at) VALUES (?, ?, ?, ?, ?, 'sha', 100, 'MANUAL', ?)`);

    const dbReasons: Array<string | null> = ['RETRIEVED', 'NO_ACCESS', 'UNLOCATABLE'];
    dbReasons.forEach((reason, i) => {
      const id = `db-${i}`;
      insSr.run(`sr-${id}`, projectId, 'b-db', i, id, now);
      insRec.run(id, projectId, `DB Study ${i}`, `db study ${i}`, now, now);
      insSrc.run(`rs-${id}`, projectId, 'b-db', `sr-${id}`, id, now);
      insDec.run(`hd1-${id}`, projectId, id, 'STAGE_1', now);
      if (reason === 'RETRIEVED') {
        insFile.run(`f-${id}`, projectId, id, `pdfs/${id}.pdf`, `${id}.pdf`, now);
        insDec.run(`hd2-${id}`, projectId, id, 'STAGE_2', now);
      } else {
        insRet.run(`re-${id}`, projectId, id, reason, now);
      }
    });

    const omReasons: Array<string | null> = ['RETRIEVED', 'BROKEN_DOI', 'NO_ACCESS', 'RETRACTED', 'UNLOCATABLE', 'OTHER', null];
    omReasons.forEach((reason, i) => {
      const id = `om-${i}`;
      insSr.run(`sr-${id}`, projectId, 'b-om', i, id, now);
      insRec.run(id, projectId, `OM Study ${i}`, `om study ${i}`, now, now);
      insSrc.run(`rs-${id}`, projectId, 'b-om', `sr-${id}`, id, now);
      insDec.run(`hd1-${id}`, projectId, id, 'STAGE_1', now);
      if (reason === 'RETRIEVED') {
        insFile.run(`f-${id}`, projectId, id, `pdfs/${id}.pdf`, `${id}.pdf`, now);
        insDec.run(`hd2-${id}`, projectId, id, 'STAGE_2', now);
      } else {
        insRet.run(`re-${id}`, projectId, id, reason, now);
      }
    });

    const flowRes = getPrismaFlowDiagram(container, projectId);
    expect(flowRes.ok).toBe(true);
    if (!flowRes.ok) return;

    const { metrics, svg } = flowRes.value;
    expect(metrics.fulltextReportsNotRetrieved).toBe(2);
    expect(metrics.fulltextNotRetrievedReasons).toEqual([
      { reason: 'Paywalled', count: 1 },
      { reason: 'UNLOCATABLE', count: 1 },
    ]);
    expect(metrics.otherMethodsReportsSought).toBe(7);
    expect(metrics.otherMethodsReportsNotRetrieved).toBe(6);
    expect(metrics.otherMethodsNotRetrievedReasons).toEqual([
      { reason: 'Paywalled', count: 1 },
      { reason: 'UNLOCATABLE', count: 1 },
      { reason: 'RETRACTED', count: 1 },
      { reason: 'BROKEN_DOI', count: 1 },
      { reason: 'OTHER', count: 1 },
      { reason: 'No reason recorded', count: 1 },
    ]);
    expect(metrics.reconciliation.isConsistent).toBe(true);
    expect(metrics.reconciliation.status).toBe('Consistent');
    expect(metrics.reconciliation.notRetrievedReasonsDiff).toBe(0);
    expect(metrics.reconciliation.otherNotRetrievedReasonsDiff).toBe(0);

    expect(svg).toContain('Reports not retrieved: n = 6');
    expect(svg).toContain('• Paywalled (n = 1)');
    expect(svg).toContain('• UNLOCATABLE (n = 1)');
    expect(svg).toContain('• RETRACTED (n = 1)');
    expect(svg).toContain('• BROKEN_DOI (n = 1)');
    expect(svg).toContain('• OTHER (n = 1)');
    expect(svg).toContain('• No reason recorded (n = 1)');

    const pdfRes = await getPrismaFlowPdf(container, projectId);
    expect(pdfRes.ok).toBe(true);
    if (pdfRes.ok) {
      const pdfText = await extractPdfText(pdfRes.value.pdfBytes);
      expect(pdfText).toContain('Reports not retrieved: n = 6');
      expect(pdfText).toContain('UNLOCATABLE (n = 1)');
      expect(pdfText).toContain('RETRACTED (n = 1)');
      expect(pdfText).toContain('BROKEN_DOI (n = 1)');
      expect(pdfText).toContain('No reason recorded (n = 1)');
    }

    const methodsRes = exportMethodsLog(container, projectId);
    expect(methodsRes.ok).toBe(true);
    if (methodsRes.ok) {
      const parsed = JSON.parse(methodsRes.value.json);
      expect(parsed.prismaFlow.otherMethods.reportsNotRetrieved).toBe(6);
      expect(parsed.prismaFlow.otherMethods.notRetrievedReasons).toEqual(metrics.otherMethodsNotRetrievedReasons);
      expect(parsed.prismaFlow.reconciliation.otherNotRetrievedReasonsDiff).toBe(0);
    }

    const bundleRes = await getReplicationBundle(container, projectId);
    expect(bundleRes.ok).toBe(true);
    if (bundleRes.ok) {
      const mLogBundle = JSON.parse(bundleRes.value.bundleFiles['methods_log.json']!);
      expect(mLogBundle.prismaFlow.otherMethods.notRetrievedReasons).toEqual(metrics.otherMethodsNotRetrievedReasons);
      expect(bundleRes.value.bundleFiles['prisma_2020_flow.svg']).toContain('• No reason recorded (n = 1)');
    }
  });
});
