import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import Database from 'better-sqlite3';
import { test, expect } from '@playwright/test';
import { generate520RecordsCsv } from '../test-support/demo/dev-demo-generator';
import { captureScreenshot } from './helpers/screenshot-helper';

test.describe('Milestone M4 Realistic E2E — Real worker process with latency and failures', () => {
  test('Stage 1 run with 30 records, slow mock calls, restart mid-run, pause/resume, and retry failed jobs', async ({
    page,
  }) => {
    // Up to 25 min for realistic latency (5s-90s per call, 30 records, concurrency 5)
    test.setTimeout(1500000);

    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-realistic.db';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible({ timeout: 30000 });

    // Ensure light theme initially
    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Ensure worker is online, then capture top-bar worker popover screenshots in light and dark mode
    const workerTrigger = page.locator('button[aria-label^="System status:"]').first();
    await expect(workerTrigger).toBeVisible();
    await workerTrigger.click();

    await expect(page.getByText('System Health')).toBeVisible();
    // Start worker if not already running
    const startWorkerBtn = page.getByRole('button', { name: 'Start worker' });
    if (await startWorkerBtn.isVisible()) {
      await startWorkerBtn.click();
      await expect(page.getByRole('button', { name: 'Restart worker' })).toBeVisible({ timeout: 15000 });
    }
    await expect(page.getByRole('button', { name: 'Restart worker' })).toBeVisible();
    await expect(page.locator('div:has-text("Worker PID:")').locator('span.font-mono')).toBeVisible();

    await page.screenshot({ path: path.resolve('docs/screenshots/topbar-worker-popover-light.png') });
    await captureScreenshot(page, 'topbar-worker-popover-light.png', 'm4-realistic.spec.ts');

    // Switch to dark theme and capture popover
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await workerTrigger.click();
    await expect(page.getByText('System Health')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Restart worker' })).toBeVisible();
    await page.screenshot({ path: path.resolve('docs/screenshots/topbar-worker-popover-dark.png') });
    await captureScreenshot(page, 'topbar-worker-popover-dark.png', 'm4-realistic.spec.ts');
    await page.keyboard.press('Escape');

    // Switch back to light theme
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // 2. Create fresh project for Realistic E2E
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M4 Realistic E2E Run');
    await page.getByLabel('Description (optional)').fill('30 records, latency 5-90s, concurrency 5, worker restart and retry');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M4 Realistic E2E Run')).toBeVisible();

    // 3. Seed and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible({ timeout: 15000 });

    // 4. Create search & import 30 records
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('30');
    await page.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("digital twin" AND "greenhouse")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const thirtyCsv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      ...Array.from({ length: 30 }, (_, i) =>
        `"Author ${i}","Unique Robotic Greenhouse Digital Twin Study ${i}","2025","Computers and Electronics in Agriculture","10.1016/j.compag.2025.${100 + i}","Background: Study ${i} evaluates digital twin greenhouse control. Objective: Improve precision. Methodology: Simulation. Experimental Setup: Sensors. Quantitative Results: Efficiency +25%. Conclusion: Highly viable.","digital twin, greenhouse","automation","Article","2-s2.0-${85000000000 + i}","0"`
      ),
    ].join('\n');
    await page.getByLabel('Import File Name').fill('scopus-30-records.csv');
    await page.getByLabel('Raw File Content').fill(thirtyCsv);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await expect(page.getByRole('button', { name: 'Commit Import Batch' })).toBeEnabled({ timeout: 10000 });
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/1 searches · 1 batches/)).toBeVisible({ timeout: 15000 });

    // 5. Navigate to Runs and start Stage 1 Run (30 records, concurrency 5)
    await page.getByRole('link', { name: /Runs/ }).click();
    await expect(page.getByRole('button', { name: 'New Run' })).toBeVisible();

    await page.getByRole('button', { name: 'New Run' }).click();
    const runDrawer = page.getByRole('dialog');
    await expect(runDrawer.getByText(/New Stage 1 Screening Run/)).toBeVisible();

    await runDrawer.getByLabel('Screening provider').selectOption('MOCK');

    // Set concurrency to 5
    const concurrencyInput = runDrawer.getByLabel(/Concurrency/i);
    if (await concurrencyInput.isVisible()) {
      await concurrencyInput.fill('5');
    }

    await runDrawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(runDrawer.getByText(/Target records/)).toBeVisible({ timeout: 15000 });

    await runDrawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText(/Started Stage 1 run/i)).toBeVisible({ timeout: 30000 });

    // 6. Mid-run: Pause, Restart Worker, and Resume
    // Wait for at least 1 job to start/complete or show in flight
    const isFull = process.env.MOCK_REALISTIC_FULL === '1';
    await page.waitForTimeout(isFull ? 6000 : 800);

    // Pause run
    const pauseBtn = page.getByRole('button', { name: 'Pause' });
    if (await pauseBtn.isVisible()) {
      await pauseBtn.click();
      await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible({ timeout: 25000 });
    }

    // Wait for in-flight calls to finish while paused so restart is allowed
    await expect(async () => {
      const runningCount = await page.getByRole('cell', { name: 'Running' }).count();
      expect(runningCount).toBe(0);
    }).toPass({ timeout: 240000, intervals: [1000, 2000] });

    // Restart worker via popover
    await workerTrigger.click();
    const restartBtn = page.getByRole('button', { name: 'Restart worker' });
    if (await restartBtn.isVisible()) {
      const pidBefore = (await page.locator('div:has-text("Worker PID:")').locator('span.font-mono').textContent().catch(() => ''))?.trim();
      await restartBtn.click();
      await expect(async () => {
        const pidAfter = (await page.locator('div:has-text("Worker PID:")').locator('span.font-mono').textContent().catch(() => ''))?.trim();
        expect(pidAfter).toBeTruthy();
        if (pidBefore) {
          expect(pidAfter).not.toEqual(pidBefore);
        }
      }).toPass({ timeout: 60000, intervals: [1000, 2000] });
    }
    await page.keyboard.press('Escape');

    // Resume run
    const resumeBtn = page.getByRole('button', { name: 'Resume' });
    if (await resumeBtn.isVisible()) {
      await resumeBtn.click();
      await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 10000 });
    }

    // 7. Wait for run to complete its first pass (either all done or some failed requiring retry)
    await expect(async () => {
      const isDone = await page.getByText('30/30 done').isVisible().catch(() => false);
      const canRetry = await page.getByRole('button', { name: /Retry failed.*jobs/i }).isVisible().catch(() => false);
      expect(isDone || canRetry).toBe(true);
    }).toPass({ timeout: 1200000, intervals: [1000, 2000] });

    // 8. If any failed jobs, click "Retry failed / not-assessed jobs" and wait for full completion
    const retryBtn = page.getByRole('button', { name: /Retry failed.*jobs/i });
    if (await retryBtn.isVisible()) {
      await retryBtn.click();
      const confirmRetryBtn = page.locator('#btn-confirm-retry');
      if (await confirmRetryBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await confirmRetryBtn.click();
      }
      await expect(page.getByText('30/30 done')).toBeVisible({ timeout: 300000 });
    }

    // 9. Database invariants assertions
    const db = new Database(dbPath, { readonly: true });
    try {
      const runs = db.prepare('SELECT * FROM runs WHERE project_id = (SELECT id FROM projects WHERE name = ?)').all('M4 Realistic E2E Run') as Array<{
        id: string;
        status: string;
        total_jobs: number;
        completed_jobs: number;
        failed_jobs: number;
        spent_usd: number;
      }>;
      expect(runs.length).toBe(1);
      const run = runs[0]!;

      const jobs = db.prepare('SELECT * FROM jobs WHERE run_id = ?').all(run.id) as Array<{
        id: string;
        status: string;
        attempts: number;
      }>;
      expect(jobs.length).toBe(30);

      // Every job succeeded
      for (const j of jobs) {
        expect(j.status).toBe('SUCCEEDED');
      }

      // Counters match job counts
      expect(run.status).toBe('COMPLETED');
      expect(run.completed_jobs).toBe(30);
      expect(run.failed_jobs).toBe(0);

      // Total spent equals sum of llm_calls
      const callsSum = db.prepare('SELECT SUM(cost_usd) as total_cost FROM llm_calls WHERE run_id = ?').get(run.id) as { total_cost: number | null };
      const expectedTotal = callsSum.total_cost ?? 0;
      expect(Math.abs(run.spent_usd - expectedTotal)).toBeLessThan(0.0001);
    } finally {
      db.close();
      await page.request.delete('/api/system/worker').catch(() => {});
    }
  });
});
