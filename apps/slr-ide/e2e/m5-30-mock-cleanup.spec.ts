import Database from 'better-sqlite3';
import { test, expect } from '@playwright/test';
import { attachPageErrorListeners, captureScreenshot } from './helpers/screenshot-helper';
import { resolveE2eDbPath } from './helpers/m5-29-seed';

const SPEC_NAME = 'm5-30-mock-cleanup.spec.ts';

test.describe('M5.30 — Mock & Demo Cleanup', () => {
  test('returns 404 for /dev/ui, renders historical MOCK runs as Mock (test), and captures New Run drawer + Coding screenshots', async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(120000);
    attachPageErrorListeners(page);
    const dbPath = resolveE2eDbPath(testInfo.project.use.baseURL);

    // 1. /dev/ui is deleted and returns 404
    const devUiRes = await request.get('/dev/ui');
    expect(devUiRes.status()).toBe(404);

    // 2. Legacy inline coding run action is removed
    const legacyCodingRes = await request.post('/api/projects/proj-nonexistent/coding', {
      data: {
        action: 'run',
        protocolVersionId: 'proto-1',
        modelId: 'mock-stage4-v2',
        thinkingLevel: 'HIGH',
        provider: 'MOCK',
      },
    });
    expect(legacyCodingRes.status()).toBe(400);

    // 3. Create project + freeze protocol v1.0.0
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const projectName = `M5.30 Mock Cleanup ${Date.now()}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();

    const projectId = await page.evaluate(() => localStorage.getItem('slr.activeProjectId'));
    if (!projectId) throw new Error('Missing activeProjectId');

    const seedRes = await request.post(`/api/projects/${projectId}/protocols`, {
      data: { action: 'seed_from_docs' },
    });
    expect(seedRes.ok()).toBe(true);
    const seedJson = (await seedRes.json()) as { version: { id: string } };
    const freezeRes = await request.patch(`/api/projects/${projectId}/protocols/${seedJson.version.id}`, {
      data: { action: 'freeze' },
    });
    expect(freezeRes.ok()).toBe(true);

    // 4. Insert a historical MOCK run into the E2E DB and verify it renders as "Mock (test)"
    const sqlite = new Database(dbPath);
    sqlite
      .prepare(
        `INSERT INTO runs (
          id, project_id, protocol_version_id, stage, run_kind, provider, model_id,
          thinking_level, temperature, service_tier, max_output_tokens, stream,
          concurrency, min_delay_ms, budget_cap_usd, spent_usd, status,
          total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256,
          model_data_sha256, created_at, started_at, finished_at
        ) VALUES (?, ?, ?, 'STAGE_1', 'PILOT', 'MOCK', 'mock-stage1', 'LOW', NULL, 'standard', 4096, 0,
                  1, 0, 0, 0, 'COMPLETED', 1, 1, 0, 'psha', 'ssha', 'mock', ?, ?, ?)`
      )
      .run(
        `run-hist-${Date.now()}`,
        projectId,
        seedJson.version.id,
        '2026-11-01T00:00:00.000Z',
        '2026-11-01T00:00:01.000Z',
        '2026-11-01T00:00:02.000Z'
      );
    sqlite.close();

    // 5. Visit /?screen=runs and verify historical run label + New Run drawer (light & dark)
    await page.goto('/?screen=runs');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();
    await expect(page.getByText('Mock (test)').first()).toBeVisible();

    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('#run-provider-select option[value="GEMINI"]')).toHaveCount(1);
    await expect(drawer.locator('#run-provider-select option[value="MOCK"]')).toHaveCount(1);
    await captureScreenshot(page, 'm5-30-new-run-drawer-1440x900-light.png', SPEC_NAME);

    await drawer.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'New Run' }).click();
    await expect(drawer).toBeVisible();
    await captureScreenshot(page, 'm5-30-new-run-drawer-1440x900-dark.png', SPEC_NAME);
    await drawer.getByRole('button', { name: 'Close' }).click();

    // 6. Visit /?screen=coding (dark then light) and capture screenshots
    await page.goto('/?screen=coding');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();
    await captureScreenshot(page, 'm5-30-coding-1440x900-dark.png', SPEC_NAME);

    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await captureScreenshot(page, 'm5-30-coding-1440x900-light.png', SPEC_NAME);
  });
});
