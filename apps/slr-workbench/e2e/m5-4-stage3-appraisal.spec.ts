import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { test, expect } from '@playwright/test';
import { createM5V1Database } from './helpers/m5-v1-database';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';
import { createSimpleTestPdf } from '../src/application/__tests__/fixtures/m4-pdf-fixtures';

test.describe('M5.4 Stage 3 Quality Appraisal E2E Spec', () => {
  test('Executes Stage 3 appraisal run on confirmed Stage 2 inclusions, enforces human verification with live band updates and rationale note, and exports quality_appraisal.csv', async ({
    page,
  }) => {
    test.setTimeout(180000);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m54-e2e-'));
    const v1DbPath = path.join(tmpDir, 'v1-m54.db');
    createM5V1Database(v1DbPath);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.4 Quality Appraisal Study');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.4 Quality Appraisal Study')).toBeVisible();

    // 2. Load & freeze protocol
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Import v1 test records
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('tab', { name: 'Manual Entry & v1 Import' }).click();
    await page.getByLabel('v1 SQLite Database Path').fill(v1DbPath);
    await page.getByRole('button', { name: 'Import v1 SQLite Copy (Read-Only)' }).click();
    await expect(
      page.getByText(/Imported v1 SQLite copy: 1 batch\(es\), 74 canonical record\(s\)/)
    ).toBeVisible({ timeout: 15000 });

    // 4. Primary Stage 1 Run (all 74 records)
    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer1 = page.getByRole('dialog');
    await drawer1.locator('#run-provider-select').selectOption('MOCK');
    await drawer1.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer1.getByText(/Target records/)).toBeVisible();
    await drawer1.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText('74/74 done')).toBeVisible({ timeout: 90000 });

    // 5. In Review: confirm Stage 1 inclusion for first record
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await page.getByRole('button', { name: /Include \(I\)/i }).click();
    await page.getByLabel('Reviewer rationale / notes (optional)').fill('Confirmed Stage 1 inclusion');
    await page.getByRole('button', { name: /Save Human Decision/i }).click();
    await expect(page.getByText(/Saved human decision/i)).toBeVisible();

    // 6. Attach PDF to record on Full texts screen (record now sought after Stage 1 inclusion)
    const testPdfBytes = await createSimpleTestPdf(
      'Systematic Literature Review of Digital Twin Architectures in Smart Manufacturing',
      'This systematic review synthesizes literature on architectural patterns for industrial cyber-physical systems with uncertainty bounds within 5%.',
      '10.1000/audit.1'
    );
    const pdfPath = path.join(tmpDir, 'test-paper.pdf');
    fs.writeFileSync(pdfPath, testPdfBytes);

    await page.getByRole('link', { name: 'Full texts', exact: true }).click();
    await page.locator('table tbody tr').first().click();
    await page.locator('input[type="file"]').setInputFiles(pdfPath);
    await page.getByRole('button', { name: 'Attach Full Text' }).click();
    await expect(page.getByText(/Attached full-text report to record/)).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('PDF Verification Check')).toBeVisible({ timeout: 15000 });

    const confirmFileBtn = page.getByRole('button', { name: 'Confirm as correct' });
    await expect(confirmFileBtn).toBeVisible({ timeout: 15000 });
    await confirmFileBtn.click();
    await expect(page.getByText(/Full text confirmed as correct/i)).toBeVisible();

    // 7. Runs screen: Stage 2 Full-Text Eligibility Run
    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer2 = page.getByRole('dialog');
    await drawer2.locator('#run-provider-select').selectOption('MOCK');
    await drawer2.getByLabel('Screening stage').selectOption('STAGE_2');
    await drawer2.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer2.getByText(/Target records \(Stage 2\)/i)).toBeVisible();
    await drawer2.getByRole('button', { name: 'Start Stage 2 Run' }).click();
    const stage2Row = page.getByRole('row').filter({ hasText: /Stage 2/i }).first();
    await expect(stage2Row).toBeVisible({ timeout: 30000 });
    await expect(stage2Row.getByText('1/1 done')).toBeVisible({ timeout: 45000 });

    // 8. Confirm human Stage 2 inclusion for this record in Review
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await page.getByRole('button', { name: 'Stage 2 (Full-Text Eligibility)' }).click();
    await expect(page.getByRole('heading', { name: 'Stage 2 Full-Text Review Queue', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: /Include \(I\)/i }).click();
    await page.getByLabel('Reviewer rationale / notes (optional)').fill('Confirmed Stage 2 full text eligibility');
    await page.getByRole('button', { name: /Save Human Decision/i }).click();
    await expect(page.getByText(/Saved human decision/i)).toBeVisible();

    // 9. Runs screen: Stage 3 Quality Appraisal Run
    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer3 = page.getByRole('dialog');
    await drawer3.locator('#run-provider-select').selectOption('MOCK');
    await drawer3.getByLabel('Screening stage').selectOption('STAGE_3');
    await drawer3.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer3.getByText(/Target records \(Stage 3\)/i)).toBeVisible();
    await drawer3.getByRole('button', { name: 'Start Stage 3 Run' }).click();
    const stage3Row = page.getByRole('row').filter({ hasText: /Stage 3/i }).first();
    await expect(stage3Row).toBeVisible({ timeout: 30000 });
    await expect(stage3Row.getByText('1/1 done')).toBeVisible({ timeout: 45000 });

    // 10. Review screen: Stage 3 Quality Appraisal
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await page.getByRole('button', { name: 'Stage 3 (Quality Appraisal)' }).click();
    await expect(page.getByRole('heading', { name: 'Stage 3 Quality Appraisal Queue', level: 1 })).toBeVisible();

    // Verify live total without prior human scores displays unscored dash and Save is disabled
    await expect(page.getByText(/Your total — · AI 6\.5/i)).toBeVisible();
    await captureAndVerifyScreen(page, 'review-stage3-appraisal-loaded', 'm5-4-stage3-appraisal.spec.ts');

    const saveButton = page.getByRole('button', { name: /Save Human Decision/i });
    await expect(saveButton).toBeDisabled();

    // Score all QA items (QA1 = 0.5, QA2..QA8 = 1.0)
    await page.getByRole('button', { name: 'QA1 score 0.5' }).click();
    await page.getByRole('button', { name: 'QA2 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA3 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA4 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA5 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA6 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA7 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA8 score 1.0' }).click();

    await expect(page.getByText(/Your total 7\.5 \/ 8 · High · AI 6\.5/i)).toBeVisible();

    // Check rationale requirement warning when score modified
    await expect(page.getByText(/Rationale is required when modifying quality appraisal scores/i)).toBeVisible();
    await expect(saveButton).toBeDisabled();

    // Fill required rationale
    await page.getByLabel('Reviewer rationale / notes').fill('Adjusted QA1 methodology score based on full-text telemetry details.');
    await expect(saveButton).toBeEnabled();
    await saveButton.click();
    await expect(page.getByText(/Saved human Stage 3 appraisal/i)).toBeVisible();

    // Verify rationale remains visible immediately after save and after full page reload
    await expect(page.getByLabel('Reviewer rationale / notes')).toHaveValue(
      'Adjusted QA1 methodology score based on full-text telemetry details.'
    );
    await expect(page.getByText(/Rationale is required when modifying quality appraisal scores/i)).not.toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Stage 3 Quality Appraisal Queue', level: 1 })).toBeVisible();
    await expect(page.getByText(/Your total 7\.5 \/ 8 · High · AI 6\.5/i)).toBeVisible();
    await expect(page.getByLabel('Reviewer rationale / notes')).toHaveValue(
      'Adjusted QA1 methodology score based on full-text telemetry details.'
    );
    await expect(page.getByText(/Rationale is required when modifying quality appraisal scores/i)).not.toBeVisible();

    // 11. Reports screen: Export quality_appraisal.csv
    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(page.getByRole('heading', { name: /PRISMA 2020 Flow Diagram/i, level: 1 })).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Export CSV \(Quality appraisal \(QA\)\)/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/quality_appraisal.*\.csv$/);

    const downloadPath = path.join(tmpDir, 'downloaded_quality_appraisal.csv');
    await download.saveAs(downloadPath);
    const csvContent = fs.readFileSync(downloadPath, 'utf8');

    expect(csvContent).toContain('qa1_model_score');
    expect(csvContent).toContain('qa1_human_score');
    expect(csvContent).toContain('qa1_agreement');
    expect(csvContent).toContain('qa_total');
    expect(csvContent).toContain('qa_band');
    expect(csvContent).toContain('verification_status');
    expect(csvContent).toContain('sensitivity_analysis_exclude_low_quality');
    expect(csvContent).toContain('sensitivity_include');
    expect(csvContent).toContain('VERIFIED');
    expect(csvContent).toContain('Adjusted QA1 methodology score based on full-text telemetry details.');

    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });
});
