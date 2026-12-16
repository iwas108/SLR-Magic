import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen, captureScreenshot } from './helpers/screenshot-helper';
import { seedM8ReportingData } from './helpers/m8-reporting-seed';

test.describe('Milestone M5.7 E2E Smoke — PRISMA 2020, Exports & Replication Archive', () => {
  test('PRISMA flow reconciliation, breakdowns, 10 exports, and replication bundle', async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create fresh project for M5.7
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.7 PRISMA Exports Review');
    await page
      .getByLabel('Description (optional)')
      .fill('E2E smoke test for PRISMA flow, breakdown tables, exports, and replication bundle');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(
      page.getByRole('table').getByText('M5.7 PRISMA Exports Review')
    ).toBeVisible();

    // 2. Load and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();

    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Add searches and import initial records
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const addDrawer = page.getByRole('dialog');
    await expect(addDrawer).toBeVisible();
    await addDrawer.getByLabel('Source Database').selectOption('Scopus');
    await addDrawer.getByLabel('Search Arm').selectOption('S1');
    await addDrawer.getByLabel('Hits Reported').fill('8');
    await addDrawer
      .getByLabel('Boolean Search String')
      .fill('TITLE-ABS-KEY("edge digital twin")');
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

    await page.getByLabel('Import File Name').fill('scopus-m5-7.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(
      page.getByText(/Imported 8 row\(s\) \(8 new canonical record\(s\)\)/)
    ).toBeVisible();

    // 4. In-progress check: Navigate to Reports & Export
    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(
      page.getByRole('heading', { name: /PRISMA 2020 Flow Diagram & Replication Bundle/i, level: 1 })
    ).toBeVisible();
    await expect(
      page.getByText('PRISMA 2020 Reconciliation: Incomplete (8 awaiting)').first()
    ).toBeVisible();

    // 5. Seed completed review data via test DB helper
    seedM8ReportingData(process.env.SLR_DB_PATH || 'data/e2e-test.db', 'M5.7 PRISMA Exports Review');

    // 6. Reload Reports screen to inspect completed state
    await page.reload();
    await expect(
      page.getByRole('heading', { name: /PRISMA 2020 Flow Diagram & Replication Bundle/i, level: 1 })
    ).toBeVisible();

    // 7. Verify PRISMA reconciliation is consistent
    await expect(
      page.getByText('PRISMA 2020 Reconciliation: Consistent', { exact: true })
    ).toBeVisible();
    const prismaRegion = page.getByRole('region', { name: 'PRISMA 2020 Flow Diagram' });
    await expect(prismaRegion.locator('svg')).toBeVisible();
    const studiesIncludedBox = prismaRegion.getByText('Studies included in review').first();
    await studiesIncludedBox.scrollIntoViewIfNeeded();
    await expect(studiesIncludedBox).toBeInViewport();
    await expect(
      page.getByRole('button', { name: 'Download SVG' }).first()
    ).toBeVisible();

    // 8. Verify Exclusion Breakdown panels
    await expect(page.getByText('4. Eligibility & Inclusion')).toBeVisible();
    await expect(page.getByTestId('combined-inclusion-summary').getByText('Studies included in review:').locator('..').getByText('n = 6 (5 + 1)')).toBeVisible();
    await expect(page.getByTestId('combined-inclusion-summary').getByText('Reports of included studies:').locator('..').getByText('n = 6 (5 + 1)')).toBeVisible();

    // 9. Verify Export Center panel contains all synthesis and audit exports
    await expect(page.getByRole('heading', { name: /Audit & Synthesis Exports/i })).toBeVisible();
    await expect(page.locator('[data-testid="export-item-screening_decisions"] button')).toBeVisible();
    await expect(page.locator('[data-testid="export-item-coding"] button')).toBeVisible();
    await expect(page.locator('[data-testid="export-item-rmn_table"] button')).toBeVisible();
    await expect(page.locator('[data-testid="export-item-validation_results"] button')).toBeVisible();
    await expect(page.locator('[data-testid="export-item-methods_log"] button')).toBeVisible();

    // 10. Verify Open Science Replication Bundle panel & Manifest on-demand generation
    await expect(page.getByRole('heading', { name: /Open Science Replication Bundle/i })).toBeVisible();
    const manifestBtn = page.getByRole('button', { name: 'Download Manifest (JSON)' });
    await expect(manifestBtn).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download Replication Bundle (ZIP)' })).toBeVisible();

    // Trigger on-demand manifest compilation
    await manifestBtn.click();
    await expect(page.getByRole('table').last().getByText('prisma_2020_flow.svg')).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('table').last().getByText('prisma_2020_flow.pdf')).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('table').last().getByText('screening_long.csv')).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('table').last().getByText('methods_log.json')).toBeVisible({ timeout: 30000 });

    // 11. Capture screenshots for accessibility and visual audit
    await captureScreenshot(page, 'reports-m5-7-prisma-1440x900-light.png', 'm5-7-reporting-prisma.spec.ts');
    await captureAndVerifyScreen(page, 'reports-m5-7', 'm5-7-reporting-prisma.spec.ts');
  });
});
