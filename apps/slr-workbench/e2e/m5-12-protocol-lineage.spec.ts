import { test, expect } from '@playwright/test';

test.describe('M5.12 Protocol Lineage & Stage Inheritance E2E', () => {
  test('creates v1.2.0 from v1.1.0, checks inheritance, pre-freeze dialog, drawer block, and model-vs-human panel', async ({
    page,
  }) => {
    test.setTimeout(120000);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create a project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.12 Lineage E2E Test');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.12 Lineage E2E Test')).toBeVisible();

    // 2. Go to Protocol tab and seed v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();

    // Freeze v1.0.0
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog100 = page.getByRole('alertdialog');
    await expect(freezeDialog100).toBeVisible();
    await freezeDialog100.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Create v1.1.0 from v1.0.0
    await page.getByRole('button', { name: 'New draft from this version' }).click();
    const amendDrawer = page.getByRole('dialog');
    await expect(amendDrawer).toBeVisible();
    await amendDrawer.getByLabel('Semver increment').selectOption('minor');
    await amendDrawer.getByLabel(/Change note/i).fill('Preparing v1.1.0 release');
    await amendDrawer.getByRole('button', { name: 'Create draft from this version' }).click();
    await expect(amendDrawer).not.toBeVisible();
    await expect(page.getByText(/v1\.1\.0/).first()).toBeVisible();

    // Freeze v1.1.0
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog110 = page.getByRole('alertdialog');
    await expect(freezeDialog110).toBeVisible();
    await freezeDialog110.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.1\.0 is now Frozen/i)).toBeVisible();

    // 4. Create v1.2.0 from v1.1.0
    await page.getByRole('button', { name: 'New draft from this version' }).click();
    await expect(amendDrawer).toBeVisible();
    await amendDrawer.getByLabel('Semver increment').selectOption('minor');
    await amendDrawer.getByLabel(/Change note/i).fill('Stage 2 prompt revision for full text');
    await amendDrawer.getByRole('button', { name: 'Create draft from this version' }).click();
    await expect(amendDrawer).not.toBeVisible();
    await expect(page.getByText(/v1\.2\.0/).first()).toBeVisible();

    // Edit Stage 2 prompt in Prompts tab
    await page.getByRole('tab', { name: 'Prompts & Schemas' }).click();
    await page.getByLabel('Pipeline stage').selectOption('stage2');
    const s2System = page.locator('#stage-system-prompt');
    await expect(s2System).toBeVisible();
    const currentPrompt = await s2System.inputValue();
    await s2System.fill(currentPrompt + '\n# Extra fulltext instructions');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText(/Saved draft changes/i)).toBeVisible();

    // Click Freeze protocol and verify Pre-freeze summary in dialog
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog120 = page.getByRole('alertdialog');
    await expect(freezeDialog120).toBeVisible();
    await expect(freezeDialog120.getByText(/Pre-freeze stage inheritance summary/i)).toBeVisible();
    await expect(freezeDialog120.getByText(/Stage 1: inherited/i)).toBeVisible();
    await expect(freezeDialog120.getByText(/Stage 2: own/i)).toBeVisible();
    await expect(freezeDialog120.getByText(/Stage 3: inherited/i)).toBeVisible();
    await expect(freezeDialog120.getByText(/Stage 4: inherited/i)).toBeVisible();
    await freezeDialog120.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.2\.0 is now Frozen/i)).toBeVisible();

    // Verify badges in Versions tab
    await page.getByRole('tab', { name: /Versions/ }).click();
    await expect(page.getByText(/Stage 1: inherited from v1\.1\.0/i)).toBeVisible();
    await expect(page.getByText(/Stage 2: own/i).first()).toBeVisible();

    // 5. Navigate to Runs tab and check inherited run drawer blocking
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const runDrawer = page.getByRole('dialog');
    await expect(runDrawer).toBeVisible();
    await runDrawer.locator('#run-provider-select').selectOption('MOCK');

    // Stage 1 is selected by default; select v1.2.0
    const v120Val = await runDrawer.locator('select#run-protocol-select option:has-text("v1.2.0")').getAttribute('value');
    const v110Val = await runDrawer.locator('select#run-protocol-select option:has-text("v1.1.0")').getAttribute('value');
    await runDrawer.getByLabel('Frozen protocol version').selectOption(v120Val ?? '');
    await expect(
      runDrawer.getByText(/Stage 1 is inherited from v1\.1\.0\. Start Stage 1 runs on v1\.1\.0\./i)
    ).toBeVisible();
    await expect(runDrawer.getByRole('button', { name: 'Estimate Cost & Preview' })).toBeDisabled();
    await expect(runDrawer.getByTestId('preview-inherited-stage-reason')).toContainText(
      'Stage 1 is inherited from v1.1.0'
    );
    const startBtn = runDrawer.getByRole('button', { name: /Start Stage 1 Run/i });
    await expect(startBtn).toBeDisabled();

    // Switch stage to Stage 2 -> warning clears and option is available
    await runDrawer.getByLabel('Screening stage').selectOption('STAGE_2');
    await expect(
      runDrawer.getByText(/Stage 1 is inherited from v1\.1\.0\. Start Stage 1 runs on v1\.1\.0\./i)
    ).not.toBeVisible();
    await expect(runDrawer.getByRole('button', { name: 'Estimate Cost & Preview' })).toBeEnabled();

    // Switch stage to Stage 3 (inherited in v1.2.0 from v1.1.0) -> auto-switches protocol selector to v1.1.0
    await runDrawer.getByLabel('Screening stage').selectOption('STAGE_3');
    await expect(runDrawer.getByLabel('Frozen protocol version')).toHaveValue(v110Val ?? '');
    await expect(runDrawer.getByTestId('protocol-auto-switched-notice')).toContainText(
      'Stage 3 in v1.2.0 is inherited from v1.1.0 — switched protocol selector to v1.1.0.'
    );
    await runDrawer.getByRole('button', { name: 'Cancel' }).click();

    // 6. Navigate to Validation tab and check Model vs Human Decisions panel
    await page.getByRole('link', { name: /Validation/ }).click();
    await page.getByRole('button', { name: 'Model vs Human Decisions' }).click();
    await expect(page.getByLabel('Screening Run:')).toBeVisible();
  });
});
