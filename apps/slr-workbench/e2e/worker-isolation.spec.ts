import { test, expect } from '@playwright/test';

test.describe.configure({ mode: 'parallel' });

test.describe('Playwright Parallel Worker Isolation', () => {
  test('worker shard A: verifies port and isolated database', async ({ page }, testInfo) => {
    const expectedPort = 3100 + testInfo.parallelIndex * 2;
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentUrl = page.url();
    expect(currentUrl).toContain(`:${expectedPort}`);

    const projectName = `Isolation-Project-A-Worker-${testInfo.parallelIndex}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();

    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();
  });

  test('worker shard B: verifies port and isolated database', async ({ page }, testInfo) => {
    const expectedPort = 3100 + testInfo.parallelIndex * 2;
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentUrl = page.url();
    expect(currentUrl).toContain(`:${expectedPort}`);

    const projectName = `Isolation-Project-B-Worker-${testInfo.parallelIndex}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();

    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();
  });
});
