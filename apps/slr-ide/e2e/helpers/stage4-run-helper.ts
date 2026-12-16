import { expect, type Page } from '@playwright/test';

export interface RunStage4ViaDrawerOptions {
  readonly targetScope?: 'ALL_UNSCREENED' | 'STAGE3_4_PILOT' | 'ALL_CANONICAL';
  readonly protocolId?: string;
  readonly openBatchMonitor?: boolean;
}

/**
 * Clicks "Run Stage 4" on the Coding page, confirms navigation into /?screen=runs&newRunStage=STAGE_4,
 * runs Stage 4 via the New Run drawer with MOCK provider, waits for completion, and returns to Coding.
 */
export async function runStage4ViaRunsDrawer(
  page: Page,
  options: RunStage4ViaDrawerOptions = {}
): Promise<void> {
  const runBtn = page.getByRole('button', { name: /^Run Stage 4$/i });
  await expect(runBtn).toBeEnabled({ timeout: 15000 });
  await runBtn.click();

  await expect(page).toHaveURL(/screen=runs.*newRunStage=STAGE_4/, { timeout: 15000 });
  const dialog = page.getByRole('dialog', { name: 'New Stage 4 Screening Run' });
  await expect(dialog).toBeVisible({ timeout: 15000 });

  await dialog.locator('#run-provider-select').selectOption('MOCK');
  if (options.protocolId) {
    await dialog.locator('#run-protocol-select').selectOption(options.protocolId);
  }
  await dialog.locator('#run-scope-select').selectOption(options.targetScope ?? 'ALL_CANONICAL');

  await dialog.getByRole('button', { name: /Estimate Cost & Preview/i }).click();
  const startBtn = dialog.getByRole('button', { name: /Start Stage 4 Run/i });
  await expect(startBtn).toBeEnabled({ timeout: 15000 });
  await startBtn.click();
  await expect(dialog).toBeHidden({ timeout: 15000 });

  if (options.openBatchMonitor ?? true) {
    const openMonitorBtn = page.getByRole('button', { name: 'Open Batch Monitor' });
    await expect(openMonitorBtn).toBeVisible({ timeout: 15000 });
    await openMonitorBtn.click();
    const strip = page.getByTestId('run-header-strip');
    await expect(strip).toContainText('Stage 4', { timeout: 15000 });
    await expect(strip).toContainText('Completed', { timeout: 60000 });
  } else {
    await expect(page.getByText(/\(Stage 4\)/)).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Completed').first()).toBeVisible({ timeout: 60000 });
  }

  await page
    .getByRole('navigation', { name: 'Primary workbench navigation' })
    .getByRole('link', { name: 'Coding' })
    .click();
  await expect(page.getByRole('heading', { name: /^Coding$/i, level: 1 })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/Total Papers/i)).toBeVisible({ timeout: 15000 });
}
