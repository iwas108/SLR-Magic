import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { test, expect } from '@playwright/test';
import { createM5V1Database } from './helpers/m5-v1-database';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('M5.1 Stage 1 Close-out Realistic E2E', () => {
  test('Executes Stage 1, runs 5% repeat run, verifies agreement CIs and per-criterion table, tests blind audit shielding, and promotes false negative', async ({
    page,
  }) => {
    test.setTimeout(180000);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m51-e2e-'));
    const v1DbPath = path.join(tmpDir, 'v1-m51.db');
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
    await page.getByLabel('Project name').fill('M5.1 Stage 1 Closeout Project');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.1 Stage 1 Closeout Project')).toBeVisible();

    // 2. Load and freeze protocol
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
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.locator('#run-provider-select').selectOption('MOCK');
    await drawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer.getByText(/Target records/)).toBeVisible();
    await drawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText('74/74 done')).toBeVisible({ timeout: 90000 });

    // 5. Repeat Run (5% repeat run target scope)
    await page.getByRole('button', { name: 'New Run' }).click();
    const repDrawer = page.getByRole('dialog');
    await repDrawer.locator('#run-provider-select').selectOption('MOCK');
    await repDrawer.locator('#run-scope-select').selectOption('REPEAT_SAMPLE');
    await repDrawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(repDrawer.getByText(/Target records/)).toBeVisible();
    await repDrawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText('done').first()).toBeVisible({ timeout: 30000 });

    // 6. Navigate to Validation screen
    await page.getByRole('link', { name: /Validation/ }).click();
    await expect(page.getByRole('heading', { name: /^Validation$/i, level: 1 })).toBeVisible();

    // Check Agreement Tab: Verify repeat run agreement & criteria table
    await page.getByRole('button', { name: 'Agreement & Benchmark Recall' }).click();
    await expect(page.getByText('Repeat-Run Per-Criterion Agreement (Stage 1)')).toBeVisible();
    await expect(page.getByRole('cell', { name: 'EC-1' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'EC-2' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'EC-3' })).toBeVisible();

    await captureAndVerifyScreen(
      page,
      'M5.1-validation-agreement',
      'm5-1-stage1-closeout.spec.ts'
    );

    // Check Samples Tab: Blind Audit Shielding and False Negative Promotion
    await page.getByRole('button', { name: 'Stage 1 Exclusion Audit' }).click();
    await page.getByLabel('Explicit Seed').fill('m51-closeout-seed');
    await page.getByLabel('Target Size (n)').fill('2');
    await page.getByRole('button', { name: 'Draw Sample' }).click();
    await expect(page.getByText(/Sample drawn successfully/)).toBeVisible();

    // Verify blind mode shield is active for unreviewed item
    await expect(page.locator('[data-testid="blind-mode-shield"]')).toBeVisible();

    // Review item #1 as INCLUDE (overriding AI exclusion)
    await page.getByRole('button', { name: 'INCLUDE' }).click();
    await page.getByLabel('Blind audit rationale').fill('Human deemed relevant in audit');
    await page.getByRole('button', { name: 'Save Blind Decision' }).click();

    // Verify AI decision is STILL shielded after saving 1 item because sample has 2 items (Carry-over Rule 8)
    // Pane auto-advances to item #2; click "Prev" to return to item #1
    await page.getByRole('button', { name: 'Prev' }).click();
    await expect(page.locator('[data-testid="blind-mode-shield"]')).toBeVisible();
    await expect(page.getByText(/AI decision shielded until entire audit sample is completed/)).toBeVisible();

    // Now complete the sample by navigating to item #2 and reviewing as EXCLUDE
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'EXCLUDE' }).click();
    await page.getByRole('button', { name: 'Save Blind Decision' }).click();

    // Now sample is complete (2/2): navigate back to item #1 and verify AI decision is unblinded
    await page.getByRole('button', { name: 'Prev' }).click();
    await expect(page.getByText(/Unblinded AI decision/)).toBeVisible();

    // Verify "Promote to Stage 1 Human Include" button appears for this false negative
    const promoteBtn = page.getByRole('button', { name: 'Promote to Stage 1 Human Include' });
    await expect(promoteBtn).toBeVisible();

    await captureAndVerifyScreen(
      page,
      'M5.1-blind-audit-unblinded',
      'm5-1-stage1-closeout.spec.ts'
    );

    // Click promote button
    await promoteBtn.click();
    await expect(page.getByText('Promoted to Stage 1 human include decision.')).toBeVisible();

    // Cleanup
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
