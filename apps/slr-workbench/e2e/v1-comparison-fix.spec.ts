import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { test, expect } from '@playwright/test';
import { createM5V1Database } from './helpers/m5-v1-database';

test.describe('V1 Comparison Fix E2E - Note Persistence, Classification & Stable Row Order', () => {
  test('Types note, clicks classification, reloads, and verifies persistence & row stability', async ({
    page,
  }) => {
    test.setTimeout(180000);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-v1-fix-e2e-'));
    const v1DbPath = path.join(tmpDir, 'v1-seed.db');
    createM5V1Database(v1DbPath);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('V1 Comparison Fix E2E Study');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('V1 Comparison Fix E2E Study')).toBeVisible();

    // 2. Seed & freeze protocol
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Import v1 SQLite
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('tab', { name: 'Manual Entry & v1 Import' }).click();
    await page.getByLabel('v1 SQLite Database Path').fill(v1DbPath);
    await page.getByRole('button', { name: 'Import v1 SQLite Copy (Read-Only)' }).click();
    await expect(page.getByText(/Imported v1 SQLite copy: 1 batch\(es\), 74 canonical record\(s\)/)).toBeVisible({
      timeout: 15000,
    });

    // 4. Run Stage 1 Mock screening
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.locator('#run-provider-select').selectOption('MOCK');
    await drawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer.getByText(/Target records/)).toBeVisible();
    await drawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText('74/74 done')).toBeVisible({ timeout: 90000 });

    // 5. Navigate to Validation -> v1 Reference Comparison
    await page.getByRole('link', { name: /Validation/ }).click();
    await page.getByRole('button', { name: 'v1 Reference Comparison' }).click();
    await expect(page.getByRole('heading', { name: 'Reference (v1) vs Current (v2) Comparison' })).toBeVisible();

    // Filter to Disagreements
    await page.getByRole('button', { name: /Disagreements \(/ }).click();
    const rows = page.locator('tbody tr');
    await expect(rows.first()).toBeVisible();

    // Record initial record IDs and titles of the first two rows
    const firstRowRecordId = await rows.nth(0).locator('[data-identifier="record-id"]').innerText();
    const firstRowTitle = await rows.nth(0).locator('[data-identifier="paper-title"]').innerText();
    const secondRowRecordId = await rows.nth(1).locator('[data-identifier="record-id"]').innerText();

    // Type a note in row 0
    const noteInput = rows.nth(0).getByPlaceholder('Add note...');
    await noteInput.fill('Observer pattern verified under D1 protocol amendment');
    await noteInput.blur();

    // Verify "Saved" appears
    await expect(rows.nth(0).getByText('Saved')).toBeVisible({ timeout: 10000 });

    // Click classification button "Intended change (protocol decision)"
    await rows.nth(0).getByRole('button', { name: 'Intended change (protocol decision)' }).click();
    await expect(rows.nth(0).getByText('Saved')).toBeVisible({ timeout: 10000 });

    // Check row position has NOT moved: row 0 still has firstRowRecordId
    const currentRowRecordId = await rows.nth(0).locator('[data-identifier="record-id"]').innerText();
    expect(currentRowRecordId).toBe(firstRowRecordId);

    // 6. Reload page
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Validation$/i, level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'v1 Reference Comparison' }).click();
    await page.getByRole('button', { name: /Disagreements \(/ }).click();

    // Verify note, classification, and row position remain unchanged after reload
    const afterReloadRow0 = page.locator('tbody tr').nth(0);
    const afterReloadRecordId = await afterReloadRow0.locator('[data-identifier="record-id"]').innerText();
    const afterReloadTitle = await afterReloadRow0.locator('[data-identifier="paper-title"]').innerText();
    const afterReloadRow1 = page.locator('tbody tr').nth(1);
    const afterReloadRow1RecordId = await afterReloadRow1.locator('[data-identifier="record-id"]').innerText();

    expect(afterReloadRecordId).toBe(firstRowRecordId);
    expect(afterReloadTitle).toBe(firstRowTitle);
    expect(afterReloadRow1RecordId).toBe(secondRowRecordId);

    const reloadedNoteInput = afterReloadRow0.getByPlaceholder('Add note...');
    await expect(reloadedNoteInput).toHaveValue('Observer pattern verified under D1 protocol amendment');

    // Classification button is selected (accent style)
    const intendedBtn = afterReloadRow0.getByRole('button', { name: 'Intended change (protocol decision)' });
    await expect(intendedBtn).toHaveClass(/bg-accent/);

    // Export CSV
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain('v1_comparison_');

    // Cleanup tmpDir
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
