import Database from 'better-sqlite3';
import { test, expect } from '@playwright/test';
import { attachPageErrorListeners, captureScreenshot } from './helpers/screenshot-helper';

const SPEC_NAME = 'run-cancel-budget-stopped.spec.ts';

function seedBudgetStoppedRun(dbPath: string, projectName: string) {
  const db = new Database(dbPath);
  try {
    const project = db.prepare('SELECT id FROM projects WHERE name = ?').get(projectName) as { id: string } | undefined;
    if (!project) throw new Error(`Project ${projectName} not found`);
    const projectId = project.id;

    const protocol = db
      .prepare('SELECT id FROM protocol_versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (!protocol) throw new Error('Protocol not found');

    const records = db
      .prepare('SELECT id FROM records WHERE project_id = ? ORDER BY id ASC')
      .all(projectId) as Array<{ id: string }>;
    if (records.length < 2) throw new Error('Expected at least 2 records');

    const now = '2026-11-27T12:00:00.000Z';
    const runId = '01J000000000000000YYJE05JD';

    db.prepare(
      `INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, status, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, spent_usd, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, stream, service_tier, created_at, started_at, finished_at)
       VALUES (?, ?, ?, 'STAGE_1', 'PRODUCTION', 'STOPPED_BUDGET', 'GEMINI', 'gemini-3.8-flash', 'LOW', 1, 0, 20.0, 0.0, 2, 0, 0, 'psha256', 'ssha256', 0, 'standard', ?, ?, ?)`
    ).run(runId, projectId, protocol.id, now, now, now);

    db.prepare(
      `INSERT INTO jobs (id, project_id, run_id, record_id, status, attempts, last_error, last_error_code, created_at, updated_at)
       VALUES ('job-budget-q1', ?, ?, ?, 'QUEUED', 0, NULL, NULL, ?, ?)`
    ).run(projectId, runId, records[0]!.id, now, now);

    db.prepare(
      `INSERT INTO jobs (id, project_id, run_id, record_id, status, attempts, last_error, last_error_code, created_at, updated_at)
       VALUES ('job-budget-q2', ?, ?, ?, 'QUEUED', 0, NULL, NULL, ?, ?)`
    ).run(projectId, runId, records[1]!.id, now, now);

    db.prepare(
      `INSERT INTO audit_events (id, project_id, event_type, entity_type, entity_id, payload_json, created_at)
       VALUES ('evt-budget-stop-1', ?, 'RUN_STOPPED_BUDGET', 'run', ?, ?, ?)`
    ).run(
      projectId,
      runId,
      JSON.stringify({
        reason: 'Budget cap reached: spent $0.0000 + reserved $0.0000 + next call estimated $21.5000 > cap $20.00',
        spentUsd: 0,
        budgetCapUsd: 20,
      }),
      now
    );

    return { projectId, runId };
  } finally {
    db.close();
  }
}

test.describe('Budget-stopped run cancellation UI', () => {
  test('surfaces inline Cancel run button and callout for STOPPED_BUDGET run and cancels cleanly', async ({ page }) => {
    test.setTimeout(120000);
    attachPageErrorListeners(page);
    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-test.db';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const projectName = `Budget Cancel E2E ${Date.now()}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();

    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const addDrawer = page.getByRole('dialog');
    await addDrawer.getByLabel('Source Database').selectOption('Scopus');
    await addDrawer.getByLabel('Search Arm').selectOption('S1');
    await addDrawer.getByLabel('Hits Reported').fill('2');
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE("budget-cancel")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = [
      'Authors,Title,Year,Source title,DOI,Abstract,Document Type',
      '"Author 1","Study 1 Budget",2026,"J","10.1/b1","Abstract 1","Article"',
      '"Author 2","Study 2 Budget",2026,"J","10.1/b2","Abstract 2","Article"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('budget.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 2 row\(s\)/i)).toBeVisible({ timeout: 15000 });

    const { runId } = seedBudgetStoppedRun(dbPath, projectName);

    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    const rowCancelBtn = page.getByTestId(`btn-row-cancel-${runId}`);
    await expect(rowCancelBtn).toBeVisible({ timeout: 10000 });
    await expect(rowCancelBtn).toContainText('Cancel');

    // Verify ACTIONS cell and overflow trigger fit cleanly inside the table container without clipping
    const tableOverflowCheck = await page.evaluate((id) => {
      const btn = document.querySelector(`[data-testid="btn-row-cancel-${id}"]`);
      const cell = btn?.closest('td');
      const scroller = btn?.closest('.overflow-auto');
      if (!btn || !cell || !scroller) return null;
      return {
        scrollWidth: scroller.scrollWidth,
        clientWidth: scroller.clientWidth,
        cellRight: cell.getBoundingClientRect().right,
        scrollerRight: scroller.getBoundingClientRect().right,
      };
    }, runId);
    expect(tableOverflowCheck).not.toBeNull();
    expect(tableOverflowCheck!.cellRight).toBeLessThanOrEqual(tableOverflowCheck!.scrollerRight + 1);

    const callout = page.getByTestId('run-stopped-budget-callout');
    await expect(callout).toBeVisible();
    await expect(callout).toContainText('Stopped by budget cap — not running');
    await expect(callout).toContainText('Budget cap reached:');
    await expect(page.locator('#btn-cancel-run')).toBeVisible();

    await captureScreenshot(page, 'budget-stopped-runs-1440x900-light.png', SPEC_NAME);
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await captureScreenshot(page, 'budget-stopped-runs-1440x900-dark.png', SPEC_NAME);

    // Verify full-page Batch Monitor also surfaces callout and Cancel run button
    await page.getByRole('button', { name: 'Open Batch Monitor' }).click();
    await expect(page.getByTestId('run-stopped-budget-callout')).toBeVisible();
    await expect(page.locator('#btn-cancel-run')).toBeVisible();
    await page.getByRole('button', { name: /All Runs/i }).click();

    // Cancel via inline row button + ConfirmDialog
    await rowCancelBtn.click();
    const confirmDialog = page.getByRole('alertdialog');
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog).toContainText('Cancel screening run?');
    await expect(confirmDialog.getByRole('button', { name: 'Keep as is' })).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Cancel run' }).click();

    await expect(confirmDialog).not.toBeVisible();
    await expect(rowCancelBtn).toHaveCount(0);
    await expect(callout).toHaveCount(0);
    await expect(page.getByRole('table').first().getByText('Cancelled')).toBeVisible();

    await captureScreenshot(page, 'budget-stopped-cancelled-1440x900-dark.png', SPEC_NAME);

    const dbCheck = new Database(dbPath, { readonly: true });
    try {
      const runRow = dbCheck.prepare('SELECT status, finished_at FROM runs WHERE id = ?').get(runId) as {
        status: string;
        finished_at: string | null;
      };
      const jobRows = dbCheck.prepare('SELECT status FROM jobs WHERE run_id = ?').all(runId) as Array<{ status: string }>;
      expect(runRow.status).toBe('CANCELLED');
      expect(runRow.finished_at).toBeTruthy();
      expect(jobRows).toHaveLength(2);
      expect(jobRows.every((j) => j.status === 'CANCELLED')).toBe(true);
    } finally {
      dbCheck.close();
    }
  });
});
