import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';

function seedZoteroFixture(dbPath: string, pdfRoot: string, projectName: string): {
  readonly expectedHashes: Record<string, string>;
} {
  const db = new Database(dbPath);
  try {
    const project = db.prepare('SELECT id FROM projects WHERE name = ?').get(projectName) as { id: string } | undefined;
    if (!project) throw new Error(`Project "${projectName}" not found`);
    const projectId = project.id;
    const now = '2026-12-01T12:00:00.000Z';

    const recs = db.prepare('SELECT id, doi FROM records WHERE project_id = ?').all(projectId) as Array<{ id: string; doi: string | null }>;
    const byDoi = new Map(recs.map((r) => [r.doi ?? '', r.id]));
    const r1 = byDoi.get('10.1109/ZOT.001')!;
    const r2 = byDoi.get('10.1016/ZOT.002')!;
    const rExcl = byDoi.get('10.1016/ZOT.EXCL')!;

    const compId = '01M5EY8ES6TPZEVH61GNJBP4CP';
    const noPdfId = '01M5EY8ES6TPZEVH61NOPDF001';
    const expectedHashes: Record<string, string> = {};

    db.transaction(() => {
      db.prepare(
        `INSERT INTO records (id, project_id, primary_study_record_id, title, title_norm, abstract, authors, year, venue, document_type, doi, doi_norm, created_at, updated_at)
         VALUES (?, ?, ?, 'Companion Hardware Annex', 'companionhardwareannex', 'Companion abstract.', 'Müller, Hans; Smith, Jane', 2026, 'Computers and Electronics in Agriculture', 'Article', '10.1016/zot.comp', '10.1016/zot.comp', ?, ?),
                (?, ?, NULL, 'Conference Paper Without PDF or DOI', 'conferencepaperwithoutpdfordoi', 'Workshop paper.', 'Lee, Kevin', 2025, '2025 IEEE International Workshop on Twins', 'Conference Paper', NULL, NULL, ?, ?)`
      ).run(compId, projectId, r1, now, now, noPdfId, projectId, now, now);

      const insDec = db.prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, primary_code, all_codes_json, rationale, created_at)
         VALUES (?, ?, ?, ?, 'STANDARD', ?, ?, ?, 'E2E seed', ?)`
      );
      for (const id of [r1, r2, compId, noPdfId]) {
        insDec.run(crypto.randomUUID(), projectId, id, 'STAGE_1', 'INCLUDE', null, '[]', now);
        insDec.run(crypto.randomUUID(), projectId, id, 'STAGE_2', 'INCLUDE', null, '[]', now);
      }
      insDec.run(crypto.randomUUID(), projectId, rExcl, 'STAGE_1', 'INCLUDE', null, '[]', now);
      insDec.run(crypto.randomUUID(), projectId, rExcl, 'STAGE_2', 'EXCLUDE', 'EC-4', '["EC-4"]', now);

      const insFile = db.prepare(
        `INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 4, 'MANUAL', ?)`
      );
      const insCheck = db.prepare(
        `INSERT INTO file_checks (id, project_id, file_id, status, title_similarity, matched_rule, checked_at)
         VALUES (?, ?, ?, 'OK', 1.0, 'DOI_MATCH', ?)`
      );
      const insRet = db.prepare(
        `INSERT INTO retrieval_events (id, project_id, record_id, status, source, file_id, detail_json, created_at)
         VALUES (?, ?, ?, 'RETRIEVED', 'MANUAL', ?, '{}', ?)`
      );

      const pdfDir = path.join(pdfRoot, 'pdfs', projectId);
      fs.mkdirSync(pdfDir, { recursive: true });
      for (const id of [r1, r2, compId]) {
        const shortId = id.slice(-8);
        const rel = `pdfs/${projectId}/${shortId}.pdf`;
        const buf = Buffer.from(`%PDF-1.4\n% Fixture PDF for ${shortId}\n1 0 obj <<>> endobj\n%%EOF\n`);
        fs.writeFileSync(path.join(pdfRoot, rel), buf);
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        expectedHashes[shortId] = sha;
        const fid = crypto.randomUUID();
        insFile.run(fid, projectId, id, rel, `${shortId}.pdf`, sha, buf.byteLength, now);
        insCheck.run(crypto.randomUUID(), projectId, fid, now);
        insRet.run(crypto.randomUUID(), projectId, id, fid, now);
      }
    })();

    return { expectedHashes };
  } finally {
    db.close();
  }
}

test.describe('M5.55 Zotero Export (.zip)', () => {
  test('exports included.bib with byte-identical PDFs, companion GNJBP4CP, README.txt, and assessed scope', async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.55 Zotero Export');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.55 Zotero Export')).toBeVisible();

    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Source Database').selectOption('Scopus');
    await drawer.getByLabel('Search Arm').selectOption('S1');
    await drawer.getByLabel('Hits Reported').fill('3');
    await drawer.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("edge twin")');
    await drawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(drawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Document Type,EID,Volume,Issue,Page start,Page end',
      '"Smith, John (57201234567); Alice Doe","Edge Twin & Sensor_100%",2026,"IEEE Trans. Ind. Inf.","10.1109/ZOT.001","Primary abstract.","Article","2-s2.0-z1","14","2","100","112"',
      '"Chen, Wei","Agrivoltaic Twin Control",2026,"2026 IEEE International Conference on Smart Farming","10.1016/ZOT.002","Conf abstract.","Conference Paper","2-s2.0-z2","5","","15","20"',
      '"Brown, Sam","Excluded Simulation Study",2025,"Simulation Modelling","10.1016/ZOT.EXCL","Excluded abstract.","Article","2-s2.0-z3","9","1","1","9"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('zotero-e2e.csv');
    await page.getByLabel('Raw File Content').fill(csv);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 3 row\(s\)/)).toBeVisible();

    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-test.db';
    const pdfRoot = process.env.SLR_PDF_ROOT || 'data/e2e-pdfs';
    const { expectedHashes } = seedZoteroFixture(dbPath, pdfRoot, 'M5.55 Zotero Export');

    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(page.getByTestId('zotero-scope-select')).toHaveValue('included');

    const dlPromise = page.waitForEvent('download');
    await page.getByTestId('export-zotero-zip-btn').click();
    const dl = await dlPromise;
    expect(dl.suggestedFilename()).toMatch(/slr_zotero_included_\d{4}-\d{2}-\d{2}\.zip/);

    const zipBuf = fs.readFileSync((await dl.path())!);
    const entries = unzipSync(new Uint8Array(zipBuf));
    expect(entries['included.bib']).toBeDefined();
    expect(entries['README.txt']).toBeDefined();

    const bibText = new TextDecoder().decode(entries['included.bib']);
    const bibEntries = bibText.match(/^@(?:article|inproceedings)\{/gm) ?? [];
    expect(bibEntries).toHaveLength(4);
    expect(bibText).toContain('keywords = {SLR-included; GNJBP4CP; COMPANION}');
    expect(bibText).toContain('Companion of ');
    expect(bibText).not.toMatch(/(?:^|[\s{])[A-Za-z]:[\\/]|file:\/\/\/|\/Users\//);

    const pdfKeys = Object.keys(entries).filter((k) => k.startsWith('pdfs/') && k.endsWith('.pdf'));
    expect(pdfKeys).toHaveLength(3);
    for (const [shortId, expectedSha] of Object.entries(expectedHashes)) {
      const pdfData = entries[`pdfs/${shortId}.pdf`];
      expect(pdfData, `missing pdfs/${shortId}.pdf`).toBeDefined();
      const actualSha = crypto.createHash('sha256').update(Buffer.from(pdfData!)).digest('hex');
      expect(actualSha).toBe(expectedSha);
    }

    const readmeText = new TextDecoder().decode(entries['README.txt']);
    expect(readmeText).toContain("The PDFs are licensed full texts for the researcher's personal library. Do not redistribute or deposit them.");
    expect(readmeText).toContain('NOPDF001');
    console.log(
      `[M5.55 E2E] entries=${bibEntries.length} pdfsBundled=${pdfKeys.length} pdfsMissing=1 zipBytes=${zipBuf.byteLength}`
    );

    await page.getByTestId('zotero-scope-select').selectOption('assessed');
    const dlAssessedPromise = page.waitForEvent('download');
    await page.getByTestId('export-zotero-zip-btn').click();
    const dlAssessed = await dlAssessedPromise;
    const assessedEntries = unzipSync(new Uint8Array(fs.readFileSync((await dlAssessed.path())!)));
    expect(Object.keys(assessedEntries).sort()).toEqual(['README.txt', 'fulltext_assessed.bib']);
    const assessedBib = new TextDecoder().decode(assessedEntries['fulltext_assessed.bib']);
    expect((assessedBib.match(/^@(?:article|inproceedings)\{/gm) ?? [])).toHaveLength(5);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
    const axeLight = await new AxeBuilder({ page }).analyze();
    expect(axeLight.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const axeDark = await new AxeBuilder({ page }).analyze();
    expect(axeDark.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });
});
