import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetZoteroExportZip } from '@/api/reporting-zotero-zip-handler';
import { createReplicationBundleZipStream } from '@/application/use-cases/replication-bundle-zip';
import { createZoteroExportZipStream, MAX_ZOTERO_ZIP32_BYTES } from '@/application/use-cases/zotero-export-zip';
import { ZOTERO_LICENSE_NOTICE } from '@/domain/reporting/zotero-export-readme';
import { createContainer, type AppContainer } from '@/infra/container';

async function streamToUint8Array(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  const total = chunks.reduce((s, c) => s + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function seedProjectFixture(sqlite: AppContainer['sqlite']): {
  readonly projectId: string;
  readonly pvId: string;
  readonly incPrimaryId: string;
  readonly incCompanionId: string;
} {
  const now = '2026-12-01T12:00:00.000Z';
  const projectId = 'proj-m555-0001';
  const pvId = 'pv-m555-0001';
  const incPrimaryId = '01M5EY8ES6TPZEVH61PRIMARY1';
  const incCompanionId = '01M5EY8ES6TPZEVH61GNJBP4CP';
  const noPdfRecId = '01M5EY8ES6TPZEVH61NOPDF001';
  const exclRecId = '01M5EY8ES6TPZEVH61EXCL0001';

  sqlite.prepare(`INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, 'M5.55 Export Test', 'test', ?, ?)`).run(projectId, now, now);
  const promptsJson = JSON.stringify({
    stage1: { systemPrompt: 's1', userPrompt: 'u1' },
    stage2: { systemPrompt: 's2', userPrompt: 'u2' },
    stage3: { systemPrompt: 's3', userPrompt: 'u3' },
    stage4: { systemPrompt: 's4', userPrompt: 'u4' },
  });
  const schemasJson = JSON.stringify({ stage1: {}, stage2: {}, stage3: {}, stage4: {} });
  const codebookJson = JSON.stringify({ codebook_version: '1.0.0', global_rules: [], fields: [] });
  sqlite.prepare(
    `INSERT INTO protocol_versions (id, project_id, version_number, semver, status, criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json, content_sha256, created_at, frozen_at)
     VALUES (?, ?, 1, '1.0.0', 'FROZEN', '[{"code":"EC-4","title":"No edge"}]', ?, ?, ?, '{"highMin":6,"moderateMin":4}', 'sha-pv', ?, ?)`
  ).run(pvId, projectId, promptsJson, schemasJson, codebookJson, now, now);
  sqlite.prepare(
    `INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, created_at)
     VALUES ('s-scopus', ?, 'Scopus', 'S1', 'DATABASES', 'API', '2026-12-01', 4, ?)`
  ).run(projectId, now);
  sqlite.prepare(
    `INSERT INTO import_batches (id, project_id, search_id, format, file_name, file_sha256, rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted, created_at)
     VALUES ('b-scopus', ?, 's-scopus', 'CSV', 'scopus.csv', 'sha-b', 4, 0, 0, 0, 4, ?)`
  ).run(projectId, now);

  const insRec = sqlite.prepare(
    `INSERT INTO records (id, project_id, primary_study_record_id, title, title_norm, abstract, authors, year, venue, document_type, doi, doi_norm, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insRec.run(incPrimaryId, projectId, null, 'Edge Twin & Control_100%', 'edgetwin', 'Primary abs.', 'Smith, John (57201234567); Alice Doe', 2026, 'Computers and Electronics in Agriculture', 'Article', '10.1016/j.compag.2026.01', '10.1016/j.compag.2026.01', now, now);
  insRec.run(incCompanionId, projectId, incPrimaryId, 'Companion Hardware Annex', 'companion', 'Comp abs.', 'Müller, Hans', 2026, 'Computers and Electronics in Agriculture', 'Article', '10.1016/j.compag.2026.02', '10.1016/j.compag.2026.02', now, now);
  insRec.run(noPdfRecId, projectId, null, 'No PDF Conference Study', 'nopdfconferencestudy', 'Conf abs.', 'Lee, K.', 2025, '2025 IEEE International Conference on Twins', 'Conference Paper', null, null, now, now);
  insRec.run(exclRecId, projectId, null, 'Excluded Simulation Study', 'excludedsim', 'Excl abs.', 'Brown, S.', 2024, 'Simulation Modelling', 'Article', '10.1016/j.sim.2024.01', '10.1016/j.sim.2024.01', now, now);

  const insDec = sqlite.prepare(
    `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, primary_code, all_codes_json, rationale, created_at)
     VALUES (?, ?, ?, ?, 'STANDARD', ?, ?, ?, 'ok', ?)`
  );
  for (const id of [incPrimaryId, incCompanionId, noPdfRecId]) {
    insDec.run(crypto.randomUUID(), projectId, id, 'STAGE_1', 'INCLUDE', null, '[]', now);
    insDec.run(crypto.randomUUID(), projectId, id, 'STAGE_2', 'INCLUDE', null, '[]', now);
  }
  insDec.run(crypto.randomUUID(), projectId, exclRecId, 'STAGE_1', 'INCLUDE', null, '[]', now);
  insDec.run(crypto.randomUUID(), projectId, exclRecId, 'STAGE_2', 'EXCLUDE', 'EC-4', '["EC-4"]', now);

  sqlite.prepare(`INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_row_json, created_at) VALUES ('sr-meta', ?, 'b-scopus', 1, ?, ?)`).run(
    projectId,
    JSON.stringify({ Volume: '19', Issue: '4', 'Page start': '10', 'Page end': '22', Link: 'file:///C:/Users/secret/a.pdf' }),
    now
  );
  sqlite.prepare(`INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, created_at) VALUES ('rs-meta', ?, 'b-scopus', 'sr-meta', ?, 'PRIMARY', ?)`).run(
    projectId, incPrimaryId, now
  );

  return { projectId, pvId, incPrimaryId, incCompanionId };
}

describe('M5.55 Zotero export ZIP', () => {
  let container: AppContainer;
  let tempPdfRoot: string;
  let prevPdfRoot: string | undefined;

  beforeEach(async () => {
    prevPdfRoot = process.env.SLR_PDF_ROOT;
    tempPdfRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m555-pdfs-'));
    process.env.SLR_PDF_ROOT = tempPdfRoot;
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
    if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
    else process.env.SLR_PDF_ROOT = prevPdfRoot;
    fs.rmSync(tempPdfRoot, { recursive: true, force: true });
  });

  it('exports included.bib, byte-identical original PDFs (including companion GNJBP4CP), and README.txt', async () => {
    const { projectId, pvId, incPrimaryId, incCompanionId } = seedProjectFixture(container.sqlite);
    const now = '2026-12-01T12:00:00.000Z';
    const pdfDir = path.join(tempPdfRoot, 'pdfs', projectId);
    fs.mkdirSync(pdfDir, { recursive: true });

    const primaryPdfBytes = Buffer.from('%PDF-1.4\n% Primary full-text bytes\n1 0 obj <<>> endobj\n%%EOF\n');
    const primarySha = crypto.createHash('sha256').update(primaryPdfBytes).digest('hex');
    const primaryRel = `pdfs/${projectId}/primary.pdf`;
    fs.writeFileSync(path.join(tempPdfRoot, primaryRel), primaryPdfBytes);

    const compPdfBytes = Buffer.from('%PDF-1.4\n% Companion GNJBP4CP bytes\n1 0 obj <<>> endobj\n%%EOF\n');
    const compSha = crypto.createHash('sha256').update(compPdfBytes).digest('hex');
    const compRel = `pdfs/${projectId}/companion.pdf`;
    fs.writeFileSync(path.join(tempPdfRoot, compRel), compPdfBytes);

    const derivRel = `pdfs/${projectId}/derived/primary_150_Q80.pdf`;
    fs.mkdirSync(path.dirname(path.join(tempPdfRoot, derivRel)), { recursive: true });
    fs.writeFileSync(path.join(tempPdfRoot, derivRel), Buffer.from('%PDF-1.4\n% Derived copy\n%%EOF\n'));

    container.sqlite.prepare(
      `INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at)
       VALUES (?, ?, ?, ?, 'primary.pdf', ?, ?, 10, 'MANUAL', ?),
              (?, ?, ?, ?, 'companion.pdf', ?, ?, 8, 'MANUAL', ?)`
    ).run(
      'f-prim', projectId, incPrimaryId, primaryRel, primarySha, primaryPdfBytes.byteLength, now,
      'f-comp', projectId, incCompanionId, compRel, compSha, compPdfBytes.byteLength, now
    );
    container.sqlite.prepare(
      `INSERT INTO file_checks (id, project_id, file_id, status, title_similarity, matched_rule, checked_at)
       VALUES ('fc-prim', ?, 'f-prim', 'OK', 1.0, 'DOI_MATCH', ?),
              ('fc-comp', ?, 'f-comp', 'OK', 1.0, 'DOI_MATCH', ?)`
    ).run(projectId, now, projectId, now);
    container.sqlite.prepare(
      `INSERT INTO file_derivatives (id, project_id, record_id, original_file_id, original_sha256, derived_sha256, derived_rel_path, original_size_bytes, derived_size_bytes, page_count, method, status, created_at)
       VALUES ('fd-prim', ?, ?, 'f-prim', ?, 'deadbeef', ?, 60000000, 1000, 10, 'NODE_IMAGE_DOWNSAMPLE', 'CONFIRMED', ?)`
    ).run(projectId, incPrimaryId, primarySha, derivRel, now);

    const res = await handleGetZoteroExportZip(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/zotero/zip?scope=included&protocolVersionId=${pvId}`),
      container
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');

    const entries = unzipSync(await streamToUint8Array(res.body!));
    expect(entries['included.bib']).toBeDefined();
    expect(entries['README.txt']).toBeDefined();
    expect(entries['pdfs/PRIMARY1.pdf']).toBeDefined();
    expect(entries['pdfs/GNJBP4CP.pdf']).toBeDefined();
    expect(entries['pdfs/NOPDF001.pdf']).toBeUndefined();

    expect(crypto.createHash('sha256').update(entries['pdfs/PRIMARY1.pdf']!).digest('hex')).toBe(primarySha);
    expect(crypto.createHash('sha256').update(entries['pdfs/GNJBP4CP.pdf']!).digest('hex')).toBe(compSha);

    const bibText = new TextDecoder().decode(entries['included.bib']);
    expect(bibText.match(/^@(?:article|inproceedings)\{/gm) ?? []).toHaveLength(3);
    expect(bibText).toContain('volume = {19}');
    expect(bibText).toContain('number = {4}');
    expect(bibText).toContain('pages = {10--22}');
    expect(bibText).toContain('@inproceedings{NOPDF001,');
    expect(bibText).toContain('keywords = {SLR-included; GNJBP4CP; COMPANION}');
    expect(bibText).toContain('Companion of PRIMARY1');
    expect(bibText).not.toContain('C:\\');
    expect(bibText).not.toContain('file:///');
    expect(bibText).not.toContain('file = {pdfs/NOPDF001.pdf}');

    const readmeText = new TextDecoder().decode(entries['README.txt']);
    expect(readmeText).toContain(ZOTERO_LICENSE_NOTICE);
    expect(readmeText).toContain('NOPDF001');
    expect(readmeText).toContain('no PDF attached');

    const assessedRes = await handleGetZoteroExportZip(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/zotero/zip?scope=assessed&protocolVersionId=${pvId}`),
      container
    );
    expect(assessedRes.status).toBe(200);
    const assessedEntries = unzipSync(await streamToUint8Array(assessedRes.body!));
    expect(Object.keys(assessedEntries).sort()).toEqual(['README.txt', 'fulltext_assessed.bib']);
    const assessedBib = new TextDecoder().decode(assessedEntries['fulltext_assessed.bib']);
    expect(assessedBib.match(/^@(?:article|inproceedings)\{/gm) ?? []).toHaveLength(4);

    const bundleRes = await createReplicationBundleZipStream(container, projectId, { protocolVersionId: pvId });
    expect(bundleRes.ok).toBe(true);
    if (bundleRes.ok) {
      const bundleEntries = unzipSync(await streamToUint8Array(bundleRes.value.stream));
      expect(Object.keys(bundleEntries).some((k) => k.startsWith('pdfs/'))).toBe(false);
      expect(new TextDecoder().decode(bundleEntries['README.md']).toLowerCase()).not.toContain('zotero');
    }
  });

  it('enforces isolated SLR_PDF_ROOT, 404 on unknown project, and 3.8 GiB ZIP32 ceiling', async () => {
    delete process.env.SLR_PDF_ROOT;
    const { projectId } = seedProjectFixture(container.sqlite);
    const noRootRes = await createZoteroExportZipStream(container, projectId, { scope: 'included' });
    expect(noRootRes.ok).toBe(false);

    process.env.SLR_PDF_ROOT = tempPdfRoot;
    const missingProj = await handleGetZoteroExportZip(
      'nonexistent',
      new Request('http://127.0.0.1/api/projects/nonexistent/reports/zotero/zip'),
      container
    );
    expect(missingProj.status).toBe(404);
    expect(MAX_ZOTERO_ZIP32_BYTES).toBe(3_800_000_000);
  });
});
