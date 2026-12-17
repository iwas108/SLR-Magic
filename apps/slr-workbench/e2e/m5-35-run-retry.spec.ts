import path from 'node:path';
import Database from 'better-sqlite3';
import { test, expect } from '@playwright/test';

function seedRetryRun(dbPath: string, projectName: string) {
  const db = new Database(dbPath);
  try {
    const project = db.prepare('SELECT id FROM projects WHERE name = ?').get(projectName) as { id: string } | undefined;
    if (!project) throw new Error(`Project ${projectName} not found`);
    const projectId = project.id;

    const protocol = db.prepare('SELECT id FROM protocol_versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1').get(projectId) as { id: string } | undefined;
    if (!protocol) throw new Error('Protocol not found');

    const records = db.prepare('SELECT id FROM records WHERE project_id = ? ORDER BY id ASC').all(projectId) as Array<{ id: string }>;
    if (records.length < 2) throw new Error('Expected at least 2 records');
    const [rec1Id, rec2Id] = [records[0]!.id, records[1]!.id];

    const now = '2026-11-21T09:00:00.000Z';
    const runId = 'run-m535-retry-e2e';

    db.prepare(
      `INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, status, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, spent_usd, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, stream, service_tier, created_at, started_at, finished_at)
       VALUES (?, ?, ?, 'STAGE_1', 'PRODUCTION', 'FAILED', 'MOCK', 'mock-stage1-v1', 'HIGH', 4, 0, 10.0, 0.02, 2, 1, 1, 'psha256', 'ssha256', 1, 'standard', ?, ?, ?)`
    ).run(runId, projectId, protocol.id, now, now, now);

    // Job 1: Failed with 503 high demand
    db.prepare(
      `INSERT INTO jobs (id, project_id, run_id, record_id, status, attempts, last_error, last_error_code, created_at, updated_at)
       VALUES ('job-m535-fail', ?, ?, ?, 'FAILED', 3, '503 The model is overloaded. High demand.', 'LLM_HTTP_ERROR', ?, ?)`
    ).run(projectId, runId, rec1Id, now, now);

    // Historical failed LLM call for Job 1 (to verify append-only history on retry)
    db.prepare(
      `INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, status, error_code, request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cost_usd, duration_ms, created_at)
       VALUES ('call-m535-fail-old', ?, ?, 'job-m535-fail', ?, 1, 'MOCK', 'mock-stage1-v1', 'HIGH', 'error', '503', 'reqhash1', '', 0, 0, 0, 0, 100, ?)`
    ).run(projectId, runId, rec1Id, now);

    // Job 2: Succeeded
    db.prepare(
      `INSERT INTO jobs (id, project_id, run_id, record_id, status, attempts, last_error, last_error_code, created_at, updated_at)
       VALUES ('job-m535-ok', ?, ?, ?, 'SUCCEEDED', 1, NULL, NULL, ?, ?)`
    ).run(projectId, runId, rec2Id, now, now);

    // Stored completed LLM call and stage result for Job 2
    db.prepare(
      `INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, status, error_code, request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cost_usd, duration_ms, created_at)
       VALUES ('call-m535-ok', ?, ?, 'job-m535-ok', ?, 1, 'MOCK', 'mock-stage1-v1', 'HIGH', 'completed', NULL, 'reqhash2', '{"decision":"INCLUDE"}', 500, 200, 100, 0.01, 150, ?)`
    ).run(projectId, runId, rec2Id, now);

    db.prepare(
      `INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, needs_human, needs_human_reasons_json, quote_checks_json, outcome_status, created_at)
       VALUES ('sr-m535-ok', ?, ?, 'call-m535-ok', ?, 'STAGE_1', '{"decision":"INCLUDE"}', '{"decision":"INCLUDE"}', 'INCLUDE', NULL, '[]', 0, '[]', '[]', 'ASSESSED', ?)`
    ).run(projectId, runId, rec2Id, now);

    return { projectId, runId, rec1Id, rec2Id };
  } finally {
    db.close();
  }
}

test.describe('M5.35 Run Retry Button E2E', () => {
  test('displays retry button for failed run in both side pane and full-page view, opens confirm dialog with frozen settings, allows lowering concurrency, and restarts run', async ({ page }) => {
    test.setTimeout(120000);
    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-test.db';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.35 Run Retry E2E');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.35 Run Retry E2E')).toBeVisible();

    // 2. Protocol setup & freeze
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Search & Import records
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const addDrawer = page.getByRole('dialog');
    await addDrawer.getByLabel('Source Database').selectOption('Scopus');
    await addDrawer.getByLabel('Search Arm').selectOption('S1');
    await addDrawer.getByLabel('Hits Reported').fill('2');
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("m535-retry")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Author 1","Study 1 Overload",2025,"J","10.1/s1","Abstract 1","k","k","Article","1","0"',
      '"Author 2","Study 2 Success",2025,"J","10.1/s2","Abstract 2","k","k","Article","2","0"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('m535.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 2 row\(s\)/i)).toBeVisible({ timeout: 15000 });

    // 4. Seed the failed run in DB
    const { runId } = seedRetryRun(dbPath, 'M5.35 Run Retry E2E');

    // 5. Navigate to Runs screen
    await page.getByRole('link', { name: /Runs/ }).click();

    // Select the failed run row in side pane
    await page.locator('tr').filter({ hasText: 'etry-e2e' }).click();

    // Verify "Retry failed / not-assessed jobs" button appears in side pane
    await expect(page.locator('#btn-retry-failed-jobs')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#btn-retry-failed-jobs')).toBeEnabled();

    // Open full-page run view (?view=detail -> RunBatchMonitorView)
    await page.getByRole('button', { name: 'Open Batch Monitor' }).click();
    const headerStrip = page.getByTestId('run-header-strip');
    await expect(headerStrip).toBeVisible({ timeout: 10000 });
    await expect(page).toHaveURL(/view=detail/);

    // Verify "Retry failed / not-assessed jobs" button appears in full-page RunBatchMonitorView (not the old button)
    const retryBtn = headerStrip.locator('#btn-retry-failed-jobs');
    await expect(retryBtn).toBeVisible({ timeout: 10000 });
    await expect(retryBtn).toBeEnabled();
    await expect(headerStrip.getByRole('button', { name: /Retry failed jobs \(/i })).toHaveCount(0);

    // Click retry button in full-page view to open dialog
    await retryBtn.click();

    // 6. Inspect RetryRunConfirmDialog
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 10000 });
    await expect(dialog.getByText(/Retry Failed \/ Not-Assessed Jobs/i)).toBeVisible();

    // Verify frozen settings badges
    await expect(dialog.getByText('mock-stage1-v1')).toBeVisible();
    await expect(dialog.getByText('standard')).toBeVisible();
    await expect(dialog.getByText('HIGH')).toBeVisible();

    // Verify candidate count
    await expect(dialog.getByTestId('retryable-count')).toHaveText('1');

    // Verify concurrency input & lower it from 4 to 2
    const concurrencyInput = dialog.locator('#retry-concurrency');
    await expect(concurrencyInput).toHaveValue('4');
    await concurrencyInput.fill('2');

    // 7. Confirm retry
    const confirmBtn = dialog.locator('#btn-confirm-retry');
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();

    // Dialog should close and run updates
    await expect(dialog).not.toBeVisible({ timeout: 10000 });

    // 8. Verify database state (worker picks up requeued job and preserves append-only attempt history)
    await expect(() => {
      const dbCheck = new Database(dbPath, { readonly: true });
      try {
        const runRow = dbCheck.prepare('SELECT status, concurrency FROM runs WHERE id = ?').get(runId) as { status: string; concurrency: number };
        const jobFailRow = dbCheck.prepare('SELECT status, attempts FROM jobs WHERE id = \'job-m535-fail\'').get() as { status: string; attempts: number };
        const jobOkRow = dbCheck.prepare('SELECT status FROM jobs WHERE id = \'job-m535-ok\'').get() as { status: string };
        const oldCallRow = dbCheck.prepare('SELECT id, status FROM llm_calls WHERE id = \'call-m535-fail-old\'').get() as { id: string; status: string } | undefined;

        expect(runRow.concurrency).toBe(2);
        expect(['RUNNING', 'COMPLETED']).toContain(runRow.status);
        expect(['QUEUED', 'RUNNING', 'SUCCEEDED']).toContain(jobFailRow.status);
        expect(jobOkRow.status).toBe('SUCCEEDED');
        expect(oldCallRow?.id).toBe('call-m535-fail-old');
      } finally {
        dbCheck.close();
      }
    }).toPass({ timeout: 15000 });
  });
});
