import { expect, test } from '@playwright/test';
import { readExpectedDecisionsRangeFromDocs } from '../test-support/decisions-log-docs-helper';
import { seedM8ReportingData } from './helpers/m8-reporting-seed';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

function countCsvRows(csv: string): number {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.length > 0);
  return lines.length > 1 ? lines.length - 1 : 0;
}

test.describe('M5.51b Export Counts, Dual-Arm Exports & Missing Exports E2E', () => {
  test('displays server-computed export counts with units, matches downloaded exports, and passes visual/a11y checks', async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.51b Export Counts');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.51b Export Counts')).toBeVisible();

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
    await page.getByLabel('Import File Name').fill('scopus-m551b.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 8 row\(s\) \(8 new canonical record\(s\)\)/)).toBeVisible();

    seedM8ReportingData('data/e2e-test.db', 'M5.51b Export Counts');

    const countsRespPromise = page.waitForResponse(
      (res) => res.url().includes('/reports/export-counts') && res.status() === 200
    );
    await page.getByRole('link', { name: 'Reports & Export' }).click();
    const countsResp = await countsRespPromise;
    const countsJson = (await countsResp.json()) as {
      protocolVersionId: string | null;
      items: Record<string, { count: number; unit: string; secondaryLabel?: string; available: boolean }>;
    };

    const projectIdMatch = countsResp.url().match(/\/api\/projects\/([^/]+)\/reports\/export-counts/);
    expect(projectIdMatch).toBeTruthy();
    const projectId = projectIdMatch![1];

    await expect(page.getByText(/verified row counts/i)).toHaveCount(0);
    await expect(page.getByTestId('export-count-included_studies')).toContainText('reports');
    await expect(page.getByTestId('export-count-verification_pack')).toContainText('primary studies · 5 files');
    await expect(page.getByTestId('export-count-protocol_files')).toContainText('files');

    // Verify downloaded CSV/JSON/MD files match server-computed counts
    const csvChecks: Array<{ cardId: string; type: string }> = [
      { cardId: 'search_and_import_log', type: 'search_and_import_log' },
      { cardId: 'deduplication_log', type: 'deduplication_log' },
      { cardId: 'stage1_decisions', type: 'stage1_decisions' },
      { cardId: 'screening_decisions', type: 'screening_long' },
      { cardId: 'included_studies', type: 'included_studies' },
      { cardId: 'fulltext_exclusions', type: 'fulltext_exclusions' },
      { cardId: 'retrieval_log', type: 'retrieval_log' },
      { cardId: 'prisma_counts_csv', type: 'prisma_counts_csv' },
    ];
    for (const chk of csvChecks) {
      const res = await page.request.get(
        `/api/projects/${projectId}/reports/export?type=${chk.type}&protocolVersionId=${countsJson.protocolVersionId}`
      );
      expect(res.status()).toBe(200);
      const csvText = await res.text();
      expect(countCsvRows(csvText)).toBe(countsJson.items[chk.cardId]?.count);
    }

    const expectedDecisions = readExpectedDecisionsRangeFromDocs();
    expect(countsJson.items.decisions_log?.secondaryLabel).toBe(expectedDecisions.rangeLabel);
    const decRes = await page.request.get(`/api/projects/${projectId}/reports/export?type=decisions_log`);
    expect(decRes.status()).toBe(200);
    const decText = await decRes.text();
    expect(decText).toContain(expectedDecisions.heading);
    expect(decText).toContain(expectedDecisions.lastId);

    const protoRes = await page.request.get(
      `/api/projects/${projectId}/reports/export?type=protocol_files&protocolVersionId=${countsJson.protocolVersionId}`
    );
    expect(protoRes.status()).toBe(200);
    const protoJson = (await protoRes.json()) as { files: unknown[] };
    expect(protoJson.files).toHaveLength(countsJson.items.protocol_files?.count ?? -1);

    await captureAndVerifyScreen(page, 'reports-m551b', 'm5-51b-export-counts.spec.ts');
  });
});
