import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { test, expect } from '@playwright/test';
import { createM5V1Database } from './helpers/m5-v1-database';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('Milestone M5 E2E Smoke — Validation & Audit Workbench (C11)', () => {
  test('Complete exclusion audit blind, verify benchmark recall (40 records), v1 comparison (12 disagreements), and coding check', async ({
    page,
  }) => {
    test.setTimeout(180000);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5-v1-'));
    const v1DbPath = path.join(tmpDir, 'v1-m5-seed.db');
    createM5V1Database(v1DbPath);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create a fresh project for M5
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5 Validation & Audit Study');
    await page
      .getByLabel('Description (optional)')
      .fill('Evaluation of benchmark recall, seeded exclusion audits, and v1 comparisons');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(
      page.getByRole('table').getByText('M5 Validation & Audit Study')
    ).toBeVisible();

    // 2. Seed and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();

    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Import v1 SQLite database containing 40 benchmarks, 22 surveys, and 12 disagreements (74 records)
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('tab', { name: 'Manual Entry & v1 Import' }).click();
    await page.getByLabel('v1 SQLite Database Path').fill(v1DbPath);
    await page.getByRole('button', { name: 'Import v1 SQLite Copy (Read-Only)' }).click();
    await expect(
      page.getByText(/Imported v1 SQLite copy: 1 batch\(es\), 74 canonical record\(s\)/)
    ).toBeVisible({ timeout: 15000 });

    // 4. Run Stage 1 Mock screening on Runs screen (screens all 74 records)
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Screening provider').selectOption('MOCK');
    await drawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer.getByText(/Target records/)).toBeVisible();
    await drawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText('74/74 done')).toBeVisible({ timeout: 30000 });

    // 5. Navigate to Validation screen
    await page.getByRole('link', { name: /Validation/ }).click();
    await expect(
      page.getByRole('heading', {
        name: /^Validation$/i,
        level: 1,
      })
    ).toBeVisible();

    // Part (b) Stage 1 exclusion audit: draw 20-record sample
    await page.getByRole('button', { name: 'Stage 1 Exclusion Audit' }).click();
    await page.getByLabel('Explicit Seed').fill('audit-seed-2026-m5');
    await page.getByLabel('Target Size (n)').fill('20');
    await page.getByRole('button', { name: 'Draw Sample' }).click();
    await expect(page.getByText(/Sample drawn successfully \(n=20\)\./)).toBeVisible();

    // Verify blind reading state & capture blind audit view
    await expect(page.getByText(/Progress:\s*0\/20\s*\(Blind in progress\)/)).toBeVisible();
    await expect(page.getByText(/Unblinded AI Decision/)).not.toBeVisible();
    await captureAndVerifyScreen(page, 'validation-exclusion-audit-blind', 'm5.spec.ts');

    // Complete all 20 blind decisions (19 EXCLUDE, 1 INCLUDE false negative)
    for (let i = 1; i <= 20; i += 1) {
      if (i === 1) {
        await page.getByRole('button', { name: 'INCLUDE', exact: true }).click();
        await page
          .getByLabel('Blind audit rationale')
          .fill('Contains empirical testbed measurements');
      } else {
        await page.getByRole('button', { name: 'EXCLUDE', exact: true }).click();
      }
      await expect(page.getByRole('button', { name: 'Save Blind Decision' })).toBeEnabled();
      await Promise.all([
        page.waitForResponse((res) => res.url().includes('/validation') && res.status() === 200),
        page.getByRole('button', { name: 'Save Blind Decision' }).click(),
      ]);
    }

    // Verify completed audit summary & capture completed exclusion audit
    await expect(page.getByText(/Progress:\s*20\/20\s*\(Completed\)/)).toBeVisible();
    await expect(page.getByText(/Eligible found:\s*1\/20/)).toBeVisible();
    await expect(page.getByText(/exact one-sided 95 % upper bound:\s*21\.61 %/)).toBeVisible();
    await captureAndVerifyScreen(page, 'validation-exclusion-audit', 'm5.spec.ts');

    // Part (a) Benchmark Recall: 40 tagged benchmark records, 38/40 recall, missed ones listed
    await page.getByRole('button', { name: 'Agreement & Benchmark Recall' }).click();
    await expect(
      page.getByRole('heading', { name: 'Benchmark Recall (Known-Included Studies)' })
    ).toBeVisible();
    await expect(page.getByText(/Stage 1 Recall:\s*95\.0\s*%/)).toBeVisible();
    await expect(page.getByText(/38\/40 at Stage 1/)).toBeVisible();
    await expect(page.getByText(/Wilson 95 % CI/)).toBeVisible();
    await expect(page.getByText(/Passed Stage 1/).first()).toBeVisible();
    await expect(page.getByText(/Missed Benchmark Studies \(2\):/)).toBeVisible();
    await captureAndVerifyScreen(page, 'validation-benchmark-recall', 'm5.spec.ts');

    // Part (c) v1 Reference Comparison: 12 disagreements, classify 5 as intended, 3 as prompt error
    await page.getByRole('button', { name: 'v1 Reference Comparison' }).click();
    await expect(
      page.getByRole('heading', {
        name: /Reference \(v1.*\) vs Current \(v2\) Comparison/,
      })
    ).toBeVisible();
    await expect(page.getByText(/14 disagreements/)).toBeVisible();
    await page.getByRole('button', { name: /Disagreements/ }).click();

    // Classify some disagreements
    const rows = page.locator('tbody tr');
    for (let i = 0; i < 5; i++) {
      await rows.nth(i).getByRole('button', { name: /Intended change/ }).click();
    }
    for (let i = 5; i < 8; i++) {
      await rows.nth(i).getByRole('button', { name: 'Prompt error' }).click();
    }
    await expect(
      page.getByText(/5 intended change,\s*3 prompt error,\s*0 v1 decision wrong,\s*6 not yet classified/)
    ).toBeVisible();
    await captureAndVerifyScreen(page, 'validation-v1-comparison', 'm5.spec.ts');

    // Seed blind coding sample (n=8) with paired AI and Human coding records across all 18 fields
    const activeProjectId = await page.evaluate(() => localStorage.getItem('slr.activeProjectId'));
    expect(activeProjectId).toBeTruthy();

    // E2E fixture setup: draw sample and attach confirmed mock full-text files for sample records
    const drawRes = await page.request.post(`/api/projects/${activeProjectId}/validation`, {
      data: {
        action: 'draw_sample',
        sampleType: 'BLIND_CODING',
        stage: 'STAGE_4',
        targetSize: 8,
        seed: 'coding-seed-m5-c2',
      },
    });
    expect(drawRes.ok()).toBe(true);
    const drawData = (await drawRes.json()) as { members?: Array<{ recordId: string }> };
    for (const member of drawData.members ?? []) {
      const dummyPdf = Buffer.from('%PDF-1.4 mock pdf content\n%%EOF');
      await page.request.post(`/api/projects/${activeProjectId}/fulltexts`, {
        data: {
          action: 'attach_manual',
          recordId: member.recordId,
          fileName: `${member.recordId}.pdf`,
          rawContent: `data:application/pdf;base64,${dummyPdf.toString('base64')}`,
        },
      });
    }
    const ftRes = await page.request.get(`/api/projects/${activeProjectId}/fulltexts?limit=100`);
    const ftData = (await ftRes.json()) as { items?: Array<{ retrieval?: { activeFile?: { id: string } } }> };
    for (const item of ftData.items ?? []) {
      if (item.retrieval?.activeFile?.id) {
        await page.request.post(`/api/projects/${activeProjectId}/fulltexts`, {
          data: {
            action: 'decide_file',
            fileId: item.retrieval.activeFile.id,
            decision: 'CONFIRM',
          },
        });
      }
    }

    const seedRes = await page.request.post(`/api/projects/${activeProjectId}/validation`, {
      data: {
        action: 'seed_blind_coding_sample',
        targetSize: 8,
        seed: 'coding-seed-m5-c2',
      },
    });
    expect(seedRes.ok()).toBe(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Validation$/i, level: 1 })).toBeVisible();

    // Part (d) Coding Check: double-coding agreement table and % fields corrected
    await page.getByRole('button', { name: 'Coding Check' }).click();
    await expect(
      page.getByRole('heading', {
        name: /Blind Coding Sample Agreement/i,
      })
    ).toBeVisible();
    await expect(page.getByText('8 papers double-coded')).toBeVisible();
    await expect(page.getByText(/Field-Instance Agreement/i)).toBeVisible();
    await expect(page.getByText('How do the authors frame the system?')).toBeVisible();
    await expect(page.getByText('twin_label')).toBeVisible();
    await expect(page.getByText(/% fields corrected/)).toBeVisible();
    await captureAndVerifyScreen(page, 'validation-coding-check', 'm5.spec.ts');

    // Final full validation screenshot
    await captureAndVerifyScreen(page, 'validation', 'm5.spec.ts');
  });
});
