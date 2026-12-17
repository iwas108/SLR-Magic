import { test, expect } from '@playwright/test';
import { runStage4ViaRunsDrawer } from './helpers/stage4-run-helper';

test.describe('M5.24 — Pilot Scoring Fixes, Queue Filters & Validation View', () => {
  test('verifies Stage 3 unscored total dash, Save disabled until all 8 scored, Pilot sample filters, and Validation pilot links', async ({
    page,
  }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create fresh project
    const projectName = `M5.24 Pilot Scoring Test ${Date.now()}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();

    // 2. Load and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Import 3 records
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
      '"Smith, J.","First Pilot Edge Digital Twin Paper",2026,"IEEE Access","10.1109/M524.001","First paper abstract","Article"',
      '"Taylor, K.","Second Pilot Edge Digital Twin Paper",2026,"Agr. Systems","10.1109/M524.002","Second paper abstract","Article"',
      '"Walker, A.","Third NonPilot Edge Digital Twin Paper",2026,"Computers in Agr.","10.1109/M524.003","Third paper abstract","Article"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('scopus-m5-24.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 3 row\(s\)/)).toBeVisible();

    const activeProjectId = await page.evaluate(() => localStorage.getItem('slr.activeProjectId'));
    expect(activeProjectId).toBeTruthy();

    // Fetch records to get IDs
    const recsResp = await page.request.get(`/api/projects/${activeProjectId}/records?limit=10`);
    const recsData = (await recsResp.json()) as { records: Array<{ id: string; title: string }> };
    expect(recsData.records.length).toBe(3);
    const [rec1, rec2, rec3] = recsData.records;

    // Attach PDFs & confirm Stage 1 and Stage 2 human INCLUDE decisions
    for (const rec of [rec1!, rec2!, rec3!]) {
      const pdf = Buffer.from('%PDF-1.4 mock pdf content\n%%EOF');
      await page.request.post(`/api/projects/${activeProjectId}/fulltexts`, {
        data: {
          action: 'attach_manual',
          recordId: rec.id,
          fileName: `${rec.id}.pdf`,
          rawContent: `data:application/pdf;base64,${pdf.toString('base64')}`,
        },
      });
      await page.request.post(`/api/projects/${activeProjectId}/review`, {
        data: { action: 'record_decision', recordId: rec.id, stage: 'STAGE_1', decision: 'INCLUDE', exclusionCodes: [] },
      });
      await page.request.post(`/api/projects/${activeProjectId}/review`, {
        data: { action: 'record_decision', recordId: rec.id, stage: 'STAGE_2', decision: 'INCLUDE', exclusionCodes: [] },
      });
    }

    // Confirm attached PDFs as correct so they are eligible for Stage 3 & 4
    const ftResp = await page.request.get(`/api/projects/${activeProjectId}/fulltexts`);
    const ftData = (await ftResp.json()) as { items?: Array<{ retrieval?: { activeFile?: { id: string } } }> };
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

    // 4. Draw Stage 3 & 4 pilot sample for rec1 and rec2 (targetSize = 2)
    const pilotResp = await page.request.post(`/api/projects/${activeProjectId}/validation/pilot-sample`, {
      data: {
        recordIds: [rec1!.id, rec2!.id],
      },
    });
    expect(pilotResp.ok()).toBe(true);

    // Run Stage 3 Run with MockProvider so Stage 3 results exist
    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer3 = page.getByRole('dialog');
    await drawer3.locator('#run-provider-select').selectOption('MOCK');
    await drawer3.getByLabel('Screening stage').selectOption('STAGE_3');
    await drawer3.getByLabel('Target scope').selectOption('STAGE3_4_PILOT');
    await drawer3.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer3.getByText(/Target records \(Stage 3\)/i)).toBeVisible();
    await drawer3.getByRole('button', { name: 'Start Stage 3 Run' }).click();
    const stage3Row = page.getByRole('row').filter({ hasText: /Stage 3/i }).first();
    await expect(stage3Row.getByText(/done/i)).toBeVisible({ timeout: 45000 });

    // ==========================================
    // REQUIREMENT 1: Review Stage 3 scoring fixes
    // ==========================================
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await page.getByRole('button', { name: 'Stage 3 (Quality Appraisal)' }).click();
    await expect(page.getByRole('heading', { name: 'Stage 3 Quality Appraisal Queue', level: 1 })).toBeVisible();

    // Expand review queue if collapsed
    const expandBtn = page.getByRole('button', { name: 'Expand review queue' });
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
    }

    // Check Pilot sample queue filter
    const queueFilter = page.getByLabel('Queue Filter');
    await expect(queueFilter.locator('option[value="PILOT_SAMPLE"]')).toContainText('Pilot sample · 2');
    await queueFilter.selectOption('PILOT_SAMPLE');
    await expect(page).toHaveURL(/filter=PILOT_SAMPLE/);

    // Verify unscored display: Your total — · AI — and Save button disabled
    await expect(page.getByText(/Your total — · AI —/i)).toBeVisible();
    const saveButton = page.getByRole('button', { name: /Save Human Decision/i });
    await expect(saveButton).toBeDisabled();

    // Check all QA buttons are unselected (aria-pressed=false)
    const qa1_1 = page.getByRole('button', { name: 'QA1 score 1.0' });
    await expect(qa1_1).toHaveAttribute('aria-pressed', 'false');

    // Score QA1..QA8
    await page.getByRole('button', { name: 'QA1 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA2 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA3 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA4 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA5 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA6 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA7 score 1.0' }).click();
    await page.getByRole('button', { name: 'QA8 score 1.0' }).click();

    // Total updates to 8.0 and Save button is enabled
    await expect(page.getByText(/Your total 8\.0 \/ 8 · High · AI —/i)).toBeVisible();
    await expect(saveButton).toBeEnabled();
    await saveButton.click();
    await expect(page.getByText(/Saved human Stage 3 appraisal/i)).toBeVisible();

    // ==========================================
    // REQUIREMENT 2: Coding Queue pilot filter
    // ==========================================
    await page.getByRole('link', { name: 'Coding' }).click();
    await expect(page.getByRole('heading', { name: 'Coding', level: 1 })).toBeVisible();

    await expect(page.getByRole('button', { name: /Run Stage 4/i })).toBeEnabled({ timeout: 15000 });
    await runStage4ViaRunsDrawer(page);

    const codingFilter = page.getByLabel('Filter status');
    await expect(codingFilter.locator('option[value="PILOT_SAMPLE"]')).toContainText('Pilot sample · 2');
    await codingFilter.selectOption('PILOT_SAMPLE');
    await expect(page).toHaveURL(/filter=PILOT_SAMPLE/);

    // Verify queue displays only the 2 pilot papers
    const codingQueue = page.getByRole('region', { name: 'Coding queue paper list' });
    await expect(codingQueue.getByText(rec1!.title)).toBeVisible();
    await expect(codingQueue.getByText(rec2!.title)).toBeVisible();
    await expect(codingQueue.getByText(rec3!.title)).not.toBeVisible();

    // ==========================================
    // REQUIREMENT 3: Validation view for Stage 3/4 sample
    // ==========================================
    await page.getByRole('link', { name: 'Validation' }).click();
    await expect(page.getByRole('heading', { name: 'Validation', level: 1 })).toBeVisible();

    // Select Active Audit Sample -> Stage 3 & 4 pilot
    const sampleSelect = page.getByLabel('Active Audit Sample');
    const pilotOption = sampleSelect.locator('option', { hasText: 'Stage 3 & 4 pilot' });
    const pilotVal = await pilotOption.getAttribute('value');
    if (pilotVal) await sampleSelect.selectOption(pilotVal);

    // Verify NO Stage 1 Include/Exclude form
    await expect(page.getByRole('button', { name: 'Save Blind Decision' })).not.toBeVisible();
    await expect(page.getByText('Blind Audit Decision')).not.toBeVisible();

    // Verify progress header: Stage 3 (1/2 human scored) and Stage 4
    await expect(page.getByText(/Stage 3:.*1\/2.*human scored/i)).toBeVisible();
    await expect(page.getByText(/Stage 4:.*0\/2.*human scored/i)).toBeVisible();

    // Verify action links per record
    await expect(page.getByRole('link', { name: /Score Stage 3 in Review/i }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Code Stage 4 in Coding/i }).first()).toBeVisible();

    // Click "Score Stage 3 in Review" link
    await page.getByRole('link', { name: /Score Stage 3 in Review/i }).first().click();
    await expect(page).toHaveURL(/screen=review.*stage=STAGE_3.*filter=PILOT_SAMPLE/);
  });
});
