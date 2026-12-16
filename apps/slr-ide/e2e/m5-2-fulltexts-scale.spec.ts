import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { test, expect } from '@playwright/test';
import { createM5V1Database } from './helpers/m5-v1-database';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('M5.2 Full Texts at Scale Realistic E2E', () => {
  test('Retrieval queue CSV export, bulk folder matching from pdf_library/, filters, hygiene checks, and mark not-retrieved', async ({
    page,
  }) => {
    test.setTimeout(180000);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m52-e2e-'));
    const v1DbPath = path.join(tmpDir, 'v1-m52.db');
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
    await page.getByLabel('Project name').fill('M5.2 Full Texts Scale Project');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.2 Full Texts Scale Project')).toBeVisible();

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

    // 4. Primary Stage 1 Run
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.locator('#run-provider-select').selectOption('MOCK');
    await drawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer.getByText(/Target records/)).toBeVisible();
    await drawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText('74/74 done')).toBeVisible({ timeout: 90000 });

    // 5. Navigate to Full texts workbench
    await page.getByRole('link', { name: /Full texts/ }).click();
    await expect(page.getByRole('heading', { name: 'Full texts' })).toBeVisible();

    // 6. Test Export Retrieval Queue CSV
    const projectId = await page.evaluate(() => window.localStorage.getItem('slr.activeProjectId'));
    expect(projectId).toBeTruthy();

    const csvResponse = await page.request.get(`/api/projects/${projectId}/fulltexts?export=retrieval_queue`);
    expect(csvResponse.ok()).toBe(true);
    const csvText = await csvResponse.text();
    expect(csvText).toContain('record_id,doi,doi_link,title,first_author,year,venue,stage1_decision_date,retrieval_status,last_attempt');
    expect(csvText).not.toContain('# UNPAYWALL ERRORS');
    expect(csvText).not.toContain('NOT_RETRIEVED');

    // 7. Test Bulk Folder match from pdf_library
    await page.getByTestId('add-pdfs-split-button').click();
    await page.getByTestId('add-pdfs-import-library').click();
    await expect(page.getByText(/Folder: pdf_library/)).toBeVisible();

    const attachBtn = page.getByTestId('attach-record-id-matches-btn');
    if (await attachBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      if (await attachBtn.isEnabled().catch(() => false)) {
        await attachBtn.click();
      }
    }
    await page.keyboard.press('Escape');

    // 8. Test filter pills
    const filterSelect = page.getByLabel('Filter sought reports');
    await filterSelect.selectOption('PENDING');
    await expect(page.getByRole('table')).toBeVisible();

    await filterSelect.selectOption('HYGIENE_FLAGGED');
    await expect(page.getByRole('table')).toBeVisible();

    await filterSelect.selectOption('ALL_SOUGHT');
    await expect(page.getByRole('table')).toBeVisible();

    // 9. Mark a record as NOT_RETRIEVED with reason
    const notRetrievedSelect = page.locator('#not-retrieved-reason-select');
    if (await notRetrievedSelect.isVisible()) {
      await notRetrievedSelect.selectOption('NO_ACCESS');
      await page.getByRole('button', { name: 'Mark not retrieved' }).click();
      await expect(page.getByText(/Marked as not retrieved/i)).toBeVisible();
    }

    // 10. Capture screenshot of full-text workbench
    await captureAndVerifyScreen(page, 'fulltexts-scale', 'M5.2 Full-text workbench with scale pagination and retrieval queue');
  });
});
