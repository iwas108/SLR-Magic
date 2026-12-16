import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('Milestone M2 E2E Smoke & Identification / Deduplication / Records UI', () => {
  test('create search -> import CSV + RIS -> see PRISMA identification counts reconcile -> resolve a fuzzy duplicate -> browse Records', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create a fresh project for M2
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page
      .getByLabel('Project name')
      .fill('M2 Identification & Deduplication Study');
    await page
      .getByLabel('Description (optional)')
      .fill('PRISMA-S search log, multi-format import, and deduplication');
    await page.getByRole('button', { name: 'Create project' }).click();

    await expect(
      page
        .getByRole('table')
        .getByText('M2 Identification & Deduplication Study')
    ).toBeVisible();

    // 2. Navigate to Searches & Import screen
    await page.getByRole('link', { name: /Searches/ }).click();
    await expect(
      page.getByRole('heading', {
        name: 'Searches & Import',
        level: 1,
      })
    ).toBeVisible();

    // Create Scopus S1 search entry via Add search drawer
    await page.getByRole('button', { name: 'Add search' }).click();
    const scopusDrawer = page.getByRole('dialog');
    await expect(scopusDrawer).toBeVisible();
    await scopusDrawer.getByLabel('Source Database').selectOption('Scopus');
    await scopusDrawer.getByLabel('Search Arm').selectOption('S1');
    await scopusDrawer.getByLabel('Hits Reported').fill('2');
    await scopusDrawer
      .getByLabel('Boolean Search String')
      .fill('TITLE-ABS-KEY("digital twin" AND "edge" AND agriculture)');
    await scopusDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(
      page.getByText('Created search log entry for Scopus (S1).')
    ).toBeVisible();

    // Create IEEE Xplore S1 search entry via Add search drawer
    await page.getByRole('button', { name: 'Add search' }).click();
    const ieeeDrawer = page.getByRole('dialog');
    await expect(ieeeDrawer).toBeVisible();
    await ieeeDrawer.getByLabel('Source Database').selectOption('IEEE Xplore');
    await ieeeDrawer.getByLabel('Search Arm').selectOption('S1');
    await ieeeDrawer.getByLabel('Hits Reported').fill('2');
    await ieeeDrawer
      .getByLabel('Boolean Search String')
      .fill('("All Metadata": "digital twin") AND ("All Metadata": "edge")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(
      page.getByText('Created search log entry for IEEE Xplore (S1).')
    ).toBeVisible();

    // 3. Switch to Import File tab and import Scopus CSV
    await page
      .getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' })
      .click();

    const scopusCsv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Alpha, A.; Beta, B.","Edge Digital Twin for Autonomous Barn Ventilation Systems",2024,"Computers and Electronics in Agriculture","10.1016/j.compag.2024.101","","digital twin; ventilation","livestock; edge","Article","2-s2.0-851001","9"',
      '"Gamma, G.","Edge-Deployed Digital Twin for Orchard Frost Prediction",2025,"Smart Agricultural Technology","10.1016/j.atech.2025.202","Closed-loop orchard frost control on embedded edge gateway.","frost; digital twin","orchard","Article","2-s2.0-851002","4"',
    ].join('\n');

    await page.getByLabel('Import File Name').fill('scopus-s1.csv');
    await page.getByLabel('Raw File Content').fill(scopusCsv);
    await page
      .getByRole('button', { name: 'Preview File & Detect Columns' })
      .click();
    await expect(page.getByText('SCOPUS_CSV')).toBeVisible();

    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(
      page.getByText(/Imported 2 row\(s\) \(2 new canonical record\(s\)\)/)
    ).toBeVisible();

    // 4. Import IEEE Xplore RIS batch (1 exact DOI duplicate + 1 fuzzy title candidate)
    const ieeeOption = await page
      .getByLabel('Target Search Entry')
      .locator('option', { hasText: 'IEEE Xplore' })
      .getAttribute('value');
    if (ieeeOption) {
      await page.getByLabel('Target Search Entry').selectOption(ieeeOption);
    }

    const ieeeRis = [
      'TY  - JOUR',
      'TI  - Edge Digital Twin for Autonomous Barn Ventilation Systems',
      'AU  - Alpha, A.',
      'PY  - 2024',
      'DO  - https://doi.org/10.1016/J.COMPAG.2024.101',
      'AB  - Enriched abstract from IEEE RIS export describing edge PLC actuation.',
      'JO  - Computers and Electronics in Agriculture',
      'ER  - ',
      'TY  - CONF',
      'TI  - Edge Digital Twin for Autonomous Barn Ventilation System',
      'AU  - Alpha, A.',
      'PY  - 2024',
      'AB  - Conference report without DOI on autonomous barn ventilation system.',
      'JO  - Proc. IEEE Agri-IoT',
      'ER  - ',
    ].join('\n');

    await page.getByLabel('Import File Name').fill('ieee-s1.ris');
    await page.getByLabel('Raw File Content').fill(ieeeRis);
    await page
      .getByRole('button', { name: 'Preview File & Detect Columns' })
      .click();
    await expect(page.getByText('RIS', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(
      page.getByText(/Imported 2 row\(s\) \(1 new canonical record\(s\)\)/)
    ).toBeVisible();

    // Switch back to Search Log & Batches tab to show both searches & batches in screenshot
    await page.getByRole('tab', { name: /Search Log & Batches/ }).click();
    await expect(
      page.getByText('Reconciled: 3 canonical record(s)')
    ).toBeVisible();

    await captureAndVerifyScreen(page, 'searches', 'm2.spec.ts');

    // 5. Navigate to Duplicates screen, inspect fuzzy pair, capture screenshots, then merge
    await page.getByRole('link', { name: /Duplicates/ }).click();
    await expect(
      page.getByRole('heading', {
        name: /^Duplicates$/i,
        level: 1,
      })
    ).toBeVisible();
    await expect(page.getByText('1 fuzzy pair')).toBeVisible();

    await captureAndVerifyScreen(page, 'duplicates', 'm2.spec.ts');

    await page
      .getByLabel('Deduplication Decision Reason')
      .fill('Conference paper merged into journal record of the same study');
    await page.getByRole('button', { name: 'Merge B into A' }).click();

    await expect(
      page.getByText('Recorded deduplication decision: Keep study A (merge B into A).')
    ).toBeVisible();
    await expect(page.getByText('0 fuzzy pairs')).toBeVisible();

    // 6. Navigate to Records screen, inspect provenance & toggle benchmark tag
    await page.getByRole('link', { name: /Records/ }).click();
    await expect(
      page.getByRole('heading', {
        name: /^Records$/i,
        level: 1,
      })
    ).toBeVisible();
    await expect(page.getByText(/2 canonical · 1 merged/i)).toBeVisible();

    await page.getByRole('button', { name: /Tag as Benchmark/i }).click();
    await expect(page.getByRole('button', { name: /Remove benchmark tag/i })).toBeVisible();

    await captureAndVerifyScreen(page, 'records', 'm2.spec.ts');
  });
});
