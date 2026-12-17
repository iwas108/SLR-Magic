import Database from 'better-sqlite3';
import { expect, test } from '@playwright/test';
import { seedM552AnatomyData } from './helpers/m5-52-anatomy-seed';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('M5.53 Record Journey Inspector & PRISMA Click-Through', () => {
  test('inspects Stage 0-4 record journey, Sankey flow, raw source rows, and PRISMA box click-through', async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('Record Journey Verification');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('Record Journey Verification')).toBeVisible();

    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // Branch v1.1.0 and freeze it so v1.0.0 becomes SUPERSEDED (regression test for formatEnumLabel('SUPERSEDED'))
    await page.getByRole('button', { name: 'New draft from this version' }).click();
    const amendDrawer = page.getByRole('dialog');
    await amendDrawer.getByLabel('Semver increment').selectOption('minor');
    await amendDrawer.getByLabel(/Change note/i).fill('Minor update superseding v1.0.0');
    await amendDrawer.getByRole('button', { name: 'Create draft from this version' }).click();
    await expect(amendDrawer).not.toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog2 = page.getByRole('alertdialog');
    await freezeDialog2.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.1\.0 is now Frozen/i)).toBeVisible();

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
      '"Alpha, A.","Alpha Greenhouse Edge Twin",2026,"IEEE IoT","10.1000/jrn-1","Real greenhouse twin."',
      '"Beta, B.","Beta Fog Energy Mobility Twin",2026,"IEEE Trans","10.1000/jrn-2","Fog twin."',
      '"Gamma, G.","Gamma Unreported Twin Study",2026,"Sensors","10.1000/jrn-3","Minimal twin."',
    ];
    await page.getByLabel('Import File Name').fill('journey-seed.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 3 row\(s\)/)).toBeVisible();

    seedM552AnatomyData(process.env.SLR_DB_PATH || 'data/e2e-test.db', 'Record Journey Verification');

    // Mark v1.0.0 as SUPERSEDED to mirror real multi-version projects (regression test for formatEnumLabel('SUPERSEDED'))
    const db = new Database(process.env.SLR_DB_PATH || 'data/e2e-test.db');
    try {
      db.prepare(`UPDATE protocol_versions SET status = 'SUPERSEDED' WHERE semver = '1.0.0'`).run();
    } finally {
      db.close();
    }

    await page.getByRole('link', { name: 'Record journey' }).click();
    await expect(page.getByRole('heading', { name: 'Record Journey Inspector', level: 1 })).toBeVisible();
    await expect(page.getByLabel('Select Protocol Version')).toContainText('v1.0.0 (Superseded)');
    await expect(page.getByLabel('Select Protocol Version')).toContainText('v1.1.0 (Frozen)');
    await expect(page.getByText('Pipeline Flow (PRISMA-Reconciled)')).toBeVisible();
    const inspector = page.getByTestId('record-journey-inspector');
    await expect(inspector).toBeVisible();
    // Verify right inspector matches left table (Stage 1 & Stage 2 human decisions loaded, not "Not reached")
    await expect(inspector).toContainText('Human confirmed');
    await expect(inspector).toContainText('Stage 3 — Quality Appraisal');
    await expect(inspector).toContainText('Stage 4 — Structured Coding');

    // Verify newly wired QA band & exclusion & coding filters are visible and functional
    await expect(page.getByLabel('Filter QA band')).toBeVisible();
    await expect(page.getByLabel('Filter exclusion code')).toBeVisible();
    await expect(page.getByLabel('Filter Stage 4 coding status')).toBeVisible();
    await page.getByLabel('Filter QA band').selectOption('LOW');
    await expect(page.getByText('Gamma Unreported Twin Study').first()).toBeVisible();
    await page.getByRole('button', { name: 'Reset' }).click();

    await page.getByRole('button', { name: 'Raw source rows' }).click();
    await expect(page.getByText('journey-seed.csv').first()).toBeVisible();
    const rawArmSelect = page.getByLabel('Filter raw source arm');
    await expect(rawArmSelect).toBeVisible();
    await rawArmSelect.selectOption('OTHER_METHODS');
    await expect(page.getByText('No raw source rows match the filter.')).toBeVisible();
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByText('journey-seed.csv').first()).toBeVisible();
    await page.getByRole('button', { name: 'Canonical', exact: true }).click();

    // Verify Stage 4 Anatomy Strip, Sankey breakdown tooltip, Protocol-Version Diff, and CSV export
    await expect(inspector.getByTestId('journey-stage4-anatomy-strip')).toBeVisible();
    await expect(inspector.getByTestId('journey-open-anatomy-link')).toBeVisible();

    const s4NodeBtn = page.locator('button[data-node-id="s4_coded"]').first();
    if (await s4NodeBtn.isVisible()) {
      await s4NodeBtn.hover();
      await expect(page.getByTestId('sankey-breakdown-tooltip')).toBeVisible();
    }

    await page.getByTestId('journey-compare-protocol-btn').click();
    await expect(page.getByTestId('journey-protocol-diff-panel')).toBeVisible();
    await page.getByTestId('journey-compare-protocol-btn').click();

    const jCsvPromise = page.waitForEvent('download');
    await page.getByTestId('journey-export-csv').click();
    const jCsvDl = await jCsvPromise;
    expect(jCsvDl.suggestedFilename()).toContain('.csv');

    await captureAndVerifyScreen(page, 'journey-m553', 'record-journey.spec.ts');

    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await page.locator('a[data-box-id="total_included"]').click();
    await expect(page.getByRole('heading', { name: 'Record Journey Inspector', level: 1 })).toBeVisible();
    await expect(page.getByText(/Bucket: Total included studies/)).toBeVisible();

    await inspector.getByTestId('journey-open-anatomy-link').click();
    await expect(page.getByRole('heading', { name: 'Twin anatomy', level: 1 })).toBeVisible();
  });
});
