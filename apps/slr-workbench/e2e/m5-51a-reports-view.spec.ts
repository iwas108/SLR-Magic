import { expect, test } from '@playwright/test';
import { seedM8ReportingData } from './helpers/m8-reporting-seed';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('M5.51a Reports View — Arms, 6-Dim R/M/N, Protocol Selector & Validation Summary', () => {
  test('renders M5.51a sections, Stage 4 source, post-inclusion note, and passes visual/a11y checks', async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.51a Reports View');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.51a Reports View')).toBeVisible();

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
    await addDrawer.getByLabel('Hits Reported').fill('8');
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("edge digital twin")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const rows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Smith, J.","Edge Digital Twin Architecture for Greenhouse Agriculture",2026,"IEEE Trans. Ind. Inf.","10.1109/M8.001","First included paper.","digital twin","edge","Article","2-s2.0-m8-1","25"',
      '"Green, A.","Edge Microcontroller Deployment for Smart Irrigation Twins",2026,"Comput. Electron. Agric.","10.1016/M8.002","Empirical deployment.","iot","sensors","Article","2-s2.0-m8-2","18"',
      '"Fisher, B.","Real-Time Digital Twin Pipeline for Crop Health Monitoring",2026,"Aquacult. Eng.","10.1016/M8.003","Real-time telemetry.","digital twin","iot","Article","2-s2.0-m8-3","12"',
      '"Existing, E.","Low-Latency Virtual Model for Hydroponics Synchronization",2025,"IEEE IoT J.","10.1109/M8.004","Field empirical trial.","sensors","digital twin","Article","2-s2.0-m8-4","5"',
      '"Taylor, K.","Edge-Cloud Twin Integration for Livestock Climate Control",2026,"Biosyst. Eng.","10.1016/M8.005","Physical testbed.","edge","microcontroller","Article","2-s2.0-m8-5","8"',
      '"Wang, L.","Simulation Model of Aquaculture Sensor Networks",2026,"Comput. Electron. Agric.","10.1016/M8.006","Pure simulation.","simulation","sensors","Article","2-s2.0-m8-6","3"',
      '"Adams, D.","Review of Wireless Sensor Systems in Precision Farming",2025,"Comput. Networks","10.1016/M8.007","Broad literature survey.","survey","iot","Review","2-s2.0-m8-7","40"',
      '"Ross, M.","Orchard Moisture Predictive Control with Edge Digital Twin",2026,"IEEE Trans. Agr.","10.1109/M8.008","Behind publisher paywall.","edge","twin","Article","2-s2.0-m8-8","7"',
    ];
    await page.getByLabel('Import File Name').fill('scopus-m551a.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 8 row\(s\) \(8 new canonical record\(s\)\)/)).toBeVisible();

    seedM8ReportingData('data/e2e-test.db', 'M5.51a Reports View');

    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(
      page.getByRole('heading', { name: /PRISMA 2020 Flow Diagram & Replication Bundle/i, level: 1 })
    ).toBeVisible();

    await expect(page.getByLabel('Select Protocol Version')).toContainText('v1.0.0 #1 (frozen');
    await expect(page.getByTestId('prisma-stage-sources')).toContainText('Stage 4 (v1.0.0)');
    await expect(page.getByTestId('prisma-post-inclusion-note')).toContainText('Stage 3 QA');

    await expect(page.getByTestId('report-rmn-row-latency')).toBeVisible();
    await expect(page.getByTestId('report-rmn-row-memory')).toBeVisible();
    await expect(page.getByTestId('report-rmn-row-energy')).toBeVisible();
    await expect(page.getByTestId('report-rmn-row-thermal')).toBeVisible();
    await expect(page.getByTestId('report-rmn-row-network')).toBeVisible();
    await expect(page.getByTestId('report-rmn-row-compute_util')).toBeVisible();

    await expect(page.getByTestId('stage1-arm-databases')).toBeVisible();
    await expect(page.getByTestId('stage1-arm-other-methods')).toBeVisible();
    await expect(page.getByTestId('stage2-arm-databases')).toBeVisible();
    await expect(page.getByTestId('stage2-arm-other-methods')).toBeVisible();
    await expect(page.getByTestId('reports-validation-summary')).toBeVisible();

    await captureAndVerifyScreen(page, 'reports-m551a', 'm5-51a-reports-view.spec.ts');
  });
});
