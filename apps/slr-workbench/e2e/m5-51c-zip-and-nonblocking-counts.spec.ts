import crypto from 'node:crypto';
import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';
import { seedM8ReportingData } from './helpers/m8-reporting-seed';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('M5.51c Streamed ZIP Bundle & Non-Blocking Export Counts', () => {
  test('renders immediately with counting placeholders, loads manifest, and downloads verifiable ZIP', async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.51c ZIP & Counts');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.51c ZIP & Counts')).toBeVisible();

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
    await page.getByLabel('Import File Name').fill('scopus-m551c.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 8 row\(s\) \(8 new canonical record\(s\)\)/)).toBeVisible();

    seedM8ReportingData(process.env.SLR_DB_PATH || 'data/e2e-test.db', 'M5.51c ZIP & Counts');

    // Delay export-counts by 1200ms to verify non-blocking immediate render + "counting…" placeholder
    await page.route('**/reports/export-counts*', async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      await route.continue();
    });

    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(page.getByTestId('export-count-screening_decisions')).toHaveText('counting…');
    await expect(page.getByTestId('export-count-screening_decisions')).toHaveText('10 rows', { timeout: 10000 });

    // Verify live progress indicator + Cancel flow on delayed ZIP request
    let delayZip = true;
    await page.route('**/reports/bundle/zip*', async (route) => {
      if (delayZip) {
        await new Promise((r) => setTimeout(r, 1500));
        if (!delayZip) return;
      }
      await route.continue();
    });
    await page.getByTestId('download-bundle-zip-btn').click();
    await expect(page.getByTestId('replication-bundle-progress')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: /Building replication bundle/i })).toBeVisible();
    await expect(page.getByTestId('download-bundle-zip-btn')).toBeDisabled();
    await expect(page.getByTestId('download-manifest-json-btn')).toBeDisabled();
    await page.getByTestId('cancel-bundle-btn').click();
    await expect(page.getByTestId('replication-bundle-progress')).not.toBeVisible();
    await expect(page.getByTestId('download-bundle-zip-btn')).toBeEnabled();
    delayZip = false;
    await page.unroute('**/reports/bundle/zip*');

    const manifestDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-manifest-json-btn').click();
    const manifestDl = await manifestDownloadPromise;
    expect(manifestDl.suggestedFilename()).toBe('replication_manifest.json');
    await expect(page.getByRole('table').last()).toContainText('README.md');

    const zipDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-bundle-zip-btn').click();
    const zipDl = await zipDownloadPromise;
    expect(zipDl.suggestedFilename()).toMatch(/slr_replication_bundle_\d{4}-\d{2}-\d{2}\.zip/);
    await expect(page.getByTestId('replication-bundle-completed')).toBeVisible();

    const zipPath = await zipDl.path();
    expect(zipPath).toBeTruthy();
    const entries = unzipSync(new Uint8Array(fs.readFileSync(zipPath!)));
    expect(entries['README.md']).toBeDefined();
    expect(entries['replication_manifest.json']).toBeDefined();

    const manifest = JSON.parse(new TextDecoder().decode(entries['replication_manifest.json'])) as {
      files: Array<{ path: string; sha256: string; sizeBytes: number }>;
    };
    for (const mf of manifest.files) {
      const data = entries[mf.path];
      expect(data, `missing ${mf.path} in downloaded ZIP`).toBeDefined();
      expect(data!.byteLength).toBe(mf.sizeBytes);
      const actualSha = crypto.createHash('sha256').update(Buffer.from(data!)).digest('hex');
      expect(actualSha).toBe(mf.sha256);
    }

    await captureAndVerifyScreen(page, 'reports-m551c', 'm5-51c-zip-and-nonblocking-counts.spec.ts');
  });
});
