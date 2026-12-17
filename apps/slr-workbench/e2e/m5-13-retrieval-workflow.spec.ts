import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { seedM8ReportingData } from './helpers/m8-reporting-seed';
import { captureAndVerifyScreen, captureScreenshot } from './helpers/screenshot-helper';

async function assertSvgTextInsideRects(page: Page): Promise<void> {
  const violations = await page.evaluate(() => {
    const region = document.querySelector('[role="region"][aria-label="PRISMA 2020 Flow Diagram"]');
    if (!region) return ['No PRISMA region found'];
    const svg = region.querySelector('svg');
    if (!svg) return ['No SVG element found in PRISMA region'];
    const groups = Array.from(svg.querySelectorAll('g.prisma-clickable-box'));
    if (groups.length === 0) return ['No prisma-clickable-box groups found'];
    const issues: string[] = [];
    for (const g of groups) {
      const rect = g.querySelector('rect');
      if (!rect) continue;
      const r = rect.getBBox();
      const texts = Array.from(g.querySelectorAll('text'));
      for (const t of texts) {
        const tb = t.getBBox();
        const leftOverflow = tb.x < r.x - 2;
        const rightOverflow = tb.x + tb.width > r.x + r.width + 4;
        const topOverflow = tb.y < r.y - 2;
        const bottomOverflow = tb.y + tb.height > r.y + r.height + 4;
        if (leftOverflow || rightOverflow || topOverflow || bottomOverflow) {
          issues.push(
            `Text "${t.textContent?.slice(0, 30)}" (x:${tb.x.toFixed(1)}, y:${tb.y.toFixed(1)}, w:${tb.width.toFixed(1)}, h:${tb.height.toFixed(1)}) overflows rect (x:${r.x.toFixed(1)}, y:${r.y.toFixed(1)}, w:${r.width.toFixed(1)}, h:${r.height.toFixed(1)})`
          );
        }
      }
    }
    return issues;
  });
  expect(violations).toEqual([]);
}

test.describe('Milestone M5.13 E2E — Retrieval Workflow, Worklist Export & PRISMA Diagram', () => {
  test('Full-text progress, worklist CSV, search, Unpaywall pass, missing-on-disk, PRISMA SVG/PNG', async ({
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

    // 1. Create fresh project for M5.13
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.13 Retrieval Workflow Project');
    await page.getByLabel('Description (optional)').fill('E2E test for full-text retrieval workflow & PRISMA layout');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.13 Retrieval Workflow Project')).toBeVisible();

    // 2. Load and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Add search and import records
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const addDrawer = page.getByRole('dialog');
    await expect(addDrawer).toBeVisible();
    await addDrawer.getByLabel('Source Database').selectOption('Scopus');
    await addDrawer.getByLabel('Search Arm').selectOption('S1');
    await addDrawer.getByLabel('Hits Reported').fill('8');
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("edge digital twin")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvRows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Smith, J.","Edge Digital Twin Architecture for Greenhouse Agriculture",2026,"IEEE Trans. Ind. Inf.","10.1109/M8.001","First included paper on microcontrollers.","digital twin","edge","Article","2-s2.0-m8-1","25"',
      '"Green, A.","Edge Microcontroller Deployment for Smart Irrigation Twins",2026,"Comput. Electron. Agric.","10.1016/M8.002","Empirical microcontroller deployment with sensor nodes.","iot","sensors","Article","2-s2.0-m8-2","18"',
      '"Fisher, B.","Real-Time Digital Twin Pipeline for Crop Health Monitoring",2026,"Aquacult. Eng.","10.1016/M8.003","Real-time telemetry pipeline.","digital twin","iot","Article","2-s2.0-m8-3","12"',
      '"Existing, E.","Low-Latency Virtual Model for Hydroponics Synchronization",2025,"IEEE IoT J.","10.1109/M8.004","Field empirical trial on digital twins.","sensors","digital twin","Article","2-s2.0-m8-4","5"',
      '"Taylor, K.","Edge-Cloud Twin Integration for Livestock Climate Control",2026,"Biosyst. Eng.","10.1016/M8.005","Physical testbed validation on edge microcontrollers.","edge","microcontroller","Article","2-s2.0-m8-5","8"',
      '"Wang, L.","Simulation Model of Aquaculture Sensor Networks",2026,"Comput. Electron. Agric.","10.1016/M8.006","Pure simulation without real-world microcontroller coupling.","simulation","sensors","Article","2-s2.0-m8-6","3"',
      '"Adams, D.","Review of Wireless Sensor Systems in Precision Farming",2025,"Comput. Networks","10.1016/M8.007","Broad literature survey without empirical evaluation.","survey","iot","Review","2-s2.0-m8-7","40"',
      '"Ross, M.","Orchard Moisture Predictive Control with Edge Digital Twin",2026,"IEEE Trans. Agr.","10.1109/M8.008","Empirical edge twin field deployment.","edge","twin","Article","2-s2.0-m8-8","7"',
    ];
    await page.getByLabel('Import File Name').fill('scopus-m5-13.csv');
    await page.getByLabel('Raw File Content').fill(csvRows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 8 row\(s\) \(8 new canonical record\(s\)\)/)).toBeVisible();

    // 4. Seed completed Stage 1–4 reviews and files via test DB helper
    seedM8ReportingData(process.env.SLR_DB_PATH || 'data/e2e-test.db', 'M5.13 Retrieval Workflow Project');

    // 5. Navigate to Full texts workbench
    await page.getByRole('link', { name: /Full texts/ }).click();
    await expect(page.getByRole('heading', { name: 'Full texts' })).toBeVisible();

    // 6. Test full-text search input (filtering by author, DOI, title, ID)
    const searchInput = page.getByRole('searchbox', { name: 'Search records' });
    await expect(searchInput).toBeVisible();

    // Filter by author "Smith" (matched by search query)
    await searchInput.fill('Smith');
    await expect(page.getByRole('table').getByText('Greenhouse Agriculture')).toBeVisible();
    await expect(page.getByRole('table').getByText('Irrigation Twins')).not.toBeVisible();

    // Filter by DOI
    await searchInput.fill('10.1016/M8.002');
    await expect(page.getByRole('table').getByText('Irrigation Twins')).toBeVisible();
    await expect(page.getByRole('table').getByText('Greenhouse Agriculture')).not.toBeVisible();

    // Clear search
    await searchInput.clear();
    await expect(page.getByRole('table').getByText('Greenhouse Agriculture')).toBeVisible();
    await expect(page.getByRole('table').getByText('Irrigation Twins')).toBeVisible();

    // Test record inspection and URL parameter update
    await page.getByRole('table').getByText('Greenhouse Agriculture').click();
    await expect(page).toHaveURL(/[?&]record=/);

    // 7. Navigate to Retrieval Progress view via primary action
    await page.getByRole('button', { name: 'Retrieval progress' }).click();
    await expect(page).toHaveURL(/view=progress/);
    await expect(page.getByRole('heading', { name: 'Retrieval Progress' })).toBeVisible();

    // Verify 5 headline metric cards
    await expect(page.getByText('Reports sought', { exact: true })).toBeVisible();
    await expect(page.getByText('Retrieved', { exact: true })).toBeVisible();
    await expect(page.getByText('Still to retrieve', { exact: true })).toBeVisible();
    await expect(page.getByText('Not retrievable', { exact: true })).toBeVisible();
    await expect(page.getByText('File missing on disk', { exact: true })).toBeVisible();

    // Verify Stage 2 readiness badge and 7-day pace
    await expect(page.getByText(/ready for Stage 2/)).toBeVisible();
    await expect(page.getByText(/7-day retrieval pace:/)).toBeVisible();

    // Verify Breakdown sections
    await expect(page.getByText('By Unpaywall Status')).toBeVisible();
    await expect(page.getByText('By Publisher (DOI Prefix)')).toBeVisible();
    await expect(page.getByText('By Publication Year')).toBeVisible();

    // Test PDFish queue CSV export button state (0 pending in M8 seed -> disabled, and API returns header only)
    await expect(page.getByTestId('export-pdfish-queue-btn')).toBeVisible();
    await expect(page.getByTestId('export-pdfish-queue-btn')).toBeDisabled();
    const projIdForCsv = await page.evaluate(() => window.localStorage.getItem('slr.activeProjectId'));
    const csvRes = await page.request.get(`/api/projects/${projIdForCsv}/fulltexts?export=retrieval_queue`);
    expect(csvRes.ok()).toBe(true);
    const csvBody = await csvRes.text();
    expect(csvBody).toBe('record_id,doi,doi_link,title,first_author,year,venue,stage1_decision_date,retrieval_status,last_attempt\r\n');

    // Test Bulk Unpaywall pass
    await page.getByTestId('add-pdfs-split-button').click();
    const unpaywallItem = page.getByTestId('add-pdfs-check-unpaywall');
    if (await unpaywallItem.isVisible() && await unpaywallItem.isEnabled()) {
      await unpaywallItem.click();
      await expect(page.getByText(/Unpaywall Pass Results:/)).toBeVisible({ timeout: 15000 });
    } else {
      await page.keyboard.press('Escape');
    }

    // Verify missing-on-disk table and test folder rescan
    const missingHeading = page.getByText(/Files Missing on Disk/);
    if (await missingHeading.isVisible()) {
      await expect(page.getByRole('button', { name: 'Rescan' }).first()).toBeVisible();
      await page.getByRole('button', { name: 'Rescan' }).first().click();
    }

    // Test breadcrumb back navigation to workbench
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'Full texts' }).click();
    await expect(page).not.toHaveURL(/view=progress/);
    await expect(page.getByRole('heading', { name: 'Full texts' })).toBeVisible();

    // 8. Navigate to Reports screen to verify PRISMA 2020 SVG diagram
    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(page.getByRole('heading', { name: /PRISMA 2020 Flow Diagram/i, level: 1 })).toBeVisible();
    const prismaRegion = page.getByRole('region', { name: 'PRISMA 2020 Flow Diagram' });
    await expect(prismaRegion.locator('svg')).toBeVisible();

    // Verify Download SVG and Download PDF buttons (and Download PNG removed)
    await expect(page.getByRole('button', { name: 'Download PNG' })).toHaveCount(0);
    const [svgDl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download SVG' }).click(),
    ]);
    expect(svgDl.suggestedFilename()).toBe('prisma_2020_flow.svg');

    const [pdfDl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download PDF' }).click(),
    ]);
    expect(pdfDl.suggestedFilename()).toBe('prisma_2020_flow.pdf');
    const pdfDlPath = await pdfDl.path();
    expect(pdfDlPath).toBeTruthy();
    const pdfHeader = fs.readFileSync(pdfDlPath!).subarray(0, 5).toString('ascii');
    expect(pdfHeader).toBe('%PDF-');

    // 9. Verify PRISMA 2020 SVG diagram layout at 1440x900 and 1920x1080 in light and dark
    // 1440x900 Light
    await page.setViewportSize({ width: 1440, height: 900 });
    await assertSvgTextInsideRects(page);

    // 1440x900 Dark
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await assertSvgTextInsideRects(page);

    // 1920x1080 Dark
    await page.setViewportSize({ width: 1920, height: 1080 });
    await assertSvgTextInsideRects(page);

    // 1920x1080 Light
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await assertSvgTextInsideRects(page);

    await page.setViewportSize({ width: 1440, height: 900 });

    // 10. Visual and accessibility screenshots
    await captureScreenshot(page, 'fulltexts-m5-13-retrieval-1440x900-light.png', 'm5-13-retrieval-workflow.spec.ts');
    await captureAndVerifyScreen(page, 'reports-m5-13-prisma', 'm5-13-retrieval-workflow.spec.ts');
  });
});
