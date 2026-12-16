import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { generate520RecordsCsv } from '../test-support/demo/dev-demo-generator';
import { captureScreenshot } from './helpers/screenshot-helper';

test.describe('Milestone M4.5 E2E — Review Source, Local PDF Streaming & Navigation', () => {
  test('Review source streaming, empty search state, breadcrumbs, and URL sync', async ({
    page,
  }) => {
    test.setTimeout(360000);
    const tmpFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m4-5-e2e-'));

    // Create a 2-page sample PDF
    const samplePdfPath = path.join(tmpFolder, 'sample-study-article.pdf');
    const sampleDoc = await PDFDocument.create();
    const font = await sampleDoc.embedFont(StandardFonts.Helvetica);
    const p1 = sampleDoc.addPage([600, 800]);
    p1.drawText('Sample Full Text Article Title\n\nSection 1: Introduction', {
      font,
      size: 14,
      x: 50,
      y: 750,
    });
    p1.drawText('This is the introductory text of the research report.', {
      font,
      size: 11,
      x: 50,
      y: 700,
    });
    const p2 = sampleDoc.addPage([600, 800]);
    p2.drawText('Section 2: Methods and Evaluation', {
      font,
      size: 14,
      x: 50,
      y: 750,
    });
    const pdfRaw = await sampleDoc.save();
    fs.writeFileSync(samplePdfPath, Buffer.from(pdfRaw));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.request.patch('/api/system/status', { data: { theme: 'light' } });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // 1. Create fresh project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M4.5 Verification Project');
    await page.getByLabel('Description (optional)').fill('E2E verification of M4.5');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M4.5 Verification Project')).toBeVisible();

    // 2. Seed initial protocol v1.0.0 and freeze it
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Create search and import records
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('520');
    await page.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("digital twin" AND "review")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = generate520RecordsCsv();
    await page.getByLabel('Import File Name').fill('m4-5-records.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 520 row\(s\)/)).toBeVisible();

    // 4. Run Stage 1 Mock screening
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const runDrawer = page.getByRole('dialog');
    await runDrawer.locator('#run-provider-select').selectOption('MOCK');
    await runDrawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await runDrawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText(/Started Stage 1 run/i)).toBeVisible({ timeout: 60000 });
    await expect(page.getByText('520/520 done')).toBeVisible({ timeout: 60000 });

    // 5. Attach PDF in Full texts screen
    await page.getByRole('link', { name: /Full texts/ }).click();
    await expect(page.getByRole('heading', { name: /Full texts/i, level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Bidirectional Digital Twin for Robotic Drip Irrigation Scheduling' }).click();
    const choosePdfInput = page.getByLabel('Choose PDF full text');
    await choosePdfInput.setInputFiles(samplePdfPath);
    const attachBtn = page.getByRole('button', { name: 'Attach Full Text' });
    await expect(attachBtn).toBeVisible({ timeout: 15000 });
    await attachBtn.click();
    await expect(page.getByText(/Attached full-text report to record/)).toBeVisible({ timeout: 20000 });

    // 6. Navigate to Review screen
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Stage 1 Screening Review Queue', level: 1 })).toBeVisible();

    // Verify Protocol dropdown shows frozen status
    const protoSelect = page.getByLabel('Select Protocol Version');
    await expect(protoSelect).toBeVisible();
    const protoText = await protoSelect.textContent();
    expect(protoText).toContain('(frozen)');

    // Expand review queue
    const expandBtn = page.getByRole('button', { name: 'Expand review queue' });
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
    }
    await expect(page.getByText(/Record 1 of/i)).toBeVisible();

    // Test Empty Search State (non-locking layout)
    const searchInput = page.getByLabel('Search review queue');
    await searchInput.fill('xyznonexistentquery999');
    await searchInput.press('Enter');
    await expect(page.getByText('No records match the current view')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clear search' })).toBeVisible();

    // Capture empty search screenshots
    await captureScreenshot(page, 'review-empty-search-1440x900-light.png', 'm4-5-review-source.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await captureScreenshot(page, 'review-empty-search-1440x900-dark.png', 'm4-5-review-source.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Click "Clear search" -> queue is restored
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(page.getByText(/Record 1 of/i)).toBeVisible();

    // Select the record with attached PDF
    await page.getByRole('button', { name: 'Bidirectional Digital Twin for Robotic Drip Irrigation Scheduling' }).click();
    await page.getByRole('tab', { name: 'Full text' }).click();
    await expect(page.getByText('Page 1 of')).toBeVisible();

    // Switch to PDF tab
    await page.getByRole('tab', { name: 'PDF' }).click();
    await expect(page.locator('[data-testid="pdf-canvas-viewer-container"]')).toBeVisible();
    await page.getByRole('button', { name: 'Native view' }).click();
    const pdfIframe = page.locator('iframe[title="PDF document viewer"]');
    await expect(pdfIframe).toBeVisible();
    const iframeSrc = await pdfIframe.getAttribute('src');
    expect(iframeSrc).toContain('/api/projects/');
    expect(iframeSrc).toContain('/fulltexts/files/');

    // Test Open PDF button href
    const openPdfBtn = page.getByRole('link', { name: 'Open PDF' });
    await expect(openPdfBtn).toBeVisible();
    const openPdfHref = await openPdfBtn.getAttribute('href');
    expect(openPdfHref).toContain('/fulltexts/files/');

    // Capture review PDF embedded screenshots
    await captureScreenshot(page, 'review-pdf-embedded-1440x900-light.png', 'm4-5-review-source.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await captureScreenshot(page, 'review-pdf-embedded-1440x900-dark.png', 'm4-5-review-source.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Test direct fetch on local PDF route: returns 200/206
    const pdfResponse = await page.request.get(openPdfHref!);
    expect(pdfResponse.status()).toBe(200);
    expect(pdfResponse.headers()['content-type']).toBe('application/pdf');

    // Save human decision and verify protocol version in decision summary
    await page.getByRole('button', { name: /Save Human Decision/ }).click();
    await expect(page.getByText(/Saved human decision/i)).toBeVisible();
    await expect(page.getByText(/Last: Include \(v1\.0\.0\)/)).toBeVisible();

    // Verify missing record notice in URL state
    const currentUrl = page.url();
    const currentRecordId = new URL(currentUrl).searchParams.get('record');
    expect(currentRecordId).toBeTruthy();
    await page.goto(`/?screen=review&filter=EXCLUDE&record=${currentRecordId}`);
    await expect(page.getByText(new RegExp(`Record ${currentRecordId} is not in the current`, 'i'))).toBeVisible();
    await page.getByRole('button', { name: 'Show in All screened' }).click();
    await expect(page.getByText(new RegExp(`Record ${currentRecordId} is not in the current`, 'i'))).not.toBeVisible();

    // 7. Test Breadcrumbs and URL sync on Runs screen
    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Screening & Extraction Runs', level: 1 })).toBeVisible();
    const runRow = page.getByRole('row').filter({ hasText: 'mock-stage1' }).first();
    await runRow.click();
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByText('Runs')).toBeVisible();

    // Capture runs breadcrumbs screenshots
    await captureScreenshot(page, 'runs-breadcrumbs-1440x900-light.png', 'm4-5-review-source.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await captureScreenshot(page, 'runs-breadcrumbs-1440x900-dark.png', 'm4-5-review-source.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Clean up temporary folder
    fs.rmSync(tmpFolder, { recursive: true, force: true });
  });
});
