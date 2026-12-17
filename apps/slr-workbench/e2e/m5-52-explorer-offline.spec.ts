import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { expect, test } from '@playwright/test';
import { seedM552AnatomyData } from './helpers/m5-52-anatomy-seed';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('M5.53 / M5.57 Single-File Offline Read-Only SLR Workbench', () => {
  test('exports Read-Only SLR Workbench HTML with executing indicator, 7 curated screens (no Validation), and session-only local PDF quote highlight/search offline', async ({
    page,
    context,
  }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('Explorer Offline Verification');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('Explorer Offline Verification')).toBeVisible();

    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const addDrawer = page.getByRole('dialog');
    await addDrawer.getByLabel('Source Database').selectOption('Scopus');
    await addDrawer.getByLabel('Search Arm').selectOption('S1');
    await addDrawer.getByLabel('Hits Reported').fill('3');
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("edge digital twin")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const rows = [
      'Authors,Title,Year,Source title,DOI,Abstract',
      '"Alpha, A.","Alpha Greenhouse Edge Twin",2026,"IEEE IoT","10.1000/exp-1","Real greenhouse twin."',
      '"Beta, B.","Beta Fog Energy Mobility Twin",2026,"IEEE Trans","10.1000/exp-2","Fog twin."',
      '"Gamma, G.","Gamma Unreported Twin Study",2026,"Sensors","10.1000/exp-3","Minimal twin."',
    ];
    await page.getByLabel('Import File Name').fill('explorer-seed.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 3 row\(s\)/)).toBeVisible();

    seedM552AnatomyData(process.env.SLR_DB_PATH || 'data/e2e-test.db', 'Explorer Offline Verification');

    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(page.getByTestId('export-item-review_explorer')).toBeVisible();
    await expect(page.getByTestId('explorer-size-label')).toBeVisible();

    // Delay the explorer export response once to observe the executing indicator + disabled controls
    await page.route('**/reports/explorer?**', async (route) => {
      if (route.request().url().includes('metaOnly=true')) {
        await route.continue();
        return;
      }
      await new Promise((r) => setTimeout(r, 900));
      await route.continue();
    });

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-review-explorer-btn').click();
    await expect(page.getByTestId('explorer-export-progress')).toBeVisible();
    await expect(page.getByTestId('explorer-variant-select')).toBeDisabled();
    await expect(page.getByTestId('cancel-explorer-export-btn')).toBeVisible();
    const download = await downloadPromise;
    await expect(page.getByTestId('explorer-export-completed')).toBeVisible();
    await page.unroute('**/reports/explorer?**');
    const outDir = path.resolve(process.cwd(), 'test-results');
    fs.mkdirSync(outDir, { recursive: true });
    const htmlPath = path.join(outDir, 'm5-52-offline-explorer.html');
    await download.saveAs(htmlPath);

    await captureAndVerifyScreen(page, 'reports-m553', 'm5-52-explorer-offline.spec.ts');

    const offlinePage = await context.newPage();
    await offlinePage.setViewportSize({ width: 1440, height: 900 });
    const networkRequests: string[] = [];
    const pageErrors: string[] = [];
    const cspErrors: string[] = [];
    offlinePage.on('request', (req) => {
      if (!req.url().startsWith('file://') && !req.url().startsWith('blob:') && !req.url().startsWith('data:')) {
        networkRequests.push(req.url());
      }
    });
    offlinePage.on('pageerror', (err) => pageErrors.push(err.message));
    offlinePage.on('console', (msg) => {
      if (msg.type() === 'error' && /Content Security Policy|Refused to/i.test(msg.text())) {
        cspErrors.push(msg.text());
      }
    });

    await offlinePage.goto(pathToFileURL(htmlPath).href);
    await expect(offlinePage.getByText('Read-Only Archive')).toBeVisible({ timeout: 15000 });

    // Verify curated 7-screen sidebar and absence of Validation and operational screens
    const nav = offlinePage.getByRole('navigation', { name: 'Primary workbench navigation' });
    for (const allowed of ['Record journey', 'Reports & Export', 'Twin anatomy', 'Protocol', 'Records', 'Review', 'Coding']) {
      await expect(nav.getByText(allowed, { exact: true })).toBeVisible();
    }
    for (const hidden of ['Validation', 'Projects', 'Searches & Import', 'Duplicates', 'Full texts', 'Runs', 'Snowballing']) {
      await expect(nav.getByText(hidden, { exact: true })).toHaveCount(0);
    }
    await expect(offlinePage.getByRole('link', { name: 'Open Validation' })).toHaveCount(0);

    // Archive Integrity Drawer
    await offlinePage.getByRole('button', { name: 'Archive integrity' }).click();
    await expect(offlinePage.getByRole('dialog', { name: 'Read-Only Archive Integrity' })).toBeVisible();
    await offlinePage.getByRole('button', { name: 'Close drawer' }).click();

    // PRISMA SVG xmlns check & box click -> Record journey with bucket applied
    const prismaSvg = offlinePage.locator('[aria-label="PRISMA 2020 Flow Diagram"] svg');
    await expect(prismaSvg).toHaveAttribute('xmlns', 'http://www.w3.org/2000/svg');
    await offlinePage.locator('a[data-box-id="total_included"]').click();
    await expect(offlinePage.getByRole('heading', { name: 'Record Journey Inspector', level: 1 })).toBeVisible();
    await expect(offlinePage.getByText(/Bucket: Total included studies/)).toBeVisible();
    await expect(offlinePage.getByTestId('journey-stage4-anatomy-strip')).toBeVisible();
    const jOfflineCsvPromise = offlinePage.waitForEvent('download');
    await offlinePage.getByTestId('journey-export-csv').click();
    const jOfflineCsvDl = await jOfflineCsvPromise;
    const jOfflineCsvPath = path.join(outDir, 'm5-54-offline-journey.csv');
    await jOfflineCsvDl.saveAs(jOfflineCsvPath);
    expect(fs.readFileSync(jOfflineCsvPath, 'utf8')).toContain('record_id,short_id,title');

    // Visit remaining curated screens
    await nav.getByText('Twin anatomy', { exact: true }).click();
    await expect(offlinePage.getByRole('heading', { name: 'Twin anatomy', level: 1 })).toBeVisible();
    await expect(offlinePage.getByTestId('anatomy-provenance-ribbon')).toBeVisible();
    await offlinePage.getByTestId('anatomy-pin-compare-btn').click();
    await expect(offlinePage.getByTestId('anatomy-compare-view')).toBeVisible();
    await offlinePage.getByRole('button', { name: 'Study view' }).click();
    const offlineTplSelect = offlinePage.getByLabel('Select Anatomy Template');
    await expect(offlineTplSelect.locator('option')).toHaveCount(1);
    await expect(offlineTplSelect).toHaveValue('edge-dt-anatomy.v2.yaml');
    await offlinePage.getByRole('button', { name: '2D diagram' }).click();
    await expect(offlinePage.getByTestId('anatomy-2d-table')).toBeVisible();

    await nav.getByText('Protocol', { exact: true }).click();
    await expect(offlinePage.getByRole('heading', { name: /Protocol Version/, level: 1 })).toBeVisible();

    await nav.getByText('Records', { exact: true }).click();
    await expect(offlinePage.getByRole('heading', { name: 'Records', level: 1 })).toBeVisible();

    await nav.getByText('Review', { exact: true }).click();
    await expect(offlinePage.getByRole('heading', { name: /Review Queue/, level: 1 })).toBeVisible();
    // Regression test: offline Review filters must use item.status (not undefined item.effective)
    const expandQueueBtn = offlinePage.getByRole('button', { name: 'Expand review queue' });
    if (await expandQueueBtn.isVisible()) {
      await expandQueueBtn.click();
    }
    const queueFilter = offlinePage.getByLabel('Queue Filter');
    await expect(queueFilter).toBeVisible();
    await queueFilter.selectOption('INCLUDE');
    await expect(offlinePage.getByText(/Alpha Greenhouse Edge Twin|Beta Fog Energy Mobility Twin|Gamma Unreported Twin Study/).first()).toBeVisible();
    await queueFilter.selectOption('HUMAN_REVIEWED');
    await expect(offlinePage.getByText(/Alpha Greenhouse Edge Twin|Beta Fog Energy Mobility Twin|Gamma Unreported Twin Study/).first()).toBeVisible();

    await nav.getByText('Coding', { exact: true }).click();
    await expect(offlinePage.getByRole('heading', { name: 'Coding', level: 1 })).toBeVisible();

    // Generate a real 2-page PDF in memory and upload it into the offline explorer for quote highlight & cross-page search
    const pdfDoc = await PDFDocument.create();
    const helv = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const p1 = pdfDoc.addPage([600, 800]);
    p1.drawText('SearchMarkerPageOne — Alpha Greenhouse Edge Twin introduction.', { x: 50, y: 720, size: 12, font: helv });
    const p2 = pdfDoc.addPage([600, 800]);
    p2.drawText('Measured closed-loop cycle time was 12 ms on the Raspberry Pi 4.', { x: 50, y: 720, size: 12, font: helv });
    const samplePdfPath = path.join(outDir, 'm5-57-sample-alpha.pdf');
    fs.writeFileSync(samplePdfPath, await pdfDoc.save());

    await offlinePage.getByRole('tab', { name: /^Evidence/ }).click();
    await offlinePage.getByTestId('btn-coding-show-in-pdf-ev2').click();
    await expect(offlinePage.getByTestId('local-pdf-dropzone')).toBeVisible();
    await expect(offlinePage.getByTestId('local-pdf-pending-quote')).toContainText('Measured closed-loop cycle time');
    await offlinePage.getByTestId('local-pdf-record-input').setInputFiles(samplePdfPath);
    await expect(offlinePage.getByTestId('local-pdf-status-bar')).toBeVisible();
    await expect(offlinePage.locator('#pdf-canvas-container canvas')).toBeVisible();
    await expect(offlinePage.getByTestId('pdf-quote-highlight').first()).toBeVisible({ timeout: 15000 });
    await expect(offlinePage.getByText('Page 2 of 2')).toBeVisible();

    // Cross-page search back to Page 1
    await offlinePage.getByRole('button', { name: 'Search inside PDF (Ctrl+F)' }).click();
    await offlinePage.getByTestId('pdf-search-input').fill('SearchMarkerPageOne');
    await expect(offlinePage.getByText('1 of 1')).toBeVisible({ timeout: 10000 });
    await offlinePage.getByTestId('pdf-search-input').press('Enter');
    await expect(offlinePage.getByText('Page 1 of 2')).toBeVisible({ timeout: 10000 });
    await expect(offlinePage.getByTestId('pdf-search-highlight').first()).toBeVisible();

    // TopBar Local PDF Library drawer & Clear all
    await offlinePage.getByTestId('topbar-local-pdfs-btn').click();
    await expect(offlinePage.getByTestId('local-pdf-library-drawer')).toBeVisible();
    await offlinePage.getByTestId('local-pdf-clear-all-btn').click();
    await offlinePage.getByRole('button', { name: 'Close local PDF library' }).click();
    await expect(offlinePage.getByTestId('local-pdf-dropzone')).toBeVisible();

    // Verify "Verify in PDF" deep-link from Twin anatomy opens Coding with pending target quote
    await nav.getByText('Twin anatomy', { exact: true }).click();
    await expect(offlinePage.getByRole('heading', { name: 'Twin anatomy', level: 1 })).toBeVisible();
    await offlinePage.getByRole('button', { name: '2D diagram' }).click();
    await offlinePage.locator('[data-testid="anatomy-evidence-detail"]').waitFor({ state: 'visible' }).catch(() => {});
    const verifyLinks = offlinePage.getByRole('link', { name: 'Verify in PDF' });
    if ((await verifyLinks.count()) > 0) {
      await verifyLinks.first().click();
      await expect(offlinePage.getByRole('heading', { name: 'Coding', level: 1 })).toBeVisible();
      await expect(offlinePage.getByTestId('local-pdf-pending-quote')).toBeVisible();
    }

    // Also verify Review PDF tab renders session-loaded local PDF cleanly and capture verified screenshot
    await nav.getByText('Review', { exact: true }).click();
    await expect(offlinePage.getByRole('heading', { name: /Review Queue/, level: 1 })).toBeVisible();
    await offlinePage.getByRole('tab', { name: 'PDF' }).click();
    await expect(offlinePage.getByTestId('local-pdf-dropzone')).toBeVisible();
    await offlinePage.getByTestId('local-pdf-record-input').setInputFiles(samplePdfPath);
    await expect(offlinePage.getByTestId('local-pdf-status-bar')).toBeVisible();
    await expect(offlinePage.locator('#pdf-canvas-container canvas')).toBeVisible();
    await offlinePage.screenshot({ path: path.join(outDir, 'explorer-offline-pdf-m557-1440x900-light.png') });

    // Hash fallback when navigating to removed #/?screen=validation
    await offlinePage.evaluate(() => { window.location.hash = '#/?screen=validation'; });
    await expect(offlinePage.getByRole('heading', { name: /PRISMA 2020 Flow Diagram/ })).toBeVisible();

    // Back to Reports & trigger offline Blob CSV + JSON exports (verify non-empty)
    await nav.getByText('Reports & Export', { exact: true }).click();
    const csvDownloadPromise = offlinePage.waitForEvent('download');
    await offlinePage.getByTestId('export-item-included_studies').getByRole('button').click();
    const csvDl = await csvDownloadPromise;
    expect(csvDl.suggestedFilename()).toContain('included_studies');

    const prismaCsvPromise = offlinePage.waitForEvent('download');
    await offlinePage.getByTestId('export-item-prisma_counts_csv').getByRole('button').click();
    const prismaCsvDl = await prismaCsvPromise;
    const prismaCsvPath = path.join(outDir, 'm5-52-offline-prisma-counts.csv');
    await prismaCsvDl.saveAs(prismaCsvPath);
    expect(fs.readFileSync(prismaCsvPath, 'utf8')).toContain('Stage 1');

    const protoJsonPromise = offlinePage.waitForEvent('download');
    await offlinePage.getByTestId('export-item-protocol_files').getByRole('button').click();
    const protoJsonDl = await protoJsonPromise;
    expect(protoJsonDl.suggestedFilename()).toContain('.json');
    const protoJsonPath = path.join(outDir, 'm5-52-offline-protocol-files.json');
    await protoJsonDl.saveAs(protoJsonPath);
    expect(fs.readFileSync(protoJsonPath, 'utf8')).toContain('"files"');

    await captureAndVerifyScreen(offlinePage, 'explorer-offline-m553', 'm5-52-explorer-offline.spec.ts');

    expect(networkRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(cspErrors).toEqual([]);
    await offlinePage.close();

    // Non-default template offline archive (?template=edge-dt-anatomy.v1.yaml) must auto-sync template select with zero errors
    const projectsRes = await page.request.get('/api/projects');
    const projectsJson = (await projectsRes.json()) as { projects: Array<{ id: string; name: string }> };
    const projectId = projectsJson.projects.find((p) => p.name === 'Explorer Offline Verification')?.id;
    expect(projectId).toBeTruthy();
    const v1Res = await page.request.get(
      `/api/projects/${projectId}/reports/explorer?variant=light&template=edge-dt-anatomy.v1.yaml`
    );
    expect(v1Res.ok()).toBe(true);
    const v1HtmlPath = path.join(outDir, 'm5-52-offline-explorer-v1.html');
    fs.writeFileSync(v1HtmlPath, await v1Res.text(), 'utf8');

    const v1Page = await context.newPage();
    const v1Net: string[] = [];
    const v1Errors: string[] = [];
    v1Page.on('request', (req) => {
      if (!req.url().startsWith('file://') && !req.url().startsWith('blob:') && !req.url().startsWith('data:')) {
        v1Net.push(req.url());
      }
    });
    v1Page.on('pageerror', (err) => v1Errors.push(err.message));
    await v1Page.goto(pathToFileURL(v1HtmlPath).href);
    await expect(v1Page.getByText('Read-Only Archive')).toBeVisible({ timeout: 15000 });
    await v1Page.getByRole('navigation', { name: 'Primary workbench navigation' }).getByText('Twin anatomy', { exact: true }).click();
    await expect(v1Page.getByRole('heading', { name: 'Twin anatomy', level: 1 })).toBeVisible();
    const v1TplSelect = v1Page.getByLabel('Select Anatomy Template');
    await expect(v1TplSelect.locator('option')).toHaveCount(1);
    await expect(v1TplSelect).toHaveValue('edge-dt-anatomy.v1.yaml');
    await expect(v1Page.locator('aside[aria-label="Study evidence and completeness"]')).toContainText('edge-dt-anatomy.v1.yaml');
    expect(v1Net).toEqual([]);
    expect(v1Errors).toEqual([]);
    await v1Page.close();
  });
});
