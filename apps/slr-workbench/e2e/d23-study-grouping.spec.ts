import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';
import { seedM8ReportingData } from './helpers/m8-reporting-seed';

test.describe('D23 Study Grouping (Companion & Primary Reports)', () => {
  test('links companion report with side-by-side comparison, verifies PRISMA flow, and unlinks', async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1680, height: 1050 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create fresh project for D23
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('D23 Study Grouping E2E');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('D23 Study Grouping E2E')).toBeVisible();

    // 2. Load & freeze protocol
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Add search log and import 8 initial records via CSV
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
    const rows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Smith, J.","Edge Digital Twin Architecture for Greenhouse Agriculture",2026,"IEEE Trans. Ind. Inf.","10.1109/M8.001","First included paper evaluated on physical microcontrollers.","digital twin","edge","Article","2-s2.0-m8-1","25"',
      '"Green, A.","Edge Microcontroller Deployment for Smart Irrigation Twins",2026,"Comput. Electron. Agric.","10.1016/M8.002","Empirical microcontroller deployment with physical sensor nodes.","iot","sensors","Article","2-s2.0-m8-2","18"',
      '"Fisher, B.","Real-Time Digital Twin Pipeline for Crop Health Monitoring",2026,"Aquacult. Eng.","10.1016/M8.003","Real-time telemetry and state estimation pipeline.","digital twin","iot","Article","2-s2.0-m8-3","12"',
      '"Existing, E.","Low-Latency Virtual Model for Hydroponics Synchronization",2025,"IEEE IoT J.","10.1109/M8.004","Field empirical trial on digital twins for hydroponics.","sensors","digital twin","Article","2-s2.0-m8-4","5"',
      '"Taylor, K.","Edge-Cloud Twin Integration for Livestock Climate Control",2026,"Biosyst. Eng.","10.1016/M8.005","Physical testbed validation on edge microcontrollers.","edge","microcontroller","Article","2-s2.0-m8-5","8"',
      '"Wang, L.","Simulation Model of Aquaculture Sensor Networks",2026,"Comput. Electron. Agric.","10.1016/M8.006","Pure simulation without real-world microcontroller coupling.","simulation","sensors","Article","2-s2.0-m8-6","3"',
      '"Adams, D.","Review of Wireless Sensor Systems in Precision Farming",2025,"Comput. Networks","10.1016/M8.007","Broad literature survey without empirical evaluation.","survey","iot","Review","2-s2.0-m8-7","40"',
      '"Ross, M.","Orchard Moisture Predictive Control with Edge Digital Twin",2026,"IEEE Trans. Agr.","10.1109/M8.008","Empirical edge twin field deployment behind publisher paywall.","edge","twin","Article","2-s2.0-m8-8","7"',
    ];

    await page.getByLabel('Import File Name').fill('scopus-d23.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 8 row\(s\) \(8 new canonical record\(s\)\)/)).toBeVisible();

    // 4. Seed completed review data via test DB helper
    seedM8ReportingData(process.env.SLR_DB_PATH || 'data/e2e-test.db', 'D23 Study Grouping E2E');

    // 5. Open Review in Stage 2 (records are already human-included in Stage 2)
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await page.getByRole('button', { name: 'Stage 2 (Full-Text Eligibility)' }).click();
    await expect(page.getByRole('heading', { name: /Stage 2 Full-Text Review Queue/i })).toBeVisible();

    // 6. Select an included record in the Stage 2 queue
    await page.getByRole('button', { name: /Edge Digital Twin Architecture/i }).click();

    // Study Grouping Section is visible on Stage 2 included record
    await expect(page.getByText('Study Grouping (D23)')).toBeVisible();
    await page.getByRole('button', { name: 'Link Companion / Primary' }).click();

    // 7. Verify Side-by-Side Link Dialog
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Link Companion & Primary Report')).toBeVisible();
    await expect(dialog.getByText('Current Record', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Paired Record', { exact: true })).toBeVisible();

    // Radio choice: current record is companion, paired record is primary
    await dialog.getByLabel(/The paired record is the primary study/i).check();

    // Rationale note required
    const confirmBtn = dialog.getByRole('button', { name: 'Confirm Study Link' });
    await expect(confirmBtn).toBeDisabled();

    await dialog.getByLabel(/Rationale Note/i).fill('Extended journal version with complete methodology and full dataset');
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();
    await expect(dialog).not.toBeVisible();

    // 8. Companion banner check on record
    await expect(page.getByText('Companion Report', { exact: true })).toBeVisible();
    await expect(page.getByText(/Excluded from Stage 3 quality appraisal and Stage 4 coding scope/i)).toBeVisible();

    // Capture screenshot of linked companion record
    await captureAndVerifyScreen(page, 'd23-companion-linked', 'd23-study-grouping.spec.ts');

    // 9. Verify PRISMA flow wording in Reports screen
    await page.getByRole('link', { name: /Reports/i }).click();
    await expect(page.locator('span', { hasText: 'Studies included in review:' }).locator('..').locator('span.font-bold')).toHaveText(/^n = 5\b/);
    await expect(page.locator('span', { hasText: 'Reports of included studies:' }).locator('..').locator('span.font-bold')).toHaveText(/^n = 6\b/);
    await expect(page.locator('span', { hasText: /Additional report.*of included studies:/ }).locator('..').locator('span.font-medium')).toHaveText('n = 1');

    // Verify SVG PRISMA diagram texts
    const prismaSvg = page.locator('svg');
    await expect(prismaSvg.locator('text', { hasText: 'Studies included in review: n = 5' })).toBeVisible();
    await expect(prismaSvg.locator('text', { hasText: 'Reports of included studies: n = 6' })).toBeVisible();
    await expect(prismaSvg.locator('text', { hasText: /Additional report of included studies: n = 1/ })).toBeVisible();

    // 10. Return to Stage 2 Review and Unlink
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await page.getByRole('button', { name: 'Stage 2 (Full-Text Eligibility)' }).click();
    await page.getByRole('button', { name: 'Unlink' }).click();
    await expect(page.getByRole('button', { name: 'Link Companion / Primary' })).toBeVisible();
    await expect(page.getByText('Companion Report', { exact: true })).not.toBeVisible();
  });
});
