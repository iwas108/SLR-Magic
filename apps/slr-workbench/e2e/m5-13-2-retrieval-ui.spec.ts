import path from 'node:path';
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('M5.13.2 Retrieval UI Cleanup E2E', () => {
  test('Settings Retrieval tab, status chip, Add PDFs split button, Import drawer grouping, and breadcrumb fix', async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create fresh project
    const projectName = `M5.13.2 Retrieval UI Project ${Date.now()}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();

    // 2. Load and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Import record via Searches
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const addDrawer = page.getByRole('dialog');
    await expect(addDrawer).toBeVisible();
    await addDrawer.getByLabel('Source Database').selectOption('Scopus');
    await addDrawer.getByLabel('Search Arm').selectOption('S1');
    await addDrawer.getByLabel('Hits Reported').fill('1');
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE("Digital Twin Crop Monitoring")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = [
      'Authors,Title,Year,Source title,DOI,Abstract,Document Type',
      '"Fisher, B.","Digital Twin Crop Monitoring Empirical Study",2026,"Agr. Syst.","10.1016/M5132.001","Empirical telemetry study.","Article"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('scopus-m5-13-2.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 1 row\(s\)/)).toBeVisible();

    // Run Stage 1 to Include the record so it is sought for retrieval
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const runDrawer = page.getByRole('dialog');
    await runDrawer.getByLabel('Screening provider').selectOption('MOCK');
    await runDrawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(runDrawer.getByText(/Target records/)).toBeVisible();
    await runDrawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText('1/1 done')).toBeVisible({ timeout: 30000 });

    // 4. Configure Unpaywall in Settings
    await page.getByRole('button', { name: 'Settings & Vault' }).click();
    const settingsDrawer = page.getByRole('dialog');
    await expect(settingsDrawer).toBeVisible();
    await page.getByTestId('settings-tab-retrieval').click();
    await expect(page.getByTestId('retrieval-settings-form')).toBeVisible();

    const unpaywallToggle = page.getByTestId('enable-unpaywall-toggle');
    if (!(await unpaywallToggle.isChecked())) {
      await unpaywallToggle.check();
    }
    await page.getByTestId('unpaywall-email-input').fill('researcher@institution.edu');
    await page.getByTestId('save-retrieval-settings-btn').click();
    await expect(page.getByTestId('unpaywall-saved-notice')).toHaveText('Saved · lookups enabled');
    await page.keyboard.press('Escape');

    // 5. Navigate to Full texts workbench
    await page.getByRole('link', { name: /Full texts/ }).click();
    await expect(page.getByRole('heading', { name: 'Full texts' })).toBeVisible();

    // Check status chip shows "Unpaywall: on · r…@institution.edu"
    const statusChip = page.getByTestId('unpaywall-status-chip');
    await expect(statusChip).toBeVisible();
    await expect(statusChip).toContainText('Unpaywall: on · r…@institution.edu');

    // Check header badge uses "retrieved" instead of "found"
    await expect(page.getByText(/1 sought · 0 retrieved/)).toBeVisible();

    // Check breadcrumb shows only "Full texts" (no truncated ID on list)
    const breadcrumbNav = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(breadcrumbNav.getByText('Full texts')).toBeVisible();
    await expect(breadcrumbNav.getByText(/01[0-9A-Z]{6}/)).not.toBeVisible();

    // Check "…" menu no longer has Bulk Folder / Unpaywall
    await page.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Bulk Folder' })).not.toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Unpaywall' })).not.toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Export PDFish queue (CSV)' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Test "Change" link on status chip opens Settings -> Retrieval
    await page.getByTestId('unpaywall-status-change-link').click();
    await expect(page.getByTestId('retrieval-settings-form')).toBeVisible();
    await page.keyboard.press('Escape');

    // 6. Test Add PDFs -> Import drawer with a seeded <record_id>.pdf
    // Retrieve the record ID from the table
    const recordCell = page.getByRole('table').getByText(/Digital Twin Crop Monitoring/);
    await expect(recordCell).toBeVisible();
    await recordCell.click();

    // Check URL has ?record=... and breadcrumb now shows record ID
    await expect(page).toHaveURL(/[?&]record=/);
    const activeUrl = new URL(page.url());
    const recordId = activeUrl.searchParams.get('record')!;
    expect(recordId).toBeTruthy();
    await expect(breadcrumbNav.getByText(recordId.slice(0, 8))).toBeVisible();

    // Seed test PDF named <record_id>.pdf into isolated test pdf_library
    const pdfRoot = process.env.SLR_PDF_ROOT
      ? path.resolve(process.env.SLR_PDF_ROOT)
      : path.join(process.cwd(), 'data', 'e2e-pdfs');
    const tmpFolder = path.join(pdfRoot, 'pdf_library');
    fs.mkdirSync(tmpFolder, { recursive: true });
    const dummyPdf = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\nxref\n0 4\n0000000000 65535 f\n0000000009 00000 n\n0000000058 00000 n\n0000000115 00000 n\ntrailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF';
    fs.writeFileSync(path.join(tmpFolder, `${recordId}.pdf`), dummyPdf);

    // Click "Add PDFs" -> "Import from pdf_library"
    await page.getByTestId('add-pdfs-split-button').click();
    await page.getByTestId('add-pdfs-import-library').click();

    // Drawer opens and scans pdf_library
    await expect(page.getByText('Import from pdf_library')).toBeVisible();
    await expect(page.getByText('Folder: pdf_library/ (read-only)')).toBeVisible();
    await expect(page.getByText('Put PDFs named <record_id>.pdf directly in this folder.')).toBeVisible();

    // The seeded <record_id>.pdf appears under "Matched by record ID"
    const recordIdGroup = page.getByTestId('import-group-recordIdMatches');
    await expect(recordIdGroup).toBeVisible();
    await expect(recordIdGroup.getByText(`${recordId}.pdf`)).toBeVisible();

    // Click "Attach 1 record-ID match"
    const attachBtn = page.getByTestId('attach-record-id-matches-btn');
    await expect(attachBtn).toBeVisible();
    await expect(attachBtn).toContainText('Attach 1 record-ID match');
    await attachBtn.click();

    // After accepting: summary is shown with link to Retrieval progress
    const summaryCard = page.getByTestId('import-acceptance-summary');
    await expect(summaryCard).toBeVisible();
    await expect(summaryCard.getByText('Attached 1 full-text report(s)')).toBeVisible();

    // Close drawer
    await page.keyboard.press('Escape');

    // Verify retrieved count increased: "1 sought · 1 retrieved"
    await expect(page.getByText(/1 sought · 1 retrieved/)).toBeVisible();

    // 7. Test Retrieval progress view has the status chip and Add PDFs
    await page.getByRole('button', { name: 'Retrieval progress' }).click();
    await expect(page).toHaveURL(/view=progress/);
    await expect(page.getByTestId('unpaywall-status-chip')).toBeVisible();
    await expect(page.getByTestId('add-pdfs-split-button')).toBeVisible();

    // Clean up seeded test file
    try {
      fs.unlinkSync(path.join(tmpFolder, `${recordId}.pdf`));
    } catch {
      // Ignore
    }

    // Capture screenshot
    await captureAndVerifyScreen(page, 'fulltexts-m5-13-2-cleanup', 'M5.13.2 Retrieval UI cleanup with Add PDFs and Unpaywall status chip');
  });
});
