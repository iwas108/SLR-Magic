import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, rgb } from 'pdf-lib';
import { expect, test } from '@playwright/test';

async function createRealOversizedPdf(filePath: string): Promise<{ sha256: string; sizeBytes: number }> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Build one 1800x1800 smooth photo RGB buffer (~9.72 MB raw), share/embed 6 pages => ~58.3 MB (> 50 MiB)
  const w = 1800;
  const h = 1800;
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      raw[i * 3] = Math.round(127 + 120 * Math.sin(x / 35) * Math.cos(y / 35));
      raw[i * 3 + 1] = Math.round(127 + 120 * Math.sin(x / 55 + 1));
      raw[i * 3 + 2] = Math.round(127 + 120 * Math.cos(y / 45 + 2));
    }
  }

  for (let p = 0; p < 6; p += 1) {
    const page = doc.addPage([612, 792]);
    page.drawText(`Oversized Study Page ${p + 1}. Runtime latency and memory benchmark.`, {
      x: 50,
      y: 740,
      size: 12,
      font,
      color: rgb(0, 0, 0),
    });
    const imgDict = doc.context.obj({
      Type: PDFName.of('XObject'),
      Subtype: PDFName.of('Image'),
      Width: w,
      Height: h,
      ColorSpace: PDFName.of('DeviceRGB'),
      BitsPerComponent: 8,
    });
    const imgRef = doc.context.register(PDFRawStream.of(imgDict, raw));
    page.node.set(
      PDFName.of('Resources'),
      doc.context.obj({
        Font: { F1: font.ref },
        XObject: { [`Im${p + 1}`]: imgRef },
      })
    );
  }

  const bytes = await doc.save({ useObjectStreams: false });
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, bytes);
  return {
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    sizeBytes: bytes.byteLength,
  };
}

async function seedOversizedRecord(dbPath: string, projectName: string) {
  const db = new Database(dbPath);
  try {
    const project = db.prepare('SELECT id FROM projects WHERE name = ?').get(projectName) as { id: string } | undefined;
    if (!project) throw new Error(`Project ${projectName} not found`);
    const projectId = project.id;

    const record = db.prepare('SELECT id FROM records WHERE project_id = ? LIMIT 1').get(projectId) as { id: string } | undefined;
    if (!record) throw new Error('Record not found');
    const recordId = record.id;

    const pdfRoot = process.env.SLR_PDF_ROOT || 'data/e2e-pdfs';
    const relPath = `pdfs/${projectId}/oversized-e2e.pdf`;
    const absPath = path.resolve(pdfRoot, relPath);
    const { sha256, sizeBytes } = await createRealOversizedPdf(absPath);

    const now = '2026-11-16T10:00:00.000Z';
    db.prepare(
      'INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, primary_code, all_codes_json, rationale, created_at) VALUES (?, ?, ?, \'STAGE_1\', \'STANDARD\', \'INCLUDE\', \'NONE\', \'[]\', \'Include for Stage 2\', ?)'
    ).run(`hd-s1-${recordId}`, projectId, recordId, now);

    db.prepare(
      'INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 6, \'MANUAL\', ?)'
    ).run('f-m533-e2e', projectId, recordId, relPath, 'oversized-e2e.pdf', sha256, sizeBytes, now);

    db.prepare(
      'INSERT INTO file_check_decisions (id, project_id, file_id, action, note, actor, created_at) VALUES (?, ?, ?, \'CONFIRM\', \'Confirmed\', \'researcher\', ?)'
    ).run('fcd-m533-e2e', projectId, 'f-m533-e2e', now);

    const textsDbPath = dbPath.replace(/\.db$/, '_texts.db');
    if (fs.existsSync(textsDbPath)) {
      const tdb = new Database(textsDbPath);
      try {
        for (let p = 1; p <= 6; p += 1) {
          const text = `Oversized Study Page ${p}. Runtime latency and memory benchmark.`;
          tdb.prepare(
            'INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, ?, 2, ?, ?, ?)'
          ).run(`ft-m533-${p}`, projectId, 'f-m533-e2e', p, text, text, now);
        }
      } finally {
        tdb.close();
      }
    }

    return { projectId, recordId };
  } finally {
    db.close();
  }
}

test.describe('M5.33 Oversized PDF Preparation, Side-by-Side Review, and NOT_ASSESSED_ONLY Run', () => {
  test('prepares >50MiB PDF, rejects then re-prepares & confirms in side-by-side view, and runs NOT_ASSESSED_ONLY', async ({ page }) => {
    test.setTimeout(120000);
    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-test.db';
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.33 Oversized PDF E2E');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.33 Oversized PDF E2E')).toBeVisible();

    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const addDrawer = page.getByRole('dialog');
    await addDrawer.getByLabel('Source Database').selectOption('Scopus');
    await addDrawer.getByLabel('Search Arm').selectOption('S1');
    await addDrawer.getByLabel('Hits Reported').fill('1');
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("m533")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Author A","Oversized Study Paper",2025,"J","10.1/m533","Abs","k","k","Article","1","0"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('m533.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 1 row\(s\)/i)).toBeVisible({ timeout: 15000 });

    const { recordId } = await seedOversizedRecord(dbPath, 'M5.33 Oversized PDF E2E');

    await page.getByRole('link', { name: /Full texts/ }).click();
    await page.getByTestId('open-prepare-oversized-btn').click();
    const prepDialog = page.getByTestId('oversized-pdf-prep-dialog');
    await expect(prepDialog).toBeVisible();
    await expect(prepDialog.getByText('oversized-e2e.pdf')).toBeVisible();
    await expect(prepDialog.getByTestId('prepare-all-oversized-btn')).toBeVisible();

    // Prepare -> opens side-by-side review automatically
    await prepDialog.getByTestId(`prepare-oversized-${recordId}`).click();
    const reviewDialog = page.getByTestId('derivative-review-dialog');
    await expect(reviewDialog).toBeVisible({ timeout: 30000 });
    await expect(reviewDialog.getByTestId('derivative-validation-gates')).toContainText('Pages PASS');
    await expect(reviewDialog.getByTestId('replaced-images-table')).toBeVisible();

    // Verify synchronised page navigation without feedback-loop flicker
    const origPane = reviewDialog.getByTestId('side-by-side-original');
    const derivPane = reviewDialog.getByTestId('side-by-side-derived');
    await origPane.getByRole('button', { name: 'Next page' }).click();
    await expect(reviewDialog.getByText(/Synchronised page 2\b/)).toBeVisible();
    await page.waitForTimeout(400);
    await expect(reviewDialog.getByText(/Synchronised page 2\b/)).toBeVisible();
    await derivPane.getByRole('button', { name: 'Next page' }).click();
    await expect(reviewDialog.getByText(/Synchronised page 3\b/)).toBeVisible();
    await derivPane.getByRole('button', { name: 'Previous page' }).click();
    await expect(reviewDialog.getByText(/Synchronised page 2\b/)).toBeVisible();
    await origPane.getByRole('button', { name: 'Previous page' }).click();
    await expect(reviewDialog.getByText(/Synchronised page 1\b/)).toBeVisible();

    // Reject first
    await reviewDialog.getByTestId('reject-derivative-btn').click();
    await expect(reviewDialog).not.toBeVisible();
    await expect(prepDialog.getByText('REJECTED', { exact: true })).toBeVisible();

    // Re-prepare and Confirm
    await prepDialog.getByTestId(`prepare-oversized-${recordId}`).click();
    await expect(reviewDialog).toBeVisible({ timeout: 30000 });
    await reviewDialog.getByTestId('confirm-derivative-btn').click();
    await expect(reviewDialog).not.toBeVisible();
    await expect(prepDialog.getByText('CONFIRMED', { exact: true })).toBeVisible();
    await prepDialog.getByRole('button', { name: 'Close' }).click();

    // Verify NOT_ASSESSED_ONLY scope appears in New Run form
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New run' }).click();
    const scopeSelect = page.locator('#run-scope-select');
    await expect(scopeSelect).toBeVisible();
    await scopeSelect.selectOption('NOT_ASSESSED_ONLY');
    await expect(scopeSelect).toHaveValue('NOT_ASSESSED_ONLY');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
