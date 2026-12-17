import Database from 'better-sqlite3';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { attachPageErrorListeners, captureScreenshot } from './helpers/screenshot-helper';

const SPEC_NAME = 'm5-38-batch-mode.spec.ts';

function seedSubmittingBatchRun(dbPath: string, projectName: string): { readonly runId: string } {
  const db = new Database(dbPath);
  try {
    const project = db
      .prepare('SELECT id FROM projects WHERE name = ?')
      .get(projectName) as { id: string } | undefined;
    if (!project) throw new Error(`Project ${projectName} not found`);

    const protocol = db
      .prepare('SELECT id FROM protocol_versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1')
      .get(project.id) as { id: string } | undefined;
    if (!protocol) throw new Error(`Protocol not found for project ${project.id}`);

    const runId = `run-m538-prog-${Date.now()}`;
    const batchId = `batch-m538-prog-${Date.now()}`;
    const startedAt = new Date(Date.now() - 5 * 60_000).toISOString();
    const nowIso = new Date().toISOString();
    const progress = {
      phase: 'UPLOADING_PDFS',
      totalRecords: 539,
      processedRecords: 142,
      uploadedPdfCount: 140,
      reusedPdfCount: 2,
      skippedCount: 0,
      uploadedBytes: 193_147_699,
      totalBytes: 726_138_880,
      concurrency: 4,
      startedAt,
      updatedAt: nowIso,
    };

    db.transaction(() => {
      db.prepare(`
        INSERT INTO runs (
          id, project_id, protocol_version_id, stage, run_kind, status, provider,
          model_id, thinking_level, service_tier, temperature, max_output_tokens, stream,
          concurrency, min_delay_ms, budget_cap_usd, spent_usd,
          total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256,
          started_at, created_at
        ) VALUES (
          ?, ?, ?, 'STAGE_2', 'PRODUCTION', 'PAUSED', 'GEMINI',
          'gemini-4-argon', 'HIGH', 'batch', 0, 32768, 0,
          1, 0, 50.0, 0,
          539, 0, 0, 'prompt_sha256_m538', 'schema_sha256_m538',
          ?, ?
        )
      `).run(runId, project.id, protocol.id, startedAt, startedAt);

      db.prepare(`
        INSERT INTO batch_jobs (
          id, project_id, run_id, batch_name, stage, state,
          uploaded_pdf_files_json, request_count, succeeded_count, failed_count,
          submission_progress_json, created_at, updated_at
        ) VALUES (
          ?, ?, ?, NULL, 'STAGE_2', 'SUBMITTING',
          '[]', 539, 0, 0,
          ?, ?, ?
        )
      `).run(batchId, project.id, runId, JSON.stringify(progress), startedAt, nowIso);
    })();

    return { runId };
  } finally {
    db.close();
  }
}

test.describe('M5.38 — Gemini Batch Mode Run Form & Fallback Tier UI', () => {
  test('shows Batch service tier, Stage 4 fallback tier selector, departure reason, and captures screenshots', async ({
    page,
  }) => {
    test.setTimeout(120000);
    attachPageErrorListeners(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create project
    const projectName = `M5.38 Batch UI ${Date.now()}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();

    // 2. Load & freeze protocol
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Open Runs -> New Run Drawer
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: /New Run/i }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();

    // Switch to Stage 4, select Gemini + Batch -> fallback tier selector & departure reason appear
    await drawer.locator('#run-stage-select').selectOption('STAGE_4');
    await drawer.locator('#run-provider-select').selectOption('GEMINI');
    await drawer.locator('#run-tier-select').selectOption('batch');

    await expect(drawer.getByLabel(/Departure reason/i)).toBeVisible();

    const fallbackSelect = drawer.locator('#run-batch-fallback-tier');
    await expect(fallbackSelect).toBeVisible();
    await expect(fallbackSelect).toHaveValue('flex');
    await fallbackSelect.selectOption('standard');
    await expect(fallbackSelect).toHaveValue('standard');

    await captureScreenshot(page, 'm5-38-batch-run-drawer-stage4.png', SPEC_NAME);
  });

  test('renders batch submission progress bar in split-pane RunDetailPane and full-page RunBatchMonitorView in light & dark themes', async ({
    page,
  }) => {
    test.setTimeout(120000);
    attachPageErrorListeners(page);
    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-test.db';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const projectName = `M5.38 Batch Progress ${Date.now()}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();

    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    const { runId } = seedSubmittingBatchRun(dbPath, projectName);

    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    const runBtn = page.getByRole('button', { name: runId.slice(-8) });
    await expect(runBtn).toBeVisible();

    // 1. Verify submission progress bar in split-pane RunDetailPane
    const panel = page.getByTestId('batch-job-status-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByText('Uploading PDFs to Gemini Files API…')).toBeVisible();
    await expect(panel.getByText('142 / 539 records (26.3%)')).toBeVisible();
    await expect(panel.getByTestId('batch-submission-progress-bar')).toHaveAttribute('aria-valuenow', '26');
    await expect(panel.getByText(/4 parallel/)).toBeVisible();

    // 2. Open full-page RunBatchMonitorView and verify progress bar + screenshots + axe-core
    await runBtn.click();
    const monitorPanel = page.getByTestId('batch-job-status-panel');
    await expect(monitorPanel).toBeVisible();
    await expect(monitorPanel.getByText('Uploading PDFs to Gemini Files API…')).toBeVisible();
    await expect(monitorPanel.getByText('142 / 539 records (26.3%)')).toBeVisible();
    await expect(monitorPanel.getByTestId('batch-submission-progress-bar')).toHaveAttribute('aria-valuenow', '26');
    await expect(monitorPanel.getByText(/184\.2 MB \/ 692\.5 MB/)).toBeVisible();

    const nestedScrollCount = await page.evaluate(() => {
      const container = document.querySelector('[data-testid="run-batch-monitor-scroll-container"]');
      if (!container) return -1;
      return Array.from(container.querySelectorAll('*')).filter((el) => {
        if (el.closest('[data-testid="run-call-detail-drawer"]')) return false;
        const style = window.getComputedStyle(el);
        return style.overflowY === 'auto' || style.overflowY === 'scroll';
      }).length;
    });
    expect(nestedScrollCount).toBe(0);

    await captureScreenshot(page, 'm5-38-batch-submission-progress-1440x900-light.png', SPEC_NAME);
    const axeLight = await new AxeBuilder({ page }).include('[data-testid="batch-job-status-panel"]').analyze();
    expect(axeLight.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await captureScreenshot(page, 'm5-38-batch-submission-progress-1440x900-dark.png', SPEC_NAME);
    const axeDark = await new AxeBuilder({ page }).include('[data-testid="batch-job-status-panel"]').analyze();
    expect(axeDark.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });
});
