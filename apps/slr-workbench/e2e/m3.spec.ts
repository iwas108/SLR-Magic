import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen, captureScreenshot } from './helpers/screenshot-helper';

test.describe('Milestone M3 E2E Smoke — Stage 1 LLM Runs & Split-View Review Workbench', () => {
  test('freeze protocol -> import records -> preview & start Mock Stage 1 run -> re-derive offline -> review queue with Blind Mode & keyboard shortcuts', async ({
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

    // 1. Create a fresh project for M3
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M3 Stage 1 Screening & Review Study');
    await page
      .getByLabel('Description (optional)')
      .fill('Stage 1 LLM screening engine, quote verification, and human review queue');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(
      page.getByRole('table').getByText('M3 Stage 1 Screening & Review Study')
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

    // 3. Create search & import 3 records on Searches & Import screen
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('3');
    await page
      .getByLabel('Boolean Search String')
      .fill('TITLE-ABS-KEY("digital twin" AND "edge")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(page.getByText('Created search log entry for Scopus (S1).')).toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const m3Csv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Lovelace, A.","Edge Digital Twin for Precision Greenhouse Irrigation Control",2025,"Computers and Electronics in Agriculture","10.1016/j.compag.2025.301","We deploy a real-time digital twin on an STM32 edge controller for closed-loop greenhouse irrigation actuation.","digital twin; edge","irrigation","Article","2-s2.0-901","5"',
      '"Turing, A.","A Systematic Literature Review of Agricultural Digital Twins",2024,"Agri Reviews","10.1016/j.agri.2024.302","This systematic review synthesizes 60 primary studies on agricultural digital twins and bibliometric trends.","systematic review","survey","Review","2-s2.0-902","12"',
      '"Hopper, G.","Wearable Patient Digital Twin for Clinical Rehabilitation Monitoring",2025,"Journal of Medical Systems","10.1016/j.jms.2025.303","We evaluate a clinical patient rehabilitation monitoring twin in hospital wards without physical asset actuation.","clinical; patient","hospital","Article","2-s2.0-903","3"',
    ].join('\n');

    await page.getByLabel('Import File Name').fill('scopus-m3.csv');
    await page.getByLabel('Raw File Content').fill(m3Csv);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(
      page.getByText(/Imported 3 row\(s\) \(3 new canonical record\(s\)\)/)
    ).toBeVisible();

    // 4. Navigate to Runs screen, preview and start a Mock Stage 1 run
    await page.getByRole('link', { name: /Runs/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Screening & Extraction Runs', level: 1 })
    ).toBeVisible();

    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer = page.getByRole('dialog', { name: 'New Stage 1 Screening Run' });
    await expect(drawer).toBeVisible();

    // Verify Gemini cost-confirmation dialog requirement and capture screenshot
    await drawer.getByLabel('Screening provider').selectOption('GEMINI');
    await drawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await drawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    const costConfirmDialog = page.getByRole('alertdialog');
    await expect(costConfirmDialog).toBeVisible();
    await expect(costConfirmDialog.getByText(/Confirm Gemini Run Cost/i)).toBeVisible();
    await captureScreenshot(page, 'runs-cost-confirmation-1440x900-light.png', 'm3.spec.ts');
    await costConfirmDialog.getByRole('button', { name: 'Cancel' }).click();

    // Switch back to Mock for the actual test execution
    await drawer.getByLabel('Screening provider').selectOption('MOCK');
    await drawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer.getByText('Target records')).toBeVisible();

    await drawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(
      page.getByText(/Started Stage 1 run \(Mock \/ mock-stage1\)\./i)
    ).toBeVisible();
    await expect(page.getByText('3/3 done')).toBeVisible();

    // Test offline re-derivation from stored llm_calls
    await page.getByRole('button', { name: 'Re-derive from stored responses' }).click();
    await expect(
      page.getByText(/Re-derived 3 Stage 1 results offline from 3 stored LLM calls\./i)
    ).toBeVisible();

    await captureAndVerifyScreen(page, 'runs', 'm3.spec.ts');

    // 5. Navigate to Review screen, test Blind Mode, keyboard shortcuts, and human decision
    await page.getByRole('link', { name: 'Open Review Queue' }).click();
    await expect(
      page.getByRole('heading', { name: 'Stage 1 Screening Review Queue', level: 1 })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expand review queue' })).toBeVisible();
    await page.getByRole('button', { name: 'Expand review queue' }).click();
    await expect(page.getByRole('button', { name: 'Collapse review queue' })).toBeVisible();
    await expect(page.getByText('Record 1 of 3')).toBeVisible();

    // Toggle Blind Mode ON -> AI assessment hidden behind blind-mode-shield
    await page.getByLabel(/Blind Mode/).check();
    await expect(page.getByTestId('blind-mode-shield')).toBeVisible();

    // Toggle Blind Mode OFF -> AI assessment visible
    await page.getByLabel(/Blind Mode/).uncheck();
    await expect(page.getByTestId('blind-mode-shield')).toHaveCount(0);
    await expect(page.getByText(/EC-1 · Publication type or language/)).toBeVisible();

    // Open keyboard shortcuts legend via button
    await page.getByRole('button', { name: 'Shortcuts (?)' }).click();
    await expect(
      page.getByRole('region', { name: 'Keyboard shortcuts legend' })
    ).toBeVisible();

    await captureAndVerifyScreen(page, 'review', 'm3.spec.ts');

    // Record a human decision via keyboard shortcut ('e' then '2') and Save button
    await page.keyboard.press('e');
    await page.keyboard.press('2');
    await page
      .getByLabel('Reviewer rationale / notes (optional)')
      .fill('Verified human exclusion override during M3 E2E test');
    await page.getByRole('button', { name: 'Save Human Decision' }).click();

    await expect(page.getByText(/Saved human decision \(EXCLUDE/)).toBeVisible();
    await expect(page.getByText(/HUMAN:\s*Exclude/i)).toBeVisible();
  });
});
