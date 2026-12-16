import { test, expect } from '@playwright/test';
import path from 'node:path';
import { createSimpleTestPdf } from '../src/application/__tests__/fixtures/m4-pdf-fixtures';
import { runStage4ViaRunsDrawer } from './helpers/stage4-run-helper';

test.describe('Codebook v2 & Protocol v1.3.0 E2E Spec', () => {
  test('uploads codebook v2, validates prompt template, checks inheritance, runs Stage 4 and checks v2 workbench', async ({
    page,
  }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create a fresh project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('Codebook v2 E2E Test');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('Codebook v2 E2E Test')).toBeVisible();

    // 2. Go to Protocol tab and seed v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();

    // Freeze v1.0.0
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog100 = page.getByRole('alertdialog');
    await expect(freezeDialog100).toBeVisible();
    await freezeDialog100.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Create v1.1.0 from v1.0.0 and freeze it
    await page.getByRole('button', { name: 'New draft from this version' }).click();
    const amendDrawer = page.getByRole('dialog');
    await expect(amendDrawer).toBeVisible();
    await amendDrawer.getByLabel('Semver increment').selectOption('minor');
    await amendDrawer.getByLabel(/Change note/i).fill('Preparing v1.1.0 release');
    await amendDrawer.getByRole('button', { name: 'Create draft from this version' }).click();
    await expect(amendDrawer).not.toBeVisible();
    await expect(page.getByText(/v1\.1\.0/).first()).toBeVisible();

    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog110 = page.getByRole('alertdialog');
    await expect(freezeDialog110).toBeVisible();
    await freezeDialog110.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.1\.0 is now Frozen/i)).toBeVisible();

    // 4. Create v1.2.0 from v1.1.0
    await page.getByRole('button', { name: 'New draft from this version' }).click();
    await expect(amendDrawer).toBeVisible();
    await amendDrawer.getByLabel('Semver increment').selectOption('minor');
    await amendDrawer.getByLabel(/Change note/i).fill('Upgrading codebook and stage 4 prompt to v2 / v1.3.0');
    await amendDrawer.getByRole('button', { name: 'Create draft from this version' }).click();
    await expect(amendDrawer).not.toBeVisible();
    await expect(page.getByText(/v1\.2\.0/).first()).toBeVisible();

    // 5. Test Codebook JSON upload in Codebook tab
    await page.getByRole('tab', { name: /Codebook/ }).click();
    const codebookPath = path.resolve(process.cwd(), 'docs/codebook_v2_draft.json');
    const fileInput = page.locator('input[type="file"][accept=".json"]');
    await fileInput.setInputFiles(codebookPath);
    await expect(
      page.getByText(/Loaded codebook "edge-dt-slr" \(v2\.\d+\.\d+(-draft)?\)/i)
    ).toBeVisible();

    // 5. Test Prompts & Schemas tab:
    await page.getByRole('tab', { name: /Prompts & Schemas/ }).click();
    await page.getByLabel('Pipeline stage').selectOption('stage4');

    // Test entering forbidden {{paper_full_text}} in user prompt
    const userPromptTextarea = page.locator('#stage-user-prompt');
    await userPromptTextarea.fill('Please code this paper: {{paper_full_text}}');
    await expect(
      page.getByText(
        /Prompt template retains {{paper_full_text}}\. In M4\.1, full text is attached as native PDF and {{paper_full_text}} is forbidden\./i
      )
    ).toBeVisible();

    // Upload stage4 system prompt from docs/prompts_v2/stage4_system_v1.3.0_draft.md
    const stage4SystemPath = path.resolve(
      process.cwd(),
      'docs/prompts_v2/stage4_system_v1.3.0_draft.md'
    );
    const systemFileInput = page.locator(
      'input[data-testid="replace-system-prompt-file-input"]'
    );
    await systemFileInput.setInputFiles(stage4SystemPath);
    await expect(page.getByText(/Loaded system prompt/i)).toBeVisible();

    // Clear user prompt error with valid text
    await userPromptTextarea.fill(
      'Please extract all digital twin edge deployment variables from the attached PDF document.'
    );
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText(/Saved draft changes/i)).toBeVisible();

    // 6. Freeze protocol version and check inheritance summary
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await expect(
      freezeDialog.getByText(/Pre-freeze stage inheritance summary/i)
    ).toBeVisible();
    await expect(
      freezeDialog.getByText(/• Stage 1: inherited \(identical\)/i)
    ).toBeVisible();
    await expect(
      freezeDialog.getByText(/• Stage 2: inherited \(identical\)/i)
    ).toBeVisible();
    await expect(
      freezeDialog.getByText(/• Stage 4: own \(changed:/i)
    ).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.2\.0 is now Frozen/i)).toBeVisible();

    // 7. Seed 1 included record with attached PDF
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('1');
    await page.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("digital twin")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const rows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Smith, J.","Real-time Edge Twin on STM32 MCU",2026,"IEEE Trans. Ind. Inf.","10.1109/TII.2026.123","Twin deployed on STM32H743ZI MCU target. Latency step was 124.6 us. Flash storage 2048 KB.","digital twin; edge","edge","Article","2-s2.0-v2-1","10"',
    ];
    await page.getByLabel('Import File Name').fill('scopus-v2.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 1 row\(s\)/)).toBeVisible();

    const activeProjId = await page.evaluate(() => localStorage.getItem('slr.activeProjectId'));
    const recsRes = await page.request.get(`/api/projects/${activeProjId}/records`);
    const recsData = (await recsRes.json()) as { records?: Array<{ id: string }> } | Array<{ id: string }>;
    const recList = Array.isArray(recsData) ? recsData : (recsData.records ?? []);
    const recordId = recList[0]?.id;
    expect(recordId).toBeDefined();

    const pdfBytes = await createSimpleTestPdf(
      'Real-time Edge Twin on STM32 MCU',
      'Twin deployed on STM32H743ZI MCU target. Latency step was 124.6 us. Flash storage 2048 KB.',
      '10.1109/TII.2026.123'
    );

    await page.request.post(`/api/projects/${activeProjId}/fulltexts`, {
      data: {
        action: 'attach_manual',
        recordId,
        fileName: 'stm32-twin.pdf',
        rawContent: `data:application/pdf;base64,${pdfBytes.toString('base64')}`,
      },
    });
    await page.request.post(`/api/projects/${activeProjId}/review`, {
      data: {
        action: 'record_decision',
        recordId,
        stage: 'STAGE_1',
        decision: 'INCLUDE',
        exclusionCodes: [],
      },
    });
    await page.request.post(`/api/projects/${activeProjId}/review`, {
      data: {
        action: 'record_decision',
        recordId,
        stage: 'STAGE_2',
        decision: 'INCLUDE',
        exclusionCodes: [],
      },
    });

    const ftResp = await page.request.get(`/api/projects/${activeProjId}/fulltexts`);
    const ftData = (await ftResp.json()) as { items?: Array<{ retrieval?: { activeFile?: { id: string } } }> };
    for (const item of ftData.items ?? []) {
      if (item.retrieval?.activeFile?.id) {
        await page.request.post(`/api/projects/${activeProjId}/fulltexts`, {
          data: { action: 'decide_file', fileId: item.retrieval.activeFile.id, decision: 'CONFIRM' },
        });
      }
    }

    // 8. Go to Coding screen and run Stage 4 coding
    await page.getByRole('link', { name: 'Coding' }).click();
    await expect(page.getByRole('heading', { name: 'Coding', level: 1 })).toBeVisible();

    await expect(page.getByRole('button', { name: /Run Stage 4/i })).toBeEnabled({ timeout: 15000 });
    await runStage4ViaRunsDrawer(page);

    // 9. Verify v2 features in UI
    // Queue panel filter dropdown has v2 filter options
    const filterSelect = page.getByLabel('Filter status');
    await expect(filterSelect.locator('option[value="TARGET_NOT_EDGE"]')).toBeAttached();
    await expect(filterSelect.locator('option[value="NO_R_EC6"]')).toBeAttached();

    // Derived variables card has v2 labels
    await expect(page.getByText('Core Triad R')).toBeVisible();
    await expect(page.getByText('Footprint Status')).toBeVisible();

    // Check runtime measurement line 3
    await expect(page.getByLabel('Metric Type row 1')).toBeVisible();
    await expect(page.getByTestId('coding-item-list-card-runtime_measurements').getByLabel('Device Ref row 1')).toBeVisible();
    await expect(page.getByLabel('Scope row 1')).toBeVisible();
  });
});
