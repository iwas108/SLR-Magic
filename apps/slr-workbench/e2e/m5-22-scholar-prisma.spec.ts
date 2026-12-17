import { test, expect } from '@playwright/test';

test.describe('M5.22 — Google Scholar PRISMA 2020 Diagram Flow E2E', () => {
  test('verifies Google Scholar source labeling, pre-import removals, unique count, and dynamic search dates', async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create fresh project for M5.22
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.22 Google Scholar PRISMA Flow');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(
      page.getByRole('table').getByText('M5.22 Google Scholar PRISMA Flow')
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

    // 3. Navigate to Searches screen and add all 3 search entries
    await page.getByRole('link', { name: /Searches/ }).click();

    // Scopus S1 (2026-10-13)
    await page.getByRole('button', { name: 'Add search' }).click();
    const scopusDrawer = page.getByRole('dialog');
    await expect(scopusDrawer).toBeVisible();
    await scopusDrawer.getByLabel('Source Database').selectOption('Scopus');
    await scopusDrawer.getByLabel('Search Arm').selectOption('S1');
    await scopusDrawer.getByLabel('Date Run').fill('2026-10-13');
    await scopusDrawer.getByLabel('Hits Reported').fill('100');
    await scopusDrawer
      .getByLabel('Boolean Search String')
      .fill('TITLE-ABS-KEY("edge digital twin")');
    await scopusDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(scopusDrawer).not.toBeVisible();

    // Google Scholar GS1 (2026-11-07)
    await page.getByRole('button', { name: 'Add search' }).click();
    const gs1Drawer = page.getByRole('dialog');
    await expect(gs1Drawer).toBeVisible();
    await gs1Drawer.getByLabel('Source Database').selectOption('Google Scholar');
    await gs1Drawer.getByLabel('Search Arm').selectOption('GS1');
    await gs1Drawer.getByLabel('Date Run').fill('2026-11-07');
    await gs1Drawer.getByLabel('Hits Reported').fill('44900');
    await gs1Drawer
      .getByLabel('Boolean Search String')
      .fill('"digital twin" "edge computing"');
    await gs1Drawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(gs1Drawer).not.toBeVisible();

    // Google Scholar GS2 (2026-11-07)
    await page.getByRole('button', { name: 'Add search' }).click();
    const gs2Drawer = page.getByRole('dialog');
    await expect(gs2Drawer).toBeVisible();
    await gs2Drawer.getByLabel('Source Database').selectOption('Google Scholar');
    await gs2Drawer.getByLabel('Search Arm').selectOption('GS2');
    await gs2Drawer.getByLabel('Date Run').fill('2026-11-07');
    await gs2Drawer.getByLabel('Hits Reported').fill('17300');
    await gs2Drawer
      .getByLabel('Boolean Search String')
      .fill('"digital twin" "embedded"');
    await gs2Drawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(gs2Drawer).not.toBeVisible();

    // 4. Switch to Import tab and import files for each search
    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();

    // Import Scopus batch
    await page.getByLabel('Target Search Entry').selectOption({ label: 'Scopus — S1 (2026-10-13)' });
    const scopusRows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Smith, J.","Edge Digital Twin Architecture for Microcontrollers",2026,"IEEE Trans. Ind. Inf.","10.1109/M522.001","Microcontroller digital twin.","twin","edge","Article","2-s2.0-m522-1","10"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('scopus-m522.csv');
    await page.getByLabel('Raw File Content').fill(scopusRows);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 1 row\(s\)/)).toBeVisible();

    // Import GS1 batch (15 pre-import removals)
    await page.getByLabel('Target Search Entry').selectOption({ label: 'Google Scholar — GS1 (2026-11-07)' });
    const gs1Rows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Lee, K.","Accelerated Edge AI Twin",2026,"Sensors","10.3390/gs1","Accelerated digital twin learning.","twin","ai","Article","gs1-01","5"',
      '"Patel, R.","Edge Computing Sensor Twins",2026,"Sensors","10.3390/gs2","Sensor twins on edge microcontrollers.","edge","sensors","Article","gs1-02","2"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('gs1_import.csv');
    await page.getByLabel('Raw File Content').fill(gs1Rows);
    await page.getByLabel('Pre-Import Automation Removed Count').fill('15');
    await page.getByLabel('Automation Removal Reason').fill('Ineligible document types');
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 2 row\(s\)/)).toBeVisible();

    // Import GS2 batch (31 pre-import removals, 1 overlapping record)
    await page.getByLabel('Target Search Entry').selectOption({ label: 'Google Scholar — GS2 (2026-11-07)' });
    const gs2Rows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Lee, K.","Accelerated Edge AI Twin",2026,"Sensors","10.3390/gs1","Accelerated digital twin learning.","twin","ai","Article","gs2-01","5"',
      '"Zhang, W.","Microcontroller Edge Inference",2026,"Sensors","10.3390/gs3","Edge inference evaluation.","edge","twin","Article","gs2-02","1"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('gs2_import.csv');
    await page.getByLabel('Raw File Content').fill(gs2Rows);
    await page.getByLabel('Pre-Import Automation Removed Count').fill('31');
    await page.getByLabel('Automation Removal Reason').fill('Ineligible document types');
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 2 row\(s\)/)).toBeVisible();

    // 5. Navigate to Reports & Export screen
    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(
      page.getByRole('heading', { name: /PRISMA 2020 Flow Diagram & Replication Bundle/i, level: 1 })
    ).toBeVisible();

    const prismaRegion = page.getByRole('region', { name: 'PRISMA 2020 Flow Diagram' });
    const svgLocator = prismaRegion.locator('svg');
    await expect(svgLocator).toBeVisible();

    // 6. Verify PRISMA SVG contents
    const svgText = await svgLocator.textContent();
    expect(svgText).toBeTruthy();

    // Error 1: Label by source and breakdown (pre-removal retrieved counts with raw hits note)
    expect(svgText).toContain('Google Scholar: n = 50 (GS1 17, GS2 33; of 62,200 hits)');
    expect(svgText).not.toContain('Citation chasing');

    // Error 2: Pre-import removals in other-methods box, database total not inflated
    expect(svgText).toContain('Removed before screening — ineligible document types: n = 46');
    expect(svgText).toContain('Marked ineligible by automation tools: n = 0');

    // Error 3: Unique records count shown
    // Total Scholar identified = 50, 46 removed before screening, 1 duplicate removed = 3 unique Scholar records
    expect(svgText).toContain('Unique records: n = 3');
    expect(svgText).not.toContain('Unique records queued: n = 0');

    // 4. Dynamic search dates in panel subtitle (omitted from exported SVG)
    await expect(page.getByTestId('prisma-panel-subtitle')).toContainText('search 13 Oct 2026; Google Scholar 7 Nov 2026');
    expect(svgText).not.toContain('PRISMA 2020 Flow Diagram');
    expect(svgText).not.toContain('search 13 Oct 2026; Google Scholar 7 Nov 2026');

    // Check SVG and PDF download buttons (Download PNG removed)
    await expect(page.getByRole('button', { name: 'Download SVG' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download PDF' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download PNG' })).toHaveCount(0);
  });
});
