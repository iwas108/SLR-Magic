import { test, expect } from '@playwright/test';

test.describe('M5.21 — Google Scholar Search Source E2E', () => {
  test('adds Google Scholar search entries (GS1 and GS2) and verifies appearance in search log', async ({
    page,
  }) => {
    test.setTimeout(60000);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.21 Google Scholar Source E2E');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(
      page.getByRole('table').getByText('M5.21 Google Scholar Source E2E')
    ).toBeVisible();

    // 2. Navigate to Searches screen
    await page.getByRole('link', { name: /Searches/ }).click();
    await expect(
      page.getByRole('heading', {
        name: 'Searches & Import',
        level: 1,
      })
    ).toBeVisible();

    // 3. Add Google Scholar GS1 search entry via drawer
    await page.getByRole('button', { name: 'Add search' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();

    await drawer.getByLabel('Source Database').selectOption('Google Scholar');
    await expect(drawer.getByLabel('Platform / Interface')).toHaveValue('Google Scholar');
    await drawer.getByLabel('Search Arm').selectOption('GS1');
    await drawer.getByLabel('Hits Reported').fill('150');
    await drawer
      .getByLabel('Boolean Search String')
      .fill('"digital twin" AND "agriculture"');
    await drawer.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await expect(
      page.getByText('Created search log entry for Google Scholar (GS1).')
    ).toBeVisible();

    // 4. Add Google Scholar GS2 search entry
    await page.getByRole('button', { name: 'Add search' }).click();
    const drawer2 = page.getByRole('dialog');
    await expect(drawer2).toBeVisible();

    await drawer2.getByLabel('Source Database').selectOption('Google Scholar');
    await drawer2.getByLabel('Search Arm').selectOption('GS2');
    await drawer2.getByLabel('Hits Reported').fill('85');
    await drawer2
      .getByLabel('Boolean Search String')
      .fill('"digital twin" AND "precision irrigation"');
    await drawer2.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await expect(
      page.getByText('Created search log entry for Google Scholar (GS2).')
    ).toBeVisible();

    // 5. Verify both entries in the Search Log
    await expect(page.getByText('Search Entries (2)')).toBeVisible();
    await expect(page.getByText('Google Scholar').first()).toBeVisible();
    await expect(page.getByText('GS1', { exact: true })).toBeVisible();
    await expect(page.getByText('GS2', { exact: true })).toBeVisible();
    await expect(page.getByText('Other methods').first()).toBeVisible();
    await expect(page.getByText('150 hits reported (0 imported)')).toBeVisible();
    await expect(page.getByText('85 hits reported (0 imported)')).toBeVisible();

    // 6. Navigate to Records screen and verify Google Scholar option in Database dropdown
    await page.getByRole('link', { name: /Records/ }).click();
    await expect(page.getByRole('heading', { name: 'Records', level: 1 })).toBeVisible();
    const dbFilter = page.getByLabel('Filter by Database');
    await expect(dbFilter).toBeVisible();
    await expect(dbFilter.locator('option', { hasText: 'Google Scholar' })).toBeAttached();
    await expect(dbFilter.locator('option', { hasText: 'Other' })).toBeAttached();
  });
});
