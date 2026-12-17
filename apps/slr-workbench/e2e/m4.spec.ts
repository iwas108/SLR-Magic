import path from 'node:path';
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { captureScreenshot } from './helpers/screenshot-helper';
import {
  captureAndVerifyScreen,
  getM4Scopus520Csv,
  prepare20PagePdfLibrary,
} from './helpers/m4-test-helpers';

test.describe('Milestone M4 E2E Smoke — Full-Text Retrieval & Stages 2–3 Screening/QA', () => {
  test('Stage 1 include -> Full-text folder match & manual attach -> Stage 2 & Stage 3 Mock runs -> Stage 2 & Stage 3 human review', async ({
    page,
  }) => {
    test.setTimeout(360000);
    const pdfRoot = process.env.SLR_PDF_ROOT
      ? path.resolve(process.env.SLR_PDF_ROOT)
      : path.join(process.cwd(), 'data', 'e2e-pdfs');
    const tmpFolder = path.join(pdfRoot, 'pdf_library');
    const samplePdfPath = await prepare20PagePdfLibrary(tmpFolder);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.request.patch('/api/system/status', { data: { theme: 'light' } });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Top-bar worker popover screenshots in online state (Restart worker visible, PID shown)
    const workerTrigger = page.locator('button[aria-label^="System status:"]').first();
    await expect(workerTrigger).toBeVisible();
    await expect(workerTrigger).toHaveText(/Worker: key available|Worker: no key|Worker: busy/, { timeout: 20000 });
    await workerTrigger.click();
    await expect(page.getByText('System Health')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Restart worker' })).toBeVisible();
    await expect(page.locator('div:has-text("Worker PID:")').locator('span.font-mono')).toBeVisible();
    if (!process.env.SLR_SCREENSHOT_DIR) {
      await page.screenshot({ path: path.resolve('docs/screenshots/topbar-worker-popover-light.png') });
    }
    await captureScreenshot(page, 'topbar-worker-popover-light.png', 'm4.spec.ts');

    // Switch to dark theme and capture popover
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await workerTrigger.click();
    await expect(page.getByText('System Health')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Restart worker' })).toBeVisible();
    if (!process.env.SLR_SCREENSHOT_DIR) {
      await page.screenshot({ path: path.resolve('docs/screenshots/topbar-worker-popover-dark.png') });
    }
    await captureScreenshot(page, 'topbar-worker-popover-dark.png', 'm4.spec.ts');

    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // 1. Create a fresh project for M4
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M4 Full Texts & Stages 2-3 Study');
    await page.getByLabel('Description (optional)').fill(
      'Full-text retrieval, hygiene checks, Stage 2 eligibility, and Stage 3 quality appraisal'
    );
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M4 Full Texts & Stages 2-3 Study')).toBeVisible({ timeout: 15000 });

    // 2. Seed and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Create search & import 520 records
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('520');
    await page.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("digital twin" AND "greenhouse")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    await page.getByLabel('Import File Name').fill('scopus-520-records.csv');
    await page.getByLabel('Raw File Content').fill(getM4Scopus520Csv());
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(
      page.getByText(/Imported 520 row\(s\) \(520 new canonical record\(s\)\)/)
    ).toBeVisible({ timeout: 60000 });

    // 4. Run Stage 1 Mock screening
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer1 = page.getByRole('dialog');
    await drawer1.locator('#run-provider-select').selectOption('MOCK');
    await drawer1.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer1.getByText(/Target records/)).toBeVisible();
    await drawer1.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText(/Started Stage 1 run \(Mock.*\/ mock-stage1\)\./i)).toBeVisible({ timeout: 60000 });
    await expect(page.getByText('520/520 done')).toBeVisible({ timeout: 60000 });

    // 5. Navigate to Full texts screen
    await page.getByRole('link', { name: /Full texts/ }).click();
    await expect(page.getByRole('heading', { name: /Full texts/i, level: 1 })).toBeVisible();

    await page.getByTestId('add-pdfs-split-button').click();
    await page.getByTestId('add-pdfs-import-library').click();
    await expect(page.getByText(/Folder: pdf_library/)).toBeVisible();

    const attachBtn = page.getByTestId('attach-record-id-matches-btn');
    if (await attachBtn.isVisible({ timeout: 2000 }).catch(() => false) && await attachBtn.isEnabled().catch(() => false)) {
      await attachBtn.click();
    } else {
      const doiBtn = page.getByTestId('attach-doi-matches-btn');
      if (await doiBtn.isVisible({ timeout: 2000 }).catch(() => false) && await doiBtn.isEnabled().catch(() => false)) await doiBtn.click();
    }
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Bidirectional Digital Twin for Robotic Drip Irrigation Scheduling' }).click();
    await page.getByLabel('Not-Retrieved Reason').selectOption('NO_ACCESS');
    await page.getByRole('button', { name: 'Mark Not Retrieved' }).click();
    await expect(page.getByText(/Marked record as not retrieved/i)).toBeVisible();

    await page.locator('input[type="file"]').setInputFiles(samplePdfPath);
    await page.getByRole('button', { name: 'Attach Full Text' }).click();
    await expect(page.getByText(/Attached full-text report to record/)).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Pages:\s*20/)).toBeVisible();
    await expect(page.getByText(/Text quality:/)).toBeVisible();
    await page.getByRole('button', { name: 'Back to Full texts' }).click();
    await expect(page.getByRole('table').getByText('OK', { exact: true }).first()).toBeVisible();
    await captureAndVerifyScreen(page, 'fulltexts');

    // 6. Navigate to Runs screen and run Stage 2 & Stage 3 Mock runs
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer2 = page.getByRole('dialog');
    await drawer2.locator('#run-provider-select').selectOption('MOCK');
    await drawer2.getByLabel('Screening stage').selectOption('STAGE_2');
    await drawer2.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer2.getByText('Target records (Stage 2)')).toBeVisible();
    await drawer2.getByRole('button', { name: 'Start Stage 2 Run' }).click();
    await expect(page.getByText(/Started Stage 2 run \(Mock.*\/ mock-stage2\)\./i)).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('1/1 done')).toBeVisible({ timeout: 30000 });

    // 7. Review screen: Stages 1, 2 + Checkpoint extras
    await page.getByRole('link', { name: 'Open Review Queue' }).click();
    await expect(page.getByRole('heading', { name: 'Stage 1 Screening Review Queue', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Expand review queue' }).click();
    await expect(page.getByText(/Record 1 of 520/i)).toBeVisible();
    await captureAndVerifyScreen(page, 'review-stage1-blind-off');
    await page.getByLabel('Blind Mode').check();
    await expect(page.getByTestId('blind-mode-shield')).toBeVisible();
    await captureAndVerifyScreen(page, 'review-stage1-blind-on');
    await page.getByLabel('Blind Mode').uncheck();
    await page.getByRole('button', { name: 'Stage 2 (Full-Text Eligibility)' }).click();
    await expect(page.getByRole('heading', { name: 'Stage 2 Full-Text Review Queue', level: 1 })).toBeVisible();
    await expect(page.getByText(/EC-4 · No model-based twin/)).toBeVisible();
    await captureAndVerifyScreen(page, 'review-stage2-blind-off');
    await page.getByLabel('Blind Mode').check();
    await expect(page.getByTestId('blind-mode-shield')).toBeVisible();
    await captureAndVerifyScreen(page, 'review-stage2-blind-on');
    await page.getByLabel('Blind Mode').uncheck();

    // Checkpoint B.1 extras: Collapsed queue rail
    await page.getByRole('button', { name: 'Collapse review queue' }).click();
    await expect(page.getByLabel('Collapsed Review Queue')).toBeVisible();
    await captureScreenshot(page, 'review-queue-collapsed-1440x900-light.png', 'm4.spec.ts');
    await page.getByRole('button', { name: 'Expand review queue' }).click();

    // Carry-over Rule 2: Full text tab scrolled to page 7 of 20 with highlighted quote & page marker
    await page.getByRole('tab', { name: 'Full text' }).click();
    await page.locator('#pdf-page-7').scrollIntoViewIfNeeded();
    await expect(page.getByText('Page 7 of 20')).toBeVisible();
    await captureScreenshot(page, 'review-page7-1440x900-light.png', 'm4.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await captureScreenshot(page, 'review-page7-1440x900-dark.png', 'm4.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Carry-over Rule 5: Exclude flow with inline protocol criteria reasons open
    await page.getByRole('button', { name: 'Stage 2 (Full-Text Eligibility)' }).click();
    await page.getByRole('button', { name: /Exclude/ }).click();
    await expect(page.getByText('Select primary exclusion criterion:')).toBeVisible();
    await captureScreenshot(page, 'review-exclude-flow-1440x900-light.png', 'm4.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await captureScreenshot(page, 'review-exclude-flow-1440x900-dark.png', 'm4.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    // Confirm Stage 2 human inclusion (M5.4 requirement for Stage 3 eligibility)
    await page.getByRole('button', { name: /Include \(I\)/i }).click();
    await page.getByRole('button', { name: /Save Human Decision/i }).click();
    await expect(page.getByText(/Saved human decision/i)).toBeVisible();
    await expect(page.getByText(/Last: Include/)).toBeVisible();

    // Run Stage 3 appraisal run on confirmed Stage 2 inclusion
    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Screening & Extraction Runs', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer3 = page.getByRole('dialog');
    await drawer3.locator('#run-provider-select').selectOption('MOCK');
    await drawer3.getByLabel('Screening stage').selectOption('STAGE_3');
    await drawer3.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer3.getByText('Target records (Stage 3)')).toBeVisible();
    await drawer3.getByRole('button', { name: 'Start Stage 3 Run' }).click();
    await expect(
      page.getByRole('table').getByText('STAGE_3').or(page.getByRole('table').getByText('Stage 3')).first()
    ).toBeVisible({ timeout: 30000 });
    await captureAndVerifyScreen(page, 'runs');

    // Return to Review queue for Stage 3 Quality Appraisal
    await page.getByRole('link', { name: 'Open Review Queue' }).click();
    await page.getByRole('button', { name: 'Stage 3 (Quality Appraisal)' }).click();
    await expect(page.getByRole('heading', { name: 'Stage 3 Quality Appraisal Queue', level: 1 })).toBeVisible();
    await expect(page.getByText(/QA-1 · Aim and context/).first()).toBeVisible();
    await captureAndVerifyScreen(page, 'review-stage3-blind-off');
    await page.getByLabel('Blind Mode').check();
    await expect(page.getByTestId('blind-mode-shield')).toBeVisible();
    await captureAndVerifyScreen(page, 'review-stage3-blind-on');
    await page.getByLabel('Blind Mode').uncheck();
    await page.getByRole('button', { name: /Show definition for QA-1/i }).click();
    await expect(page.getByText(/operating constraints of the deployment/)).toBeVisible();
    await captureScreenshot(page, 'review-popover-open-1440x900-light.png', 'm4.spec.ts');
    await page.keyboard.press('Escape');

    // Save Stage 3 decision (all QA items must be scored per M5.24)
    await page.getByRole('button', { name: 'QA1 score 0.5' }).click();
    await page.getByRole('button', { name: 'QA2 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA3 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA4 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA5 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA6 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA7 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA8 score 1.0' }).click();
    await page.getByLabel(/Reviewer rationale \/ notes/).fill('Verified Stage 3 quality appraisal in M4 E2E test');
    await page.getByRole('button', { name: 'Save Human Decision' }).click();
    await expect(page.getByText(/Saved human Stage 3 appraisal/)).toBeVisible();
    await expect(page.getByText(/Your total/)).toBeVisible();
    await captureAndVerifyScreen(page, 'review-stage3-appraisal');

    // 8. Projects screen screenshots
    await page.goto('/?screen=projects');
    await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await captureScreenshot(page, 'projects-1440x900-light.png', 'm4.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await captureScreenshot(page, 'projects-1440x900-dark.png', 'm4.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();

    fs.rmSync(tmpFolder, { recursive: true, force: true });
  });
});
