import { expect, test } from '@playwright/test';
import { attachPageErrorListeners, captureScreenshot } from './helpers/screenshot-helper';

const SPEC_NAME = 'm5-28-discard-draft.spec.ts';

test('M5.28: protocol draft shows Stage 4 settings, Discard draft button, typed confirmation, and selects latest frozen version after discard', async ({ page }) => {
  attachPageErrorListeners(page);
  const projRes = await page.request.post('/api/projects', {
    data: { name: 'M5.28 Discard Draft E2E', description: 'E2E discard draft flow' },
  });
  expect(projRes.ok()).toBeTruthy();
  const projJson = (await projRes.json()) as { project: { id: string } };
  const projectId = projJson.project.id;

  const seedRes = await page.request.post(`/api/projects/${projectId}/protocols`, {
    data: { action: 'seed_from_docs' },
  });
  expect(seedRes.ok()).toBeTruthy();
  const seedJson = (await seedRes.json()) as { version: { id: string } };

  const freezeRes = await page.request.patch(
    `/api/projects/${projectId}/protocols/${seedJson.version.id}`,
    { data: { action: 'freeze' } }
  );
  expect(freezeRes.ok()).toBeTruthy();

  const amendRes = await page.request.post(`/api/projects/${projectId}/protocols`, {
    data: {
      action: 'amend_draft',
      parentVersionId: seedJson.version.id,
      bumpKind: 'minor',
      changeNote: 'Draft v1.1.0 to test discard',
      source: 'parent',
    },
  });
  expect(amendRes.ok()).toBeTruthy();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((id: string) => {
    window.localStorage.setItem('slr.activeProjectId', id);
  }, projectId);

  await page.goto(`/?screen=protocol`);
  await expect(page.getByTestId('discard-draft-button')).toBeVisible();
  await expect(page.getByTestId('protocol-stage4-settings')).toBeVisible();
  await expect(page.getByTestId('protocol-stage4-settings')).toContainText('65,536');
  await expect(page.getByTestId('protocol-stage4-settings')).toContainText('Streaming');

  // Capture protocol page with Discard draft button (light and dark)
  await captureScreenshot(page, 'm5-28-protocol-discard-button-1440x900-light.png', SPEC_NAME);

  const themeBtn = page.getByRole('button', { name: /Theme:/i });
  await themeBtn.click();
  await captureScreenshot(page, 'm5-28-protocol-discard-button-1440x900-dark.png', SPEC_NAME);
  await themeBtn.click();

  // Open Discard draft confirmation dialog
  await page.getByTestId('discard-draft-button').click();
  await expect(page.getByTestId('discard-draft-dialog')).toBeVisible();
  await expect(page.getByTestId('discard-draft-confirm-button')).toBeDisabled();

  // Wrong typed version number keeps confirm disabled
  await page.getByTestId('discard-draft-confirm-input').fill('1.0.0');
  await expect(page.getByTestId('discard-draft-confirm-button')).toBeDisabled();

  // Capture confirmation dialog (light and dark)
  await captureScreenshot(page, 'm5-28-discard-dialog-1440x900-light.png', SPEC_NAME);

  await themeBtn.evaluate((el: HTMLElement) => el.click());
  await captureScreenshot(page, 'm5-28-discard-dialog-1440x900-dark.png', SPEC_NAME);
  await themeBtn.evaluate((el: HTMLElement) => el.click());

  // Type exact version number 1.1.0 and confirm discard
  await page.getByTestId('discard-draft-confirm-input').fill('1.1.0');
  await expect(page.getByTestId('discard-draft-confirm-button')).toBeEnabled();
  await page.getByTestId('discard-draft-confirm-button').click();

  await expect(page.getByTestId('discard-draft-dialog')).toBeHidden();
  // Page selects latest frozen version v1.0.0 and Discard draft button is gone
  await expect(page.locator('#protocol-version-select')).toHaveValue(seedJson.version.id);
  await expect(page.getByTestId('discard-draft-button')).toBeHidden();
});
