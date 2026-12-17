import { expect, test, type Page } from '@playwright/test';

async function preloadLocalStorage(page: Page, projectId: string): Promise<void> {
  await page.addInitScript((pid) => {
    window.localStorage.setItem('slr.activeProjectId', pid);
    window.localStorage.setItem('slr.lastFullTextFolderPath', 'pdf_library');
  }, projectId);
}

async function assertNoHydrationErrors(page: Page, url: string, readyText: string | RegExp): Promise<void> {
  const hydrationErrors: string[] = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (/hydration failed|did not match|there was an error while hydrating/i.test(text)) {
      hydrationErrors.push(`[console.${msg.type()}] ${text}`);
    }
  });
  page.on('pageerror', (err) => {
    if (/hydration failed|did not match|there was an error while hydrating/i.test(err.message)) {
      hydrationErrors.push(`[pageerror] ${err.message}`);
    }
  });

  await page.goto(url, { waitUntil: 'networkidle' });
  await expect(page.locator('[data-status-ready="true"]')).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('heading', { name: readyText })).toBeVisible({ timeout: 15000 });

  expect(hydrationErrors).toEqual([]);
}

test.describe('M5.30.5 — SSR/Client hydration parity for URL-driven views', () => {
  test('Full texts progress view loads directly by URL with preloaded localStorage and zero hydration errors', async ({ page }) => {
    await preloadLocalStorage(page, 'preloaded-project-id');
    await assertNoHydrationErrors(page, '/?screen=fulltexts&view=progress', 'Retrieval progress');
  });

  test('Runs detail view loads directly by URL with ?run= and preloaded localStorage and zero hydration errors', async ({ page }) => {
    await preloadLocalStorage(page, 'preloaded-project-id');
    await assertNoHydrationErrors(page, '/?screen=runs&view=detail&run=preloaded-run-id', 'Screening & Extraction Runs');
  });
});
