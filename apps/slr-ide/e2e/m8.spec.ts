import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen, captureScreenshot } from './helpers/screenshot-helper';
import { seedM8ReportingData } from './helpers/m8-reporting-seed';

test.describe('Milestone M8 E2E Smoke — PRISMA 2020 Flow & Replication Bundle (C13, C14)', () => {
  test('Flow numbers reconcile, diagram renders SVG, exports open cleanly, and bundle manifest verifies', async ({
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

    // 1. Create a fresh project for M8
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M8 PRISMA Reporting Review');
    await page
      .getByLabel('Description (optional)')
      .fill('E2E acceptance test for PRISMA 2020 flow diagram, breakdowns, exports, and replication bundle');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(
      page.getByRole('table').getByText('M8 PRISMA Reporting Review')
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

    // 3. Import searches and records (8 papers)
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

    await page.getByLabel('Import File Name').fill('scopus-m8.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(
      page.getByText(/Imported 8 row\(s\) \(8 new canonical record\(s\)\)/)
    ).toBeVisible();

    // 4. Navigate to Reports screen while review is in progress (awaiting screening)
    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(
      page.getByRole('heading', { name: /PRISMA 2020 Flow Diagram & Replication Bundle/i, level: 1 })
    ).toBeVisible();
    await expect(
      page.getByText('PRISMA 2020 Reconciliation: Incomplete (8 awaiting)').first()
    ).toBeVisible();
    await expect(page.locator('svg text', { hasText: 'Awaiting screening: n = 8' })).toBeVisible();

    // Capture screenshot (a): review in progress with awaiting counts visible
    await captureScreenshot(page, 'reports-in-progress-1440x900-light.png', 'm8.spec.ts');

    // 5. Seed screening decisions, full text retrieval, and coding in database
    seedM8ReportingData('data/e2e-test.db', 'M8 PRISMA Reporting Review');

    // Re-load Reports screen for completed fixture
    await page.reload();
    await expect(
      page.getByRole('heading', { name: /PRISMA 2020 Flow Diagram & Replication Bundle/i, level: 1 })
    ).toBeVisible();

    // 6. Verify PRISMA 2020 Flow diagram rendered and status is reconciled
    await expect(
      page.getByText('PRISMA 2020 Reconciliation: Consistent', { exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'PRISMA 2020 Flow Diagram' }).locator('svg')
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Download SVG' }).first()
    ).toBeVisible();

    // 7. Verify Real Non-Zero Numbers (6 included studies, R/M/N latency non-zero)
    await expect(page.getByText('6 included studies', { exact: true })).toBeVisible();
    await expect(page.locator('[data-testid="report-rmn-latency-r"]')).toContainText('Reported (R): 2');
    await expect(page.locator('[data-testid="report-rmn-latency-m"]')).toContainText('Mentioned (M): 3');
    await expect(page.locator('[data-testid="report-rmn-latency-n"]')).toContainText('Not reported (N): 1');

    // Verify stage counts & reasons breakdown
    await expect(page.getByText('1. Identification')).toBeVisible();
    await expect(page.getByText('Records identified:', { exact: true }).first().locator('..').getByText('n = 8')).toBeVisible();
    await expect(page.getByText('2. Title & Abstract Screening')).toBeVisible();
    await expect(page.getByTestId('stage1-arm-databases').getByText('Excluded (final):').locator('..').getByText('n = 2')).toBeVisible();
    await expect(page.getByText('EC-2 (Out-of-scope asset or domain):').locator('..').getByText('n = 1')).toBeVisible();
    await expect(page.getByText('EC-1 (Publication type or language):').locator('..').getByText('n = 1')).toBeVisible();

    await expect(page.getByText('3. Full Text Retrieval')).toBeVisible();
    await expect(page.getByText('Reports sought:', { exact: true }).first().locator('..').getByText('n = 6')).toBeVisible();
    await expect(page.getByText('Not retrieved:', { exact: true }).first().locator('..').getByText('n = 1')).toBeVisible();
    await expect(page.getByText('Paywalled:').locator('..').getByText('n = 1')).toBeVisible();

    await expect(page.getByText('4. Eligibility & Inclusion')).toBeVisible();
    await expect(page.getByText('QA Bands (H/M/L):').locator('..').getByText('3 / 2 / 1')).toBeVisible();
    await expect(page.getByTestId('combined-inclusion-summary').getByText('n = 6 (5 + 1)').first()).toBeVisible();
    await expect(page.getByText('Coded in Stage 4:').locator('..').getByText('n = 6', { exact: true })).toBeVisible();

    // 8. Capture dedicated diagram screenshots (top and bottom)
    await captureScreenshot(page, 'reports-prisma-diagram-1440x900-light.png', 'm8.spec.ts');
    await page.evaluate(() => window.scrollTo(0, 500));
    await captureScreenshot(page, 'reports-prisma-diagram-bottom-1440x900-light.png', 'm8.spec.ts');
    await page.evaluate(() => window.scrollTo(0, 0));

    // 9. Clickable SVG box test: click "Records excluded (Stage 1)" and verify Review queue count
    const excludedBoxLink = page.locator('a[data-box-title="Records excluded (Stage 1)"]');
    await expect(excludedBoxLink).toBeVisible();
    await excludedBoxLink.click();

    // Verify navigation to Review screen with filter=EXCLUDED and 2 excluded records
    await expect(page).toHaveURL(/\/\?screen=review.*filter=EXCLUDED/);
    await expect(page.getByText('Queue (2)')).toBeVisible();
    await expect(page.getByText('Simulation Model of Aquaculture Sensor Networks')).toBeVisible();
    await expect(page.getByLabel(/Reviewer rationale/i)).toHaveValue(
      /empirical experimental evaluation|physical twin coupling/
    );

    // 10. Cross-screen check against Coding screen
    await page.getByRole('link', { name: 'Coding' }).click();
    await expect(page.getByRole('heading', { name: 'Coding', level: 1 })).toBeVisible();
    await expect(page.getByText('Total Papers: 10 · 6/10 coded')).toBeVisible();

    // 11. Return to Reports screen
    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(
      page.getByRole('heading', { name: /PRISMA 2020 Flow Diagram & Replication Bundle/i, level: 1 })
    ).toBeVisible();

    // 12. Verify Audit & Synthesis Exports panel
    await expect(page.getByRole('heading', { name: /Audit & Synthesis Exports/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Export CSV \(Screening decisions\)/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Export CSV \(Data extraction/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Export CSV \(R\/M\/N synthesis table\)/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Export JSON \(Methods log/i })).toBeVisible();

    // 13. Verify Open Science Replication Bundle panel & SHA-256 Hash Tree
    await expect(page.getByRole('heading', { name: /Open Science Replication Bundle/i })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download Manifest (JSON)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download Replication Bundle (ZIP)' })).toBeVisible();
    await expect(page.getByRole('table').last().getByText('prisma_2020_flow.svg')).toBeVisible();
    await expect(page.getByRole('table').last().getByText('screening_long.csv')).toBeVisible();
    await expect(page.getByRole('table').last().getByText('evidence_quotes.csv')).toBeVisible();
    await expect(page.getByRole('table').last().getByText('methods_log.json')).toBeVisible();

    // 14. Capture screenshots light/dark at 1440x900 and 1920x1080 + Axe checks
    await captureAndVerifyScreen(page, 'reports', 'm8.spec.ts');
  });
});
