import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { captureScreenshot } from './helpers/screenshot-helper';

test.describe('Milestone M1 E2E Smoke & Protocol UI Acceptance', () => {
  test('seed protocol from docs/ -> inspect criteria, prompts & codebook -> freeze -> see SHA-256 -> amend & diff -> export, plus axe & screenshots', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // Ensure light theme at start of test
    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // Create a fresh project for M1
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M1 Protocol Verification Study');
    await page
      .getByLabel('Description (optional)')
      .fill('Seeded from specification documents');
    await page.getByRole('button', { name: 'Create project' }).click();

    await expect(
      page.getByRole('table').getByText('M1 Protocol Verification Study')
    ).toBeVisible();

    // Navigate to Protocol screen via left navigation
    await page.getByRole('link', { name: /Protocol/ }).click();
    await expect(
      page.getByRole('heading', {
        name: 'Protocol Version & Codebook',
        level: 1,
      })
    ).toBeVisible();

    // Load prompts + codebook from docs/
    await page
      .getByRole('button', { name: 'Load prompts & codebook from docs/' })
      .click();

    await expect(
      page.getByText(/Loaded initial protocol v1\.0\.0/)
    ).toBeVisible();

    const sha256El = page.getByTestId('protocol-content-sha256');
    await expect(sha256El).toBeVisible();
    const draftHash = (await sha256El.textContent())?.trim() ?? '';
    expect(draftHash).toMatch(/^[0-9a-f]{64}$/);

    // Check no horizontal scrolling at 1440x900
    const overflow1440 = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth
    );
    expect(overflow1440).toBe(false);

    // Inspect Prompts & Schemas tab
    await page.getByRole('tab', { name: 'Prompts & Schemas' }).click();
    await expect(page.getByLabel('Pipeline stage')).toBeVisible();
    await page.getByLabel('Pipeline stage').selectOption('stage4');
    await expect(
      page.getByText('Assembled Stage 4 System Prompt (with rendered codebook)')
    ).toBeVisible();

    // Inspect Codebook tab
    await page.getByRole('tab', { name: 'Codebook (18 fields)' }).click();
    await expect(
      page.getByRole('heading', { name: 'Stage 4 Codebook (edge-dt-slr)' })
    ).toBeVisible();

    // Return to Criteria & Hashes tab and Freeze protocol
    await page.getByRole('tab', { name: 'Criteria & Hashes' }).click();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();

    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();

    await expect(
      page.getByText(/Protocol v1\.0\.0 is now Frozen/i)
    ).toBeVisible();
    const frozenHash = (await sha256El.textContent())?.trim() ?? '';
    expect(frozenHash).toMatch(/^[0-9a-f]{64}$/);

    // Capture Protocol screenshots at 1440x900 and 1920x1080 (light & dark) and run Axe
    await captureScreenshot(page, 'protocol-1440x900-light.png', 'm1.spec.ts');

    // Capture Protocol version list with frozen version
    await page.getByRole('tab', { name: /Versions/i }).click();
    await expect(page.locator('[data-testid="protocol-versions-table"]')).toBeVisible();
    await expect(page.locator('[data-testid="protocol-version-row-1.0.0"]')).toContainText('Frozen');
    await captureScreenshot(page, 'protocol-version-list-1440x900-light.png', 'm1.spec.ts');
    await page.getByRole('tab', { name: 'Criteria & Hashes' }).click();

    const axeLight = await new AxeBuilder({ page }).analyze();
    const seriousLight = axeLight.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical'
    );
    expect(seriousLight).toEqual([]);

    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await captureScreenshot(page, 'protocol-1440x900-dark.png', 'm1.spec.ts');

    const axeDark = await new AxeBuilder({ page }).analyze();
    const seriousDark = axeDark.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical'
    );
    expect(seriousDark).toEqual([]);

    await page.setViewportSize({ width: 1920, height: 1080 });
    await captureScreenshot(page, 'protocol-1920x1080-dark.png', 'm1.spec.ts');

    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await captureScreenshot(page, 'protocol-1920x1080-light.png', 'm1.spec.ts');

    // Create amended draft v1.1.0, add a code, save draft, diff, and export
    await page.getByRole('button', { name: 'New draft from this version' }).click();
    const amendDrawer = page.getByRole('dialog', {
      name: 'New draft from this version',
    });
    await expect(amendDrawer).toBeVisible();
    await amendDrawer
      .getByLabel('Change note (required)')
      .fill('Add AQUACULTURE code to domain field after pilot');
    await amendDrawer.getByRole('button', { name: 'Create draft' }).click();

    await expect(
      page.getByText('Created amended draft v1.1.0.')
    ).toBeVisible();

    // Add code on Codebook tab and save draft
    await page.getByRole('tab', { name: 'Codebook (18 fields)' }).click();
    await page.getByLabel('Inspect field').selectOption('domain');
    await page.getByLabel('New code ID').fill('AQUACULTURE');
    await page.getByLabel('Code label').fill('Aquaculture');
    await page
      .getByLabel('Definition')
      .fill('Recirculating aquaculture and fish farming.');
    await page.getByRole('button', { name: 'Add code to domain' }).click();
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(
      page.getByText('Saved draft changes for protocol v1.1.0.')
    ).toBeVisible();

    // Compare versions and export on Diff & Export tab
    await page.getByRole('tab', { name: 'Diff & Export' }).click();
    await page.getByRole('button', { name: 'Compare versions' }).click();
    await expect(page.getByText(/AQUACULTURE/)).toBeVisible();

    await page
      .getByRole('button', { name: 'Export Protocol Markdown' })
      .click();
    await expect(
      page.getByLabel('Export output preview')
    ).toContainText('# Protocol Package — v1.1.0 (DRAFT)');
  });
});
