import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { captureScreenshot } from './helpers/screenshot-helper';

test.describe('Milestone M0 E2E Smoke & UI Acceptance', () => {
  test('create project -> set vault password -> backup -> delete -> restore, plus keyboard & axe checks', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    await expect(
      page.getByRole('heading', { name: 'Projects', level: 1 })
    ).toBeVisible();

    // Check no horizontal scrolling at 1440px
    const overflow1440 = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth
    );
    expect(overflow1440).toBe(false);

    // 1. Create a project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page
      .getByLabel('Project name')
      .fill('Edge Digital Twins Systematic Review');
    await page
      .getByLabel('Description (optional)')
      .fill('Protocol v2 evaluation');
    await page.getByRole('button', { name: 'Create project' }).click();

    await expect(
      page
        .getByRole('table')
        .getByText('Edge Digital Twins Systematic Review')
    ).toBeVisible();

    // 2. Open Settings & Vault drawer and set vault password
    await page.getByRole('button', { name: 'Settings & Vault' }).click();
    const drawer = page.getByRole('dialog', {
      name: 'Settings, Vault & Backups',
    });
    await expect(drawer).toBeVisible();

    await drawer
      .getByLabel('Vault password (min 8 chars)')
      .fill('correct-horse-battery-staple');
    await drawer.getByRole('button', { name: 'Set vault password' }).click();

    await expect(drawer.getByText('Unlocked', { exact: true })).toBeVisible();

    // Save a dummy Gemini API key in the encrypted vault and verify masking
    await drawer
      .getByLabel(/Gemini API key/)
      .fill('AIzaSyDummyKeyForLocalTest9876');
    await drawer.getByRole('button', { name: 'Save Gemini API key' }).click();
    await expect(drawer.getByText('(••••••••9876)')).toBeVisible();

    // Capture Settings Vault tab at 1440x900 (light)
    await captureScreenshot(page, 'settings-1440x900-light.png', 'm0.spec.ts');

    // 3. Switch to Backups tab and capture
    await drawer.getByRole('tab', { name: 'Backups' }).click();
    await captureScreenshot(page, 'settings-backups-1440x900-light.png', 'm0.spec.ts');
    await drawer
      .getByLabel('Backup note (optional)')
      .fill('Initial M0 snapshot');
    await drawer.getByRole('button', { name: 'Backup now' }).click();
    await expect(
      drawer.getByText('Database backup created and verified.')
    ).toBeVisible();

    // 4. Switch to Open-Access Lookup tab and capture
    await drawer.getByRole('tab', { name: 'Open-Access Lookup' }).click();
    await captureScreenshot(page, 'settings-open-access-1440x900-light.png', 'm0.spec.ts');

    // Close drawer with Escape key (keyboard path check)
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();

    // Capture Projects screenshots at 1440x900 and 1920x1080 (light & dark)
    await captureScreenshot(page, 'projects-1440x900-light.png', 'm0.spec.ts');

    // Axe accessibility check on Projects (light)
    const axeLight = await new AxeBuilder({ page }).analyze();
    const seriousLight = axeLight.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical'
    );
    expect(seriousLight).toEqual([]);

    // Toggle dark theme
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await captureScreenshot(page, 'projects-1440x900-dark.png', 'm0.spec.ts');

    // Axe accessibility check on Projects (dark)
    const axeDark = await new AxeBuilder({ page }).analyze();
    const seriousDark = axeDark.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical'
    );
    expect(seriousDark).toEqual([]);

    await page.setViewportSize({ width: 1920, height: 1080 });
    await captureScreenshot(page, 'projects-1920x1080-dark.png', 'm0.spec.ts');

    // Toggle back to light theme for 1920x1080 screenshot
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await captureScreenshot(page, 'projects-1920x1080-light.png', 'm0.spec.ts');

    // Open Settings & Vault drawer and capture at 1920x1080 (light)
    await page.getByRole('button', { name: 'Settings & Vault' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings, Vault & Backups' })).toBeVisible();
    await captureScreenshot(page, 'settings-1920x1080-light.png', 'm0.spec.ts');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Settings, Vault & Backups' })).toBeHidden();

    // 4. Delete the project with confirmation dialog, then restore from backup
    await page
      .getByRole('table')
      .getByRole('button', { name: /More actions for project/ })
      .first()
      .click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const confirmDialog = page.getByRole('dialog');
    await expect(confirmDialog).toBeVisible();
    await page
      .getByLabel(/To confirm deletion, type the project name/)
      .fill('Edge Digital Twins Systematic Review');
    await confirmDialog.getByRole('button', { name: 'Delete project' }).click();

    await expect(
      page.getByText(
        'No projects exist yet. Create a project above to begin a systematic review.'
      )
    ).toBeVisible();

    // Restore from backup via Settings & Vault -> Backups
    await page.getByRole('button', { name: 'Settings & Vault' }).click();
    await page.getByRole('tab', { name: 'Backups' }).click();
    await page.getByRole('button', { name: 'Restore' }).first().click();

    const restoreConfirm = page.getByRole('alertdialog');
    await expect(restoreConfirm).toBeVisible();
    await restoreConfirm
      .getByRole('button', { name: 'Restore backup' })
      .click();

    await page.keyboard.press('Escape');
    await expect(
      page
        .getByRole('table')
        .getByText('Edge Digital Twins Systematic Review')
    ).toBeVisible();
  });
});
