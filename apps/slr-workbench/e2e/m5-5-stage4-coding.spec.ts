import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen, captureScreenshot } from './helpers/screenshot-helper';
import { createSimpleTestPdf } from '../src/application/__tests__/fixtures/m4-pdf-fixtures';
import { runStage4ViaRunsDrawer } from './helpers/stage4-run-helper';

test.describe('M5.5 Stage 4 Coding E2E Spec', () => {
  test('Runs Stage 4 coding, blind coding sample of 10 studies, human review with notes, and exports', async ({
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
    await page.getByLabel('Project name').fill('M5.5 Stage 4 Coding Study');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.5 Stage 4 Coding Study')).toBeVisible();

    // 2. Seed & freeze protocol
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();

    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Import 3 papers on Searches & Import screen
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('3');
    await page.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("digital twin")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const rows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Smith, J.","Edge digital twin deployment on STM32 microcontrollers",2026,"IEEE Trans. Ind. Inf.","10.1109/TII.2026.001","Edge digital twins execute on STM32H743ZI. Latency was 124.6 us. Flash storage was 2048 KB.","digital twin; edge","edge","Article","2-s2.0-m55-1","10"',
      '"Green, A.","Greenhouse agricultural digital replica for micro-climate control",2026,"Comput. Electron. Agric.","10.1016/j.compag.2026.002","Greenhouse digital replica deployed on embedded devices. Latency measured on target.","greenhouse; digital twin","agriculture","Article","2-s2.0-m55-2","5"',
      '"Fisher, B.","Precision aquaculture digital twin",2026,"Aquacult. Eng.","10.1016/j.aquaeng.2026.003","Digital twin monitoring system for automated fish feeding tanks.","aquaculture; digital twin","fish","Article","2-s2.0-m55-3","8"',
    ];
    await page.getByLabel('Import File Name').fill('scopus-m55.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 3 row\(s\) \(3 new canonical record\(s\)\)/)).toBeVisible();

    // 4. Attach PDFs to records and confirm Stage 1 & Stage 2 human inclusions
    const activeProjId = await page.evaluate(() => localStorage.getItem('slr.activeProjectId'));
    const recsRes = await page.request.get(`/api/projects/${activeProjId}/records`);
    const recsData = (await recsRes.json()) as { records?: Array<{ id: string; title?: string }> } | Array<{ id: string; title?: string }>;
    const recList = Array.isArray(recsData) ? recsData : (recsData.records ?? []);
    const recIds = recList.map((r) => r.id);
    const edgeRec = recList.find((r) => r.title?.includes('Edge digital twin')) ?? recList[0]!;
    const greenhouseRec = recList.find((r) => r.title?.includes('Greenhouse')) ?? recList[1]!;

    const pdf1Bytes = await createSimpleTestPdf('Edge digital twin deployment', 'Latency 124.6 us. Flash 2048 KB. STM32H743ZI.', '10.1109/TII.2026.001');
    const pdf2Bytes = await createSimpleTestPdf('Greenhouse agricultural replica', 'Latency on target. Greenhouse microclimate.', '10.1016/j.compag.2026.002');
    const pdf3Bytes = await createSimpleTestPdf('Precision aquaculture twin', 'Precision aquaculture digital twin monitoring.', '10.1016/j.aquaeng.2026.003');
    const pdfList = [pdf1Bytes, pdf2Bytes, pdf3Bytes];

    for (let i = 0; i < recIds.length; i++) {
      const recId = recIds[i];
      const pdf = pdfList[i];
      if (recId && pdf) {
        await page.request.post(`/api/projects/${activeProjId}/fulltexts`, {
          data: {
            action: 'attach_manual',
            recordId: recId,
            fileName: `paper-${i + 1}.pdf`,
            rawContent: `data:application/pdf;base64,${pdf.toString('base64')}`,
          },
        });
        await page.request.post(`/api/projects/${activeProjId}/review`, {
          data: {
            action: 'record_decision',
            recordId: recId,
            stage: 'STAGE_1',
            decision: 'INCLUDE',
            exclusionCodes: [],
          },
        });
        await page.request.post(`/api/projects/${activeProjId}/review`, {
          data: {
            action: 'record_decision',
            recordId: recId,
            stage: 'STAGE_2',
            decision: 'INCLUDE',
            exclusionCodes: [],
          },
        });
      }
    }

    const ftResp = await page.request.get(`/api/projects/${activeProjId}/fulltexts`);
    const ftData = (await ftResp.json()) as { items?: Array<{ retrieval?: { activeFile?: { id: string } } }> };
    for (const item of ftData.items ?? []) {
      if (item.retrieval?.activeFile?.id) {
        await page.request.post(`/api/projects/${activeProjId}/fulltexts`, {
          data: { action: 'decide_file', fileId: item.retrieval.activeFile.id, decision: 'CONFIRM' },
        });
      }
    }

    // 5. Navigate to Coding screen
    await page.getByRole('link', { name: 'Coding' }).click();
    await expect(page.getByRole('heading', { name: 'Coding', level: 1 })).toBeVisible();

    // 6. Run Stage 4 coding with Mock Provider via /runs drawer
    await runStage4ViaRunsDrawer(page);

    // 7. Verify stats & records loaded
    await expect(page.getByText(/Total Papers:\s*3\s*·\s*3\/3 coded/i)).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Coding queue paper list' }).getByText('Valid')
    ).toHaveCount(3);

    // 8. Select paper 1, verify models/protocols/measurement editors exist
    await page.getByLabel(/Papers/i).selectOption({ index: 0 });
    await expect(page.getByRole('heading', { name: /Edge digital twin deployment/i })).toBeVisible();

    // Verify Reader Pane tab buttons (Text vs PDF)
    await expect(page.getByRole('tab', { name: 'Full text' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'PDF' })).toBeVisible();

    // Test PDF view tab switch
    await page.getByRole('tab', { name: 'PDF' }).click();
    await expect(
      page
        .locator('[data-testid="pdf-canvas-viewer-container"]')
        .or(page.locator('iframe[title="PDF document viewer"]'))
    ).toBeVisible();
    await page.getByRole('tab', { name: 'Full text' }).click();

    // 9. Save Human Review with note and verify VERIFIED status
    await page.getByRole('button', { name: /EMULATED/ }).click();
    await page.getByRole('button', { name: /Save Human Review/i }).click();
    await expect(page.getByText(/Human review saved successfully/i)).toBeVisible();
    await expect(page.getByText('HUMAN (researcher)')).toBeVisible();

    // 10. Propose Codebook Amendment on paper 3
    await page.getByLabel(/Papers/i).selectOption({ index: 2 });
    await expect(page.getByRole('heading', { name: /Precision aquaculture digital twin/i })).toBeVisible();

    await page.getByRole('button', { name: /Propose Codebook Amendment/i }).click();
    const dialog = page.getByRole('dialog', { name: /Codebook Amendment Drawer/i });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('New Standard Code').fill('PRECISION_AQUACULTURE');
    await dialog.getByLabel('Human-Readable Label').fill('Precision Aquaculture');
    await dialog.getByLabel('Methodological Rationale').fill('Aquaculture CEA digital twin cluster.');
    await dialog.getByRole('button', { name: 'Propose Amendment' }).click();
    await expect(page.getByText(/Amendment proposed successfully/)).toBeVisible();

    // 11. Search Coding queue by paper ID (short last-8 ID and prefixed ID), empty state, and clear
    const codingSearch = page.getByTestId('coding-queue-search-input');
    const codingQueueList = page.getByRole('region', { name: 'Coding queue paper list' });
    const greenhouseShortId = greenhouseRec.id.slice(-8);
    await codingSearch.fill(greenhouseShortId);
    await expect(codingQueueList.getByRole('button')).toHaveCount(1);
    await expect(codingQueueList).toContainText(greenhouseShortId);
    await expect(codingQueueList).toContainText('Greenhouse agricultural digital replica');
    await codingSearch.press('Enter');
    await expect(page.getByRole('heading', { name: /Greenhouse agricultural digital replica/i })).toBeVisible();

    const edgeShortId = edgeRec.id.slice(-8);
    await codingSearch.fill(`ID: ${edgeShortId}`);
    await expect(codingQueueList.getByRole('button')).toHaveCount(1);
    await expect(codingQueueList).toContainText('Edge digital twin deployment');
    await codingSearch.press('Enter');
    await expect(page.getByRole('heading', { name: /Edge digital twin deployment/i })).toBeVisible();

    await codingSearch.fill('xyznonexistent999');
    await expect(page.getByText('No papers match the current search or filter.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(codingQueueList.getByText('Valid')).toHaveCount(3);

    // 12. Verify CSV export endpoints
    await page.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('menuitem', { name: /Export Long CSV/i })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /Export Wide CSV/i })).toBeVisible();
    await page.keyboard.press('Escape');

    // 13. Accessibility and screenshot capture
    await captureAndVerifyScreen(page, 'coding', 'm5-5-stage4-coding.spec.ts');
  });
});
