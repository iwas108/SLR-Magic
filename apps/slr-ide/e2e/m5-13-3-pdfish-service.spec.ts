import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('M5.13.3 PDFish External PDF Service E2E', () => {
  test('Settings PDFish LAN IP config, test connection, Add PDFs dropdown, and import drawer', async ({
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
    const projectName = `PDFish E2E Project ${Date.now()}`;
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
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE("Autonomous Maintenance Robots")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = [
      'Authors,Title,Year,Source title,DOI,Abstract,Document Type',
      '"Jia, Q.","Autonomous Maintenance Robots in Industrial Computing",2026,"IEEE Trans. Ind.","10.1145/3829918.3829998","Robotic maintenance abstract.","Article"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('scopus-pdfish.csv');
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

    // 4. Test PDFish Configuration in Settings
    await page.getByRole('button', { name: 'Settings & Vault' }).click();
    const settingsDrawer = page.getByRole('dialog');
    await expect(settingsDrawer).toBeVisible();
    await page.getByTestId('settings-tab-retrieval').click();
    await expect(page.getByTestId('retrieval-settings-form')).toBeVisible();

    // Configure PDFish LAN IP
    const pdfishToggle = page.getByTestId('enable-pdfish-toggle');
    if (!(await pdfishToggle.isChecked())) {
      await pdfishToggle.check();
    }
    await page.getByTestId('pdfish-url-input').fill('http://192.168.1.100:5000');

    // Test Connection in Settings
    await page.getByTestId('test-pdfish-btn').click();
    await expect(page.getByTestId('pdfish-test-status')).toBeVisible();

    await page.getByTestId('save-retrieval-settings-btn').click();
    await page.keyboard.press('Escape');

    // 5. Navigate to Full texts workbench
    await page.getByRole('link', { name: /Full texts/ }).click();
    await expect(page.getByRole('heading', { name: 'Full texts' })).toBeVisible();

    // 5a. Verify PDFish CSV export & direct push from Retrieval progress while record is still pending
    await page.getByRole('button', { name: 'Retrieval progress' }).click();
    await expect(page.getByTestId('export-pdfish-queue-btn')).toContainText('Export PDFish queue (CSV) (1)');
    const [queueDl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-pdfish-queue-btn').click(),
    ]);
    expect(queueDl.suggestedFilename()).toContain('retrieval_queue_');
    const dlPath = await queueDl.path();
    expect(dlPath).toBeTruthy();
    const dlCsv = (await import('node:fs')).readFileSync(dlPath!, 'utf8');
    expect(dlCsv.startsWith('\uFEFF')).toBe(false);
    expect(dlCsv).not.toContain('# UNPAYWALL ERRORS');
    const dlLines = dlCsv.trim().split('\r\n');
    expect(dlLines.length).toBe(2);
    expect(dlLines[0]).toBe('record_id,doi,doi_link,title,first_author,year,venue,stage1_decision_date,retrieval_status,last_attempt');
    expect(dlLines[1]).toContain('10.1145/3829918.3829998');
    expect(dlLines[1]?.endsWith(',SOUGHT,')).toBe(true);

    await page.getByTestId('pdfish-folder-id-input').fill('e2e_pdfish_batch');
    await page.getByTestId('send-to-pdfish-btn').click();
    await expect(page.getByTestId('pdfish-push-result')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('pdfish-push-result')).toContainText('Sent 1 record(s) to PDFish');
    await expect(page.getByRole('link', { name: 'Open in PDFish' })).toBeVisible();

    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'Full texts' }).click();
    await expect(page.getByRole('heading', { name: 'Full texts' })).toBeVisible();

    // Check "Add PDFs" dropdown contains "Import from PDFish (LAN)"
    await page.getByTestId('add-pdfs-split-button').click();
    const pdfishMenuItem = page.getByTestId('add-pdfs-import-pdfish');
    await expect(pdfishMenuItem).toBeVisible();
    await pdfishMenuItem.click();

    // Verify PDFish Import Drawer
    await expect(page.getByText('Import PDFs from PDFish Service (LAN)')).toBeVisible();
    await expect(page.getByText(/Double-check verification guarantee/)).toBeVisible();

    // Test Connection in Drawer
    await page.getByTestId('pdfish-drawer-test-btn').click();

    // Verify candidate list is present and start import
    const candidateCheckbox = page.locator('input[type="checkbox"]').first();
    await expect(candidateCheckbox).toBeVisible();

    const startImportBtn = page.getByTestId('start-pdfish-import-btn');
    if (await startImportBtn.isVisible()) {
      await startImportBtn.click();
      await expect(page.getByText(/PDFish import finished/)).toBeVisible({ timeout: 20000 });
    }

    // Close Drawer
    await page.keyboard.press('Escape');

    // 6. Test Inspector Pane external lookup
    const recordRow = page.getByRole('table').getByText(/Autonomous Maintenance Robots/);
    await expect(recordRow).toBeVisible();
    await recordRow.click();

    const checkPdfishBtn = page.getByTestId('check-pdfish-btn');
    await expect(checkPdfishBtn).toBeVisible();
    await checkPdfishBtn.click();
    await expect(page.getByText(/Valid simulated PDF file/)).toBeVisible();

    // Wait for transient toast to dismiss before taking baseline screenshot
    await page.waitForSelector('[data-sonner-toast]', { state: 'detached', timeout: 8000 }).catch(() => {});

    // Capture screenshot of Full texts with PDFish integration
    await captureAndVerifyScreen(page, 'fulltexts-pdfish-integration', 'Full texts with PDFish LAN service integration');
  });
});
