import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen, captureScreenshot } from './helpers/screenshot-helper';
import { createSimpleTestPdf } from '../src/application/__tests__/fixtures/m4-pdf-fixtures';
import { runStage4ViaRunsDrawer } from './helpers/stage4-run-helper';

test.describe('Milestone M6 E2E Smoke — Stage 4 Coding, Review & Amendment (C9)', () => {
  test('Code 3 papers with Mock, human-review and correct one, amend one OTHER, and export CSVs', async ({
    page,
  }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create a fresh project for M6
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M6 Stage 4 Coding Study');
    await page
      .getByLabel('Description (optional)')
      .fill('Acceptance test for Stage 4 extraction, human review, and codebook amendment');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(
      page.getByRole('table').getByText('M6 Stage 4 Coding Study')
    ).toBeVisible();

    // 2. Seed and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();

    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Import 3 papers on Searches & Import screen
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('3');
    await page
      .getByLabel('Boolean Search String')
      .fill('TITLE-ABS-KEY("digital twin")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const rows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Smith, J.","Edge digital twin deployment on STM32 microcontrollers",2026,"IEEE Trans. Ind. Inf.","10.1109/TII.2026.001","Edge digital twins represent a paradigm shift in industrial condition monitoring and cyber-physical drive control. The embedded twin executes on an STM32H743ZI dual-core microcontroller with maximum observed WCET of 124.6 µs. State vectors and covariance matrices reside in 128 KB of zero-wait-state Instruction Tightly Coupled Memory (ITCM) and 512 KB of Data Tightly Coupled Memory (DTCM). The secondary ARM Cortex-M4 core runs with persistent logging constrained to 2048 KB embedded flash storage. Total active electrical power consumption of the dual-core microcontroller was 385 mW at 3.3V supply.","digital twin; edge","edge","Article","2-s2.0-m6-1","10"',
      '"Green, A.","Greenhouse agricultural digital replica for micro-climate control",2026,"Comput. Electron. Agric.","10.1016/j.compag.2026.002","An agricultural greenhouse digital replica deployed on embedded devices. Latency was measured on target.","greenhouse; digital twin","agriculture","Article","2-s2.0-m6-2","5"',
      '"Fisher, B.","Precision aquaculture digital twin",2026,"Aquacult. Eng.","10.1016/j.aquaeng.2026.003","Digital twin monitoring system for automated fish feeding tanks. Inference time was evaluated.","aquaculture; digital twin","fish","Article","2-s2.0-m6-3","8"',
    ];

    await page.getByLabel('Import File Name').fill('scopus-m6.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(
      page.getByText(/Imported 3 row\(s\) \(3 new canonical record\(s\)\)/)
    ).toBeVisible();

    // 3b. Attach full-text PDFs to the 3 records (Stage 4 requires eligible PDFs per BLUEPRINT)
    const activeProjId = await page.evaluate(() => localStorage.getItem('slr.activeProjectId'));
    const recsRes = await page.request.get(`/api/projects/${activeProjId}/records`);
    const recsData = (await recsRes.json()) as { records?: Array<{ id: string }> } | Array<{ id: string }>;
    const recList = Array.isArray(recsData) ? recsData : (recsData.records ?? []);
    const recIds = recList.map((r) => r.id);

    const pdf1Bytes = await createSimpleTestPdf(
      'Edge digital twin deployment on STM32 microcontrollers',
      'Edge digital twins represent a paradigm shift in industrial condition monitoring and cyber-physical drive control. The embedded twin executes on an STM32H743ZI dual-core microcontroller with maximum observed WCET of 124.6 µs. State vectors and covariance matrices reside in 128 KB of zero-wait-state Instruction Tightly Coupled Memory (ITCM) and 512 KB of Data Tightly Coupled Memory (DTCM). The secondary ARM Cortex-M4 core runs with persistent logging constrained to 2048 KB embedded flash storage. Total active electrical power consumption of the dual-core microcontroller was 385 mW at 3.3V supply. Experimental validation was performed on a calibrated motor test stand featuring a 3.7 kW induction machine. To test long-term integrator drift, the drive operated continuously for two hours under rated current. An extended Kalman filter (EKF) formulation estimates five continuous state variables. A CANopen FD interface operating at 5 Mbps nominal bit rate connects to the bus.'
    );
    const pdf2Bytes = await createSimpleTestPdf(
      'Greenhouse agricultural digital replica for micro-climate control',
      'An agricultural greenhouse digital replica deployed on embedded devices. Latency was measured on target.'
    );
    const pdf3Bytes = await createSimpleTestPdf(
      'Precision aquaculture digital twin',
      'Digital twin monitoring system for automated fish feeding tanks. Inference time was evaluated. Precision aquaculture represents a novel domain.'
    );

    const pdfList = [pdf1Bytes, pdf2Bytes, pdf3Bytes];
    for (let i = 0; i < recIds.length; i++) {
      const recId = recIds[i];
      const pdf = pdfList[i];
      if (recId && pdf) {
        await page.request.post(`/api/projects/${activeProjId}/fulltexts`, {
          data: {
            action: 'attach_manual',
            recordId: recId,
            fileName: `paper-${i + 1}.pdf`,
            rawContent: `data:application/pdf;base64,${pdf.toString('base64')}`,
          },
        });
        await page.request.post(`/api/projects/${activeProjId}/review`, {
          data: {
            action: 'record_decision',
            recordId: recId,
            stage: 'STAGE_1',
            decision: 'INCLUDE',
            exclusionCodes: [],
          },
        });
        await page.request.post(`/api/projects/${activeProjId}/review`, {
          data: {
            action: 'record_decision',
            recordId: recId,
            stage: 'STAGE_2',
            decision: 'INCLUDE',
            exclusionCodes: [],
          },
        });
      }
    }

    // 4. Navigate to Coding screen
    await page.getByRole('link', { name: 'Coding' }).click();
    await expect(
      page.getByRole('heading', { name: 'Coding', level: 1 })
    ).toBeVisible();

    // 5. Run Stage 4 coding with Mock Provider via /runs drawer
    await runStage4ViaRunsDrawer(page);

    // Verify stats
    await expect(page.getByText(/Total Papers:\s*3\s*·\s*3\/3 coded/i)).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Coding queue paper list' }).getByText('Valid')
    ).toHaveCount(3);

    // 6. Select Paper 1: capture (a) runtime table, (b) changing to Target, (c) resource budget
    await page.getByLabel(/Papers/i).selectOption({ index: 0 });
    await expect(
      page.getByRole('heading', { name: /Edge digital twin deployment/i })
    ).toBeVisible();

    // Hide toasts so they do not obscure content in screenshots
    await page.evaluate(() => {
      const toasts = document.querySelectorAll<HTMLElement>('[data-sonner-toast]');
      toasts.forEach((t) => {
        t.style.display = 'none';
        t.style.pointerEvents = 'none';
      });
    });

    // (a) Scrolled to runtime_measurements with >= 3 rows and R/M/N strip visible (showing LATENCY: M)
    const runtimeCode = page.locator('code').filter({ hasText: 'runtime_measurements' });
    await runtimeCode.scrollIntoViewIfNeeded();
    await expect(page.locator('[data-dimension-status="LATENCY:M"]')).toBeVisible();
    await expect(page.getByLabel('Dimension row 1')).toHaveValue('LATENCY');
    await expect(page.getByLabel('Measured On row 1')).toHaveValue('HOST');
    await expect(page.getByLabel('Dimension row 2')).toHaveValue('MEMORY');
    await expect(page.getByLabel('Dimension row 3')).toHaveValue('ENERGY');
    await captureScreenshot(page, 'coding-runtime-table-1440x900-light.png', 'm6.spec.ts');

    // (b) Change row 1 measured_on from "HOST" to "TARGET" (strip dynamically changes M -> R)
    await page.getByLabel('Measured On row 1').selectOption('TARGET');
    await expect(page.locator('[data-dimension-status="LATENCY:R"]')).toBeVisible();
    await captureScreenshot(page, 'coding-runtime-target-1440x900-light.png', 'm6.spec.ts');

    // (c) Scrolled to resource_budget with rows
    const budgetCode = page.locator('code').filter({ hasText: 'resource_budget' });
    await budgetCode.scrollIntoViewIfNeeded();
    await expect(page.getByLabel('Resource row 1')).toHaveValue('Flash storage');
    await expect(page.getByLabel('Limit value row 1')).toHaveValue('2048');
    await expect(page.getByLabel('Resource row 2')).toHaveValue('DTCM memory');
    await expect(page.getByLabel('Limit value row 2')).toHaveValue('512');
    await captureScreenshot(page, 'coding-resource-budget-1440x900-light.png', 'm6.spec.ts');

    // Scroll back to top
    await page.locator('header').first().scrollIntoViewIfNeeded();

    // Change physical_twin_type to EMULATED
    await page.getByRole('button', { name: /EMULATED/ }).click();
    await page.getByRole('button', { name: /Save Human Review/i }).click();
    await expect(page.getByText(/Human review saved successfully/i)).toBeVisible();

    // Verify human coder badge and HIL flag
    await expect(page.getByText('HUMAN (researcher)')).toBeVisible();
    await expect(page.getByText('HIL Flag').locator('..').getByText('Yes', { exact: true })).toBeVisible();

    // 7. Select Paper 3 with OTHER domain and propose codebook amendment
    await page.getByLabel(/Papers/i).selectOption({ index: 2 });
    await expect(
      page.getByRole('heading', { name: /Precision aquaculture digital twin/i })
    ).toBeVisible();
    await expect(page.getByText(/OTHER value specified:/i)).toBeVisible();

    await page.getByRole('button', { name: /Propose Codebook Amendment/i }).click();
    const dialog = page.getByRole('dialog', { name: /Codebook Amendment Drawer/i });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('New Standard Code').fill('PRECISION_AQUACULTURE');
    await dialog.getByLabel('Human-Readable Label').fill('Precision Aquaculture');
    await dialog
      .getByLabel('Methodological Rationale')
      .fill('Fish farming and aquaculture digital twins appeared with sufficient frequency.');
    await dialog.getByRole('button', { name: 'Propose Amendment' }).click();

    await expect(
      page.getByText(/Amendment proposed successfully: Precision Aquaculture/)
    ).toBeVisible();

    // 8. Verify export links exist in More actions menu
    await page.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('menuitem', { name: /Export Long CSV/i })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /Export Wide CSV/i })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /Replication Supplement/i })).toBeVisible();
    await page.keyboard.press('Escape');

    // Select Paper 1 to display all three item-list tables, R/M/N strip, and evidence quotes
    await page.getByLabel(/Papers/i).selectOption({ index: 0 });
    await expect(
      page.getByRole('heading', { name: /Edge digital twin deployment/i })
    ).toBeVisible();

    // 9. Capture screenshots light/dark at 1440x900 and 1920x1080 + Axe checks
    await captureAndVerifyScreen(page, 'coding', 'm6.spec.ts');
  });
});
