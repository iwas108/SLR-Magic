import { test, expect } from '@playwright/test';
import { captureScreenshot } from './helpers/screenshot-helper';
import {
  parseExportCsv,
  seedE2eScale7600Stage1,
} from './helpers/seed-7600-stage1';

test.describe('Milestone M4.6 / M4.6.1 E2E — Stage 1 Scale (7,600 Records), Keyset Paging, Deep-Link, Export, and Backups', () => {
  test('Stage 1 review at 7,600-record scale: <1s/<300KB Review call, keyset paging, ID suffix search, Page 20 deep-link, Needs Review CSV export, decision retention, backup verification, and reports reconciliation', async ({
    page,
  }) => {
    test.setTimeout(180000);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // Ensure light theme
    const theme = await page.locator('html').getAttribute('data-theme');
    if (theme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create fresh project
    const projectName = 'M4.6 Scale Verification Project';
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page
      .getByLabel('Description (optional)')
      .fill('E2E 7,600-record scale and review queue verification');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();

    // 2. Protocol setup & freeze
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Seed 7,600 canonical records and 7,600 Mock Stage 1 results directly into the e2e database
    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-test.db';
    const seeded = await seedE2eScale7600Stage1({ dbPath, projectName });
    expect(seeded.totalRecords).toBe(7600);

    // Warm up Next.js dev route compilation so first-load measurement measures server execution, not webpack/turbopack cold compile
    await page.request.get(
      `/api/projects/${seeded.projectId}/review?stage=STAGE_1&filter=ALL_SCREENED&limit=1`
    );

    // 4. Measure first-load time and response size of the Review call on the e2e server (< 1 s and < 300 KB)
    const t0 = performance.now();
    const reviewRes = await page.request.get(
      `/api/projects/${seeded.projectId}/review?stage=STAGE_1&filter=ALL_SCREENED&limit=50`
    );
    const reviewBodyBytes = await reviewRes.body();
    const durationMs = performance.now() - t0;
    const sizeBytes = reviewBodyBytes.byteLength;
    const sizeKb = sizeBytes / 1024;

    console.log(
      `[E2E 7,600-Record Review Call] Duration = ${durationMs.toFixed(1)} ms, Response Size = ${sizeKb.toFixed(1)} KB (${sizeBytes} bytes)`
    );
    expect(reviewRes.ok()).toBe(true);
    expect(durationMs).toBeLessThan(1000);
    expect(sizeBytes).toBeLessThan(300 * 1024);

    // 5. Navigate to Review Screen
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Stage 1 Screening Review Queue', level: 1 })
    ).toBeVisible();

    // Expand review queue if collapsed
    const expandBtn = page.getByRole('button', { name: 'Expand review queue' });
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
    }

    // Verify Page 1 position text: "Record 1 of 7,600"
    await expect(page.getByText(/Record 1 of 7,600/i)).toBeVisible();

    // Test Keyset Pagination: Next 50 button -> Page 2 ("Record 51 of 7,600")
    const nextBtn = page.getByRole('button', { name: 'Next 50' });
    await expect(nextBtn).toBeVisible();
    await nextBtn.click();
    await expect(page.getByText(/Record 51 of 7,600/i)).toBeVisible();

    const prevBtn = page.getByRole('button', { name: 'Prev 50' });
    await expect(prevBtn).toBeVisible();
    await prevBtn.click();
    await expect(page.getByText(/Record 1 of 7,600/i)).toBeVisible();

    // 6. Search by the last 8 characters of a record ID finds that record
    const searchInput = page.getByRole('searchbox', { name: 'Search review queue' });
    await searchInput.fill(seeded.searchLast8);
    await searchInput.press('Enter');
    await expect(page.getByText(/Record 1 of 1/i)).toBeVisible();
    await expect(page.getByText(`ID: ${seeded.searchLast8}`)).toBeVisible();
    await expect(
      page.getByRole('heading', {
        name: /Edge Digital Twin Observer Study 4321 on Microcontroller Drive Telemetry/i,
      })
    ).toBeVisible();

    // Clear search
    await searchInput.fill('');
    await searchInput.press('Enter');
    await expect(page.getByText(/Record 1 of 7,600/i)).toBeVisible();

    // 7. Deep-link ?record=<id> to a record on Page 20 of 7,600 (1-based position 1000)
    await page.goto(`/?screen=review&record=${seeded.targetPage20RecordId}`);
    await expect(
      page.getByRole('heading', { name: 'Stage 1 Screening Review Queue', level: 1 })
    ).toBeVisible();
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
    }
    await expect(page.getByText(/Record 1,000 of 7,600/i)).toBeVisible();
    await expect(
      page.getByText(`ID: ${seeded.targetPage20RecordId.slice(-8)}`)
    ).toBeVisible();
    await expect(
      page.getByRole('heading', {
        name: /Edge Digital Twin Observer Study 999 on Microcontroller Drive Telemetry/i,
      })
    ).toBeVisible();

    // 8. Test Subfilters & Needs Review queue
    await page.getByLabel('Queue Filter').selectOption('NEEDS_HUMAN');
    await expect(page.getByText(/Record 1 of 10/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /All/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Unverified quote/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Low confidence exclude/i })).toBeVisible();
    await expect(page.locator('#abstract-reading-body')).toContainText('Background:');

    // Capture Review light screenshot with subfilters
    await captureScreenshot(page, 'review-1440x900-light.png', 'm4-6-stage1-scale.spec.ts');

    // Capture dark screenshot
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await captureScreenshot(page, 'review-1440x900-dark.png', 'm4-6-stage1-scale.spec.ts');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // 9. Test In-Place Decision Retention:
    // Decide 3 records in a row in the Needs Review queue with J, verify they stay in-place with Decided badge, and count drops by 3
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: /Include \(I\)/i }).click();
      await page.getByRole('button', { name: /Save Human Decision/i }).click();
      await expect(page.getByText(/Saved human decision/i).first()).toBeVisible();
      await page.keyboard.press('j');
      await expect(page.getByText(new RegExp(`Record ${i + 2} of 10`, 'i'))).toBeVisible();
    }

    // Verify Needs Review count dropped by 3 (from 10 to 7)
    await expect(page.getByLabel('Queue Filter')).toContainText('Needs Review · 7');

    // Verify all 3 decided items remain in the list marked with "Decided" badge
    const decidedBadges = page
      .locator('aside[aria-label="Review Queue"]')
      .getByText('Decided', { exact: true });
    await expect(decidedBadges).toHaveCount(3);

    // 10. Test "Export view" for the Needs Review filter:
    // Verify it downloads a CSV with UTF-8 BOM, 50 header columns, and exact row count matching the filter total (7)
    const exportLink = page.getByRole('link', { name: 'Export view' });
    await expect(exportLink).toBeVisible();
    const exportHref = await exportLink.getAttribute('href');
    expect(exportHref).toBeTruthy();

    const csvRes = await page.request.get(exportHref!);
    expect(csvRes.ok()).toBe(true);
    const csvBuffer = await csvRes.body();
    expect(csvBuffer[0]).toBe(0xef);
    expect(csvBuffer[1]).toBe(0xbb);
    expect(csvBuffer[2]).toBe(0xbf);

    const csvText = Buffer.from(csvBuffer).toString('utf8');
    expect(csvText.startsWith('\uFEFF')).toBe(true);
    const parsedCsv = parseExportCsv(csvText);
    expect(parsedCsv.headers.length).toBe(51);
    expect(parsedCsv.rows.length).toBe(7);

    // Select first item before opening Settings drawer so background pane has clean text
    await page.locator('aside[aria-label="Review Queue"] button[type="button"]').first().click();

    // 11. Test Settings > Backups: Verify Latest Backup
    await page.getByRole('button', { name: 'Settings & Vault' }).click();
    await page.getByRole('tab', { name: 'Backups' }).click();

    await page.getByRole('button', { name: 'Backup now' }).click();
    await expect(page.getByText(/Database backup created/i)).toBeVisible({ timeout: 25000 });

    const verifyBtn = page.getByRole('button', { name: 'Verify latest backup' });
    await expect(verifyBtn).toBeEnabled();
    await verifyBtn.click();

    const verifyReport = page.getByRole('region', { name: 'Backup verification report' });
    await expect(verifyReport).toBeVisible({ timeout: 25000 });
    await expect(verifyReport.getByText(/Integrity check: OK/i)).toBeVisible();
    await expect(verifyReport.getByText(/Applied migrations:/i)).toBeVisible();

    await captureScreenshot(
      page,
      'backup-verification-1440x900-light.png',
      'm4-6-stage1-scale.spec.ts'
    );

    await page
      .getByRole('dialog', { name: /Settings, Vault & Backups/i })
      .getByRole('button', { name: 'Close' })
      .click();

    // 12. Test Reports Screen: Stage 1 Breakdown on 7,600 records
    await page.getByRole('link', { name: /Reports/i }).click();
    const breakdownHeading = page.getByRole('heading', {
      name: 'Stage Counts & Exclusion Reasons Breakdown',
      level: 2,
    });
    await expect(breakdownHeading).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Discrepancy detected/i)).not.toBeVisible();
    await expect(
      page.getByRole('heading', { name: '2. Title & Abstract Screening', level: 3 })
    ).toBeVisible();

    const dbArm = page.getByTestId('stage1-arm-databases');
    await expect(dbArm.getByText('Total screened:')).toBeVisible();
    await expect(dbArm.getByText('Included (final):')).toBeVisible();
    await expect(dbArm.getByText('Excluded (final):')).toBeVisible();
    await expect(dbArm.getByText('Awaiting human:')).toBeVisible();
    await expect(dbArm.getByText('Model only:')).toBeVisible();
    await expect(dbArm.getByText('Human reviewed:')).toBeVisible();

    await breakdownHeading.scrollIntoViewIfNeeded();
    await captureScreenshot(
      page,
      'reports-exclusion-breakdown-1440x900-light.png',
      'm4-6-stage1-scale.spec.ts'
    );
  });
});
