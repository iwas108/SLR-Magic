import { test, expect } from '@playwright/test';
import { runStage4ViaRunsDrawer } from './helpers/stage4-run-helper';
import path from 'node:path';

test.describe('M5.25 — Save Blind Human Scores Before AI Runs, Breadcrumb & Queue Count', () => {
  test('scores pilot record before any run, saves, runs Stage 3 AI, and verifies agreement view shows pair', async ({
    page,
  }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create fresh project
    const projectName = `M5.25 Blind Save Test ${Date.now()}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();

    // 2. Load protocol draft, upload codebook v2, and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();

    await page.getByRole('tab', { name: /Codebook/ }).click();
    const codebookPath = path.resolve(process.cwd(), 'docs/codebook_v2_draft.json');
    const fileInput = page.locator('input[type="file"][accept=".json"]');
    await fileInput.setInputFiles(codebookPath);
    await expect(
      page.getByText(/Loaded codebook "edge-dt-slr" \(v2\.\d+\.\d+(-draft)?\)/i)
    ).toBeVisible();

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
      '"Smith, J.","First Pilot Digital Twin Paper",2026,"IEEE Access","10.1109/M525.001","First paper abstract","Article"',
      '"Taylor, K.","Second Pilot Digital Twin Paper",2026,"Agr. Systems","10.1109/M525.002","Second paper abstract","Article"',
      '"Walker, A.","Third NonPilot Digital Twin Paper",2026,"Computers in Agr.","10.1109/M525.003","Third paper abstract","Article"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('scopus-m5-25.csv');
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

    // Confirm attached PDFs as correct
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

    // ==========================================
    // REQUIREMENT 1 & 2 & 3: Review Stage 3 blind save BEFORE ANY RUN
    // ==========================================
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await page.getByRole('button', { name: 'Stage 3 (Quality Appraisal)' }).click();
    await expect(page.getByRole('heading', { name: 'Stage 3 Quality Appraisal Queue', level: 1 })).toBeVisible();

    // Verify breadcrumb format (single line, no view segment like 'PDF')
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(breadcrumb).toBeVisible();
    await expect(breadcrumb.getByText('Review')).toBeVisible();
    await expect(breadcrumb.getByText('Stage 3')).toBeVisible();
    await expect(breadcrumb.getByText('PDF')).not.toBeVisible();

    // Expand review queue if collapsed
    const expandBtn = page.getByRole('button', { name: 'Expand review queue' });
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
    }

    // Filter to Pilot sample
    const queueFilter = page.getByLabel('Queue Filter');
    await expect(queueFilter.locator('option[value="PILOT_SAMPLE"]')).toContainText('Pilot sample · 2');
    await queueFilter.selectOption('PILOT_SAMPLE');

    // Verify queue label shows Queue (2) for the 2 pilot sample records (not Queue (3)!)
    await expect(page.getByText('Queue (2)')).toBeVisible();
    await expect(page.getByText('Record 1 of 2')).toBeVisible();

    // Score rec1 BLIND before any Stage 3 AI run has been executed!
    for (let q = 1; q <= 8; q++) {
      await page.getByRole('button', { name: `QA${q} score 1.0` }).click();
    }
    await expect(page.getByText(/Your total 8\.0 \/ 8 · High · AI —/i)).toBeVisible();

    // Save human decision: MUST SUCCEED even with NO existing Stage 3 AI stage result
    const saveBtn = page.getByRole('button', { name: /Save Human Decision/i });
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();

    await expect(page.getByText(/Saved human Stage 3 appraisal/i)).toBeVisible();
    // Ensure the old error is NOT shown
    await expect(page.getByText(/Stage 3 result not found for record/i)).not.toBeVisible();

    // ==========================================
    // Run Stage 3 Run with MockProvider AFTER scoring
    // ==========================================
    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const drawer3 = page.getByRole('dialog');
    await drawer3.getByLabel('Screening stage').selectOption('STAGE_3');
    await drawer3.getByLabel('Target scope').selectOption('STAGE3_4_PILOT');
    await drawer3.getByLabel('Screening provider').selectOption('MOCK');
    await drawer3.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await expect(drawer3.getByText(/Target records \(Stage 3\)/i)).toBeVisible();
    await drawer3.getByRole('button', { name: 'Start Stage 3 Run' }).click();
    const stage3Row = page.getByRole('row').filter({ hasText: /Stage 3/i }).first();
    await expect(stage3Row.getByText(/done/i)).toBeVisible({ timeout: 45000 });

    // ==========================================
    // Verify Validation -> Stage 3 Pilot Quality Appraisal Agreement
    // ==========================================
    await page.getByRole('link', { name: 'Validation', exact: true }).click();
    await page.getByRole('button', { name: 'Agreement & Benchmark Recall' }).click();
    await expect(page.getByText('Stage 3 Pilot Quality Appraisal Agreement')).toBeVisible();

    // Verify item agreement row & QA Band agreement
    await expect(page.getByRole('cell', { name: 'QA Band' })).toBeVisible();
    await expect(page.getByRole('cell', { name: '100.0%' }).first()).toBeVisible();

    // Expand details to verify the record pair
    await page.getByRole('button', { name: 'Show details' }).click();
    await expect(page.getByText(rec1!.id.slice(-8)).first()).toBeVisible();

    // ==========================================
    // REQUIREMENT: Stage 4 Blind Human Save Before AI Runs
    // ==========================================
    await page.getByRole('link', { name: 'Coding', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Stage 4 Data Extraction' })).toBeVisible();

    // Select pilot record rec1 in queue if not already selected
    const rec1QueueItem = page.getByText(rec1!.id.slice(-8)).first();
    await rec1QueueItem.click();

    // Complete required 2.3.0 fields so the blind human coding is VALID (not INCOMPLETE)
    for (const fid of [
      'twin_label', 'domain', 'topology', 'optimisation', 'actuation',
      'control_paradigm', 'data_model', 'barriers', 'power_source',
      'test_setting', 'physical_twin_type',
    ]) {
      const nrBtn = page.locator(`[data-field-id="${fid}"] button[data-code="NR"]`);
      if (await nrBtn.count()) {
        await nrBtn.click();
      } else {
        await page.locator(`[data-field-id="${fid}"] button[data-code]`).first().click();
        await page.locator(`[data-field-id="${fid}"]`).getByRole('button', { name: new RegExp(`Add quote for ${fid}`) }).click();
        await page.locator(`[data-field-id="${fid}"]`).getByLabel(new RegExp(`Quote 1 for ${fid}`)).fill('Pilot evidence quote');
        await page.locator(`[data-field-id="${fid}"]`).getByLabel(new RegExp(`Quote location 1 for ${fid}`)).fill('Sec 1');
      }
    }
    for (const lid of ['hardware_units', 'runtime_measurements', 'resource_budget', 'physical_footprint', 'protocols']) {
      await page.getByTestId(`coding-item-list-card-${lid}`).getByRole('button', { name: 'NR' }).click();
    }
    await page.locator('[data-field-id="trial_duration"]').getByRole('button', { name: 'NR' }).click();

    // Find models card, add row and fill required subfields + accuracy_reporting = ON_TARGET
    const modelsCard = page.getByTestId('coding-item-list-card-models');
    await expect(modelsCard).toBeVisible();
    await modelsCard.getByRole('button', { name: 'Add row' }).click();
    await modelsCard.getByLabel('Name (verbatim) row 1').fill('Model A');
    await modelsCard.getByLabel('Family row 1').selectOption('NN_CNN');
    await modelsCard.getByLabel('Function row 1').selectOption('FORECAST');
    await modelsCard.getByLabel('Role row 1').selectOption('DEPLOYED');
    await modelsCard.getByLabel('Host row 1').selectOption('EDGE');
    await modelsCard.getByLabel('Device Ref row 1').selectOption('NR');
    await modelsCard.getByLabel('Model Update row 1').selectOption('STATIC');
    await modelsCard.getByLabel('Accuracy Reporting row 1').selectOption('ON_TARGET');
    await modelsCard.getByLabel('Accuracy Metric (verbatim) row 1').fill('Rmse 1.2');
    await modelsCard.getByLabel('Asset Nature row 1').selectOption('PHYSICAL');
    await modelsCard.getByRole('button', { name: 'Add quote for models row 1' }).click();
    await modelsCard.getByLabel('Quote 1 for models row 1').fill('Rmse 1.2 on target');
    await modelsCard.getByLabel('Quote location 1 for models row 1').fill('page 1');

    // Save human review before Stage 4 AI run
    const saveCodingBtn = page.getByRole('button', { name: /Save Human Review/i });
    await expect(saveCodingBtn).toBeEnabled();
    await saveCodingBtn.click();
    await expect(page.getByText('Human (researcher)')).toBeVisible();

    // Execute Stage 4 AI run via /runs drawer
    await runStage4ViaRunsDrawer(page);
    await page.getByText(rec1!.id.slice(-8)).first().click();

    // Assert: human record was not superseded and values remain unchanged
    await expect(page.getByText('Human (researcher)')).toBeVisible();
    await expect(modelsCard.getByLabel('Accuracy reporting row 1')).toHaveValue('ON_TARGET');

    // Verify Coding Check agreement displays pair for models including accuracy_reporting
    await page.getByRole('link', { name: 'Validation', exact: true }).click();
    await page.getByRole('button', { name: 'Coding Check' }).click();
    await expect(page.getByText('Blind Coding Sample Agreement & Verification')).toBeVisible();
    await expect(page.getByText(/1 paper double-coded/i)).toBeVisible();
    await expect(page.getByRole('cell', { name: 'models' })).toBeVisible();
  });
});
