import { test, expect } from '@playwright/test';
import { seedM527Data } from './helpers/m5-27-seed';
import { attachPageErrorListeners, captureScreenshot } from './helpers/screenshot-helper';

const SPEC_NAME = 'm5-27-run-dashboard.spec.ts';

test.describe('M5.27 — Run Dashboard, On-Demand Call Detail & QA Preselect Regression', () => {
  test('renders run dashboard, inspects >50KB call JSON & Stage 4 segments, captures screenshots, and verifies QA score preselection on reopen', async ({
    page,
  }) => {
    test.setTimeout(180000);
    attachPageErrorListeners(page);
    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-test.db';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create fresh project
    const projectName = `M5.27 Run Dashboard ${Date.now()}`;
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

    // 3. Add search & import 3 records
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const searchDrawer = page.getByRole('dialog');
    await expect(searchDrawer).toBeVisible();
    await searchDrawer.getByLabel('Source Database').selectOption('Scopus');
    await searchDrawer.getByLabel('Search Arm').selectOption('S1');
    await searchDrawer.getByLabel('Hits Reported').fill('3');
    await searchDrawer.getByLabel('Boolean Search String').fill('TITLE("Digital Twin")');
    await searchDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(searchDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = [
      'Authors,Title,Year,Source title,DOI,Abstract,Document Type',
      '"Lovelace, A.","Edge Digital Twin Synchronization on Microcontroller Testbeds",2026,"IEEE IoT","10.1109/M527.001","First paper abstract on edge digital twin synchronization.","Article"',
      '"Babbage, C.","Secondary Survey of Industrial Twin Frameworks",2025,"ACM Surveys","10.1109/M527.002","Second paper abstract on survey frameworks.","Review"',
      '"Turing, A.","Distributed State Estimation Under Token Constraints",2026,"IEEE Trans.","10.1109/M527.003","Third paper abstract on state estimation.","Article"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('scopus-m5-27.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 3 row\(s\)/)).toBeVisible();

    // 4. Seed Stage 1 (>50 KB JSON + 2 attempts) and Stage 4 (2 segments, VALID/INVALID/CUTOFF) runs
    const seeded = seedM527Data(dbPath, projectName);

    // 5. Open Runs screen and open the Stage 1 Run Dashboard
    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    const stage1Btn = page.getByRole('button', { name: '7-stage1' });
    await expect(stage1Btn).toBeVisible();
    await stage1Btn.click();

    // Verify Header Strip & KPI Cards
    const headerStrip = page.getByTestId('run-header-strip');
    await expect(headerStrip).toBeVisible();
    await expect(headerStrip.getByText('gemini-4-argon')).toBeVisible();
    await expect(headerStrip.getByText('16,384 tok')).toBeVisible();
    await expect(headerStrip.getByText('Done: 2 / 2 (100.0%)')).toBeVisible();

    const kpiStrip = page.getByTestId('run-kpi-strip');
    await expect(kpiStrip).toBeVisible();
    await expect(page.getByTestId('kpi-tooltip-median-p50-')).toHaveAttribute('title', /50th percentile/i);
    await expect(page.getByTestId('kpi-tooltip-p90-latency')).toHaveAttribute('title', /90th percentile/i);
    await expect(page.getByTestId('kpi-tooltip-out-think')).toHaveAttribute('title', /Combined output tokens and thinking tokens/i);

    // Verify single scroll container (no nested vertical scroll boxes inside the dashboard)
    const nestedScrollCount = await page.evaluate(() => {
      const container = document.querySelector('[data-testid="run-batch-monitor-scroll-container"]');
      if (!container) return -1;
      const children = Array.from(container.querySelectorAll('*'));
      return children.filter((el) => {
        if (el.closest('[data-testid="run-call-detail-drawer"]')) return false;
        const style = window.getComputedStyle(el);
        return style.overflowY === 'auto' || style.overflowY === 'scroll';
      }).length;
    });
    expect(nestedScrollCount).toBe(0);

    // Verify Exclusion Breakdown panel
    const breakdownPanel = page.getByTestId('run-exclusion-breakdown-panel');
    await expect(breakdownPanel).toBeVisible();
    await expect(breakdownPanel.getByText('EC-1')).toBeVisible();

    // Capture Run Dashboard screenshots (1440x900 and 1280x800, light and dark)
    await page.setViewportSize({ width: 1440, height: 900 });
    await captureScreenshot(page, 'm5-27-run-dashboard-1440x900-light.png', SPEC_NAME);
    await page.setViewportSize({ width: 1280, height: 800 });
    await captureScreenshot(page, 'm5-27-run-dashboard-1280x800-light.png', SPEC_NAME);

    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.setViewportSize({ width: 1440, height: 900 });
    await captureScreenshot(page, 'm5-27-run-dashboard-1440x900-dark.png', SPEC_NAME);
    await page.setViewportSize({ width: 1280, height: 800 });
    await captureScreenshot(page, 'm5-27-run-dashboard-1280x800-dark.png', SPEC_NAME);

    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.setViewportSize({ width: 1440, height: 900 });

    // 6. Click Record 1 row to open Call Detail Drawer
    await page.getByTestId(`run-record-row-${seeded.rec1Id}`).click();
    const drawer = page.getByTestId('run-call-detail-drawer');
    await expect(drawer).toBeVisible();
    expect(page.url()).toContain(`call=${seeded.largeCallId}`);

    // Verify Result tab
    const resultTab = page.getByTestId('call-detail-result-tab');
    await expect(resultTab).toBeVisible();
    await expect(resultTab.getByText('Verified quote').first()).toBeVisible();

    // Capture Call Detail Drawer (Result tab) screenshots (1440x900 and 1280x800, light and dark)
    await page.setViewportSize({ width: 1440, height: 900 });
    await captureScreenshot(page, 'm5-27-call-detail-result-1440x900-light.png', SPEC_NAME);
    await page.setViewportSize({ width: 1280, height: 800 });
    await captureScreenshot(page, 'm5-27-call-detail-result-1280x800-light.png', SPEC_NAME);

    await page.getByRole('button', { name: /Theme:/ }).evaluate((btn: HTMLElement) => btn.click());
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.setViewportSize({ width: 1440, height: 900 });
    await captureScreenshot(page, 'm5-27-call-detail-result-1440x900-dark.png', SPEC_NAME);
    await page.setViewportSize({ width: 1280, height: 800 });
    await captureScreenshot(page, 'm5-27-call-detail-result-1280x800-dark.png', SPEC_NAME);

    await page.getByRole('button', { name: /Theme:/ }).evaluate((btn: HTMLElement) => btn.click());
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.setViewportSize({ width: 1440, height: 900 });

    // 7. Switch to JSON tab & verify >50 KB untruncated JSON response
    await page.getByTestId('call-detail-tab-json').click();
    const jsonTab = page.getByTestId('call-detail-json-tab');
    await expect(jsonTab).toBeVisible();
    await expect(jsonTab.getByText(/Full untruncated response \([5-9]\d,\d{3} bytes\)/)).toBeVisible();

    // Expand all and verify the final key of the >50 KB JSON is visible
    await page.getByTestId('json-expand-all-btn').click();
    await expect(jsonTab.getByText('FINAL_VERIFICATION_MARKER_50KB')).toBeVisible();

    // Capture Call Detail Drawer (JSON tab) screenshots (1440x900 and 1280x800, light and dark)
    await page.setViewportSize({ width: 1440, height: 900 });
    await captureScreenshot(page, 'm5-27-call-detail-json-1440x900-light.png', SPEC_NAME);
    await page.setViewportSize({ width: 1280, height: 800 });
    await captureScreenshot(page, 'm5-27-call-detail-json-1280x800-light.png', SPEC_NAME);

    await page.getByRole('button', { name: /Theme:/ }).evaluate((btn: HTMLElement) => btn.click());
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.setViewportSize({ width: 1440, height: 900 });
    await captureScreenshot(page, 'm5-27-call-detail-json-1440x900-dark.png', SPEC_NAME);
    await page.setViewportSize({ width: 1280, height: 800 });
    await captureScreenshot(page, 'm5-27-call-detail-json-1280x800-dark.png', SPEC_NAME);

    await page.getByRole('button', { name: /Theme:/ }).evaluate((btn: HTMLElement) => btn.click());
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.setViewportSize({ width: 1440, height: 900 });

    // Search within JSON
    await page.getByTestId('json-search-input').fill('FINAL_VERIFICATION_MARKER_50KB');
    await expect(jsonTab.getByText('z_final_key_marker')).toBeVisible();
    await page.getByTestId('json-search-input').fill('');

    // Download .json verification
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('json-download-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain('.json');

    // 8. Request & settings tab: verify "Request hash" (not prompt hash) and "Prompt / stage hash"
    await page.getByTestId('call-detail-tab-settings').click();
    const settingsTab = page.getByTestId('call-detail-settings-tab');
    await expect(settingsTab).toBeVisible();
    await expect(settingsTab.getByRole('row', { name: /Request hash/i })).toContainText('req_sha256_m527_att2_verified');
    await expect(settingsTab.getByRole('row', { name: /Prompt \/ stage hash/i })).toBeVisible();
    await expect(settingsTab.getByRole('row', { name: /PDF SHA-256/i })).toContainText('pdf_sha256_m527_doc1');

    // 9. Attempts & telemetry tab: verify Attempt #1 (503 error) and Attempt #2 (completed)
    await page.getByTestId('call-detail-tab-attempts').click();
    const attemptsTab = page.getByTestId('call-detail-attempts-tab');
    await expect(attemptsTab).toBeVisible();
    await expect(attemptsTab.getByText('#1')).toBeVisible();
    await expect(attemptsTab.getByText(/503: Service temporarily unavailable/)).toBeVisible();
    await expect(attemptsTab.getByText('#2')).toBeVisible();

    // 10. Keyboard navigation (j / k) & Escape / Browser Back
    await page.keyboard.press('j');
    await expect(page.getByTestId('call-detail-record-id')).toHaveText(seeded.rec2Id);
    await page.keyboard.press('k');
    await expect(page.getByTestId('call-detail-record-id')).toHaveText(seeded.rec1Id);

    // Close with Escape
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();
    expect(page.url()).not.toContain('call=');

    // Reopen and close with Browser Back (popstate)
    await page.getByTestId(`run-record-row-${seeded.rec1Id}`).click();
    await expect(drawer).toBeVisible();
    expect(page.url()).toContain(`call=${seeded.largeCallId}`);
    await page.goBack();
    await expect(drawer).not.toBeVisible();
    expect(page.url()).not.toContain('call=');

    // Clicking a job row without a recorded call shows "No call recorded for this job."
    await page.getByRole('button', { name: 'Queued', exact: true }).click();
    await page.getByTestId(`run-job-row-${seeded.rec3Id}`).click();
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId('call-detail-empty')).toContainText('No call recorded for this job.');
    await page.getByTestId('call-detail-close-btn').click();
    await expect(drawer).not.toBeVisible();

    // 11. Switch to Stage 4 Run and verify Valid / Invalid / Cut-off filters and 2-segment display
    await page.getByRole('button', { name: /All Runs/i }).click();
    const stage4Btn = page.getByRole('button', { name: '7-stage4' });
    await expect(stage4Btn).toBeVisible();
    await stage4Btn.click();

    await expect(page.getByTestId('run-header-strip')).toContainText('65,536 tok');
    await expect(page.getByTestId('run-header-strip')).toContainText('Streaming: On');
    await expect(page.getByTestId(`run-record-row-${seeded.rec1Id}`)).toContainText('2 segs');

    // Filter by Cut-off
    await page.getByTestId('run-filter-chip-cutoff').click();
    await expect(page.getByTestId(`run-record-row-${seeded.rec2Id}`)).toBeVisible();
    await expect(page.getByTestId(`run-record-row-${seeded.rec2Id}`)).toContainText('Cut-off');
    await expect(page.getByTestId(`run-record-row-${seeded.rec2Id}`)).toContainText('2 segs');

    // Filter by Invalid
    await page.getByTestId('run-filter-chip-invalid').click();
    await expect(page.getByTestId(`run-record-row-${seeded.rec3Id}`)).toBeVisible();
    await expect(page.getByTestId(`run-record-row-${seeded.rec3Id}`)).toContainText('Invalid');

    // Open Invalid call detail -> JSON tab shows plain-text fallback notice
    await page.getByTestId(`run-record-row-${seeded.rec3Id}`).click();
    await expect(drawer).toBeVisible();
    await page.getByTestId('call-detail-tab-json').click();
    await expect(page.getByTestId('json-plain-text-fallback')).toBeVisible();
    await page.getByTestId('call-detail-close-btn').click();

    // =========================================================================
    // 12. Regression test for commit 34316f55: saved human QA scores & decision
    //     buttons appear preselected when a record is reopened in Review
    // =========================================================================
    for (const recId of [seeded.rec1Id, seeded.rec2Id]) {
      const pdf = Buffer.from('%PDF-1.4 mock pdf content\n%%EOF');
      await page.request.post(`/api/projects/${seeded.projectId}/fulltexts`, {
        data: {
          action: 'attach_manual',
          recordId: recId,
          fileName: `${recId}.pdf`,
          rawContent: `data:application/pdf;base64,${pdf.toString('base64')}`,
        },
      });
      await page.request.post(`/api/projects/${seeded.projectId}/review`, {
        data: { action: 'record_decision', recordId: recId, stage: 'STAGE_1', decision: 'INCLUDE', exclusionCodes: [] },
      });
      await page.request.post(`/api/projects/${seeded.projectId}/review`, {
        data: { action: 'record_decision', recordId: recId, stage: 'STAGE_2', decision: 'INCLUDE', exclusionCodes: [] },
      });
    }

    // Save Stage 3 human QA scores on rec1 via API, then open Review UI and verify preselection on reopen
    const qaSaveResp = await page.request.post(`/api/projects/${seeded.projectId}/review`, {
      data: {
        action: 'record_stage3_decision',
        recordId: seeded.rec1Id,
        qaScores: {
          QA1: 1.0,
          QA2: 0.5,
          QA3: 0.0,
          QA4: 1.0,
          QA5: 0.5,
          QA6: 1.0,
          QA7: 1.0,
          QA8: 0.5,
        },
        rationale: 'Verified QA scores for regression 34316f55',
      },
    });
    expect(qaSaveResp.ok()).toBe(true);

    await page
      .getByRole('navigation', { name: 'Primary workbench navigation' })
      .getByRole('link', { name: 'Review', exact: true })
      .click();
    await page.getByRole('button', { name: 'Stage 3 (Quality Appraisal)' }).click();
    await expect(page.getByRole('heading', { name: 'Stage 3 Quality Appraisal Queue', level: 1 })).toBeVisible();

    const expandBtn = page.getByRole('button', { name: 'Expand review queue' });
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
    }

    const queueFilter = page.getByLabel('Queue Filter');
    await queueFilter.selectOption('HUMAN_REVIEWED');

    // Verify all 8 saved QA score buttons are preselected (aria-pressed="true") when rec1 is opened
    await expect(page.getByRole('button', { name: 'QA1 score 1.0' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'QA2 score 0.5' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'QA3 score 0.0' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'QA4 score 1.0' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'QA5 score 0.5' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'QA6 score 1.0' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'QA7 score 1.0' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'QA8 score 0.5' })).toHaveAttribute('aria-pressed', 'true');

    // Switch to Stage 1 HUMAN_REVIEWED and verify the saved Include decision button is preselected
    await page.getByRole('button', { name: 'Stage 1 (Title / Abstract)' }).click();
    await page.getByLabel('Queue Filter').selectOption('HUMAN_REVIEWED');
    await expect(page.getByRole('button', { name: 'Include (I)' })).toHaveAttribute('aria-pressed', 'true');
  });
});
