import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createSimpleTestPdf } from '../src/application/__tests__/fixtures/m4-pdf-fixtures';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('M5.35 Stage 4 JSON Import (Ctrl+J) & Export (Ctrl+Shift+E) E2E', () => {
  test('hides Import/Export buttons, imports PV inverter JSON via Ctrl+J, saves via Ctrl+S, and exports clean JSON via Ctrl+Shift+E', async ({
    page,
    context,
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

    // 1. Create project & freeze protocol with codebook 2.3.0
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.35 JSON Import Test');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.35 JSON Import Test')).toBeVisible();

    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();

    await page.getByRole('tab', { name: /Codebook/ }).click();
    await page.locator('input[type="file"][accept=".json"]').setInputFiles(
      path.resolve(process.cwd(), 'docs/codebook_v2_draft.json')
    );
    await expect(page.getByText(/Loaded codebook "edge-dt-slr" \(v2\.3\.0\)/i)).toBeVisible();

    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 2. Import 1 paper and add to Stage 3/4 pilot sample
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('1');
    await page.getByLabel('Boolean Search String').fill('TITLE("digital twin")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Document Type',
      '"Pandey, R.; Kumar, N.","State-Space Based Digital Twin of Single-Stage PV Inverter With Predictive Control",2026,"IEEE Trans. Ind. Electron.","10.1109/TIE.2026.3675206","Digital twin framework for grid-connected PV inverter.","Article"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('m535.csv');
    await page.getByLabel('Raw File Content').fill(csv);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 1 row\(s\)/)).toBeVisible();

    const activeProjId = await page.evaluate(() => localStorage.getItem('slr.activeProjectId'));
    const recsRes = await page.request.get(`/api/projects/${activeProjId}/records`);
    const recsData = (await recsRes.json()) as { records?: Array<{ id: string }> };
    const recordId = recsData.records?.[0]?.id;
    expect(recordId).toBeTruthy();

    const pdfBytes = await createSimpleTestPdf(
      'State-Space Based Digital Twin of Single-Stage PV Inverter With Predictive Control',
      'This article presents a digital twin framework based on discrete-time state-space modeling in the frequency domain for a single-stage three-phase grid-connected PV inverter.',
      '10.1109/TIE.2026.3675206'
    );
    await page.request.post(`/api/projects/${activeProjId}/fulltexts`, {
      data: {
        action: 'attach_manual',
        recordId,
        fileName: 'm535.pdf',
        rawContent: `data:application/pdf;base64,${pdfBytes.toString('base64')}`,
      },
    });
    const ftData = (await (
      await page.request.get(`/api/projects/${activeProjId}/fulltexts`)
    ).json()) as {
      items?: Array<{ retrieval?: { activeFile?: { id: string } } }>;
    };
    const fileId = ftData.items?.[0]?.retrieval?.activeFile?.id;
    await page.request.post(`/api/projects/${activeProjId}/fulltexts`, {
      data: { action: 'decide_file', fileId, decision: 'CONFIRM' },
    });
    await page.request.post(`/api/projects/${activeProjId}/review`, {
      data: { action: 'record_decision', recordId, stage: 'STAGE_1', decision: 'INCLUDE', exclusionCodes: [] },
    });
    await page.request.post(`/api/projects/${activeProjId}/review`, {
      data: { action: 'record_decision', recordId, stage: 'STAGE_2', decision: 'INCLUDE', exclusionCodes: [] },
    });
    await page.request.post(`/api/projects/${activeProjId}/validation/pilot-sample`, {
      data: { recordIds: [recordId] },
    });

    // 3. Navigate to Coding screen, verify shortcut-only footer (no Import/Export buttons), and press Ctrl+J
    await page.getByRole('link', { name: 'Coding', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Stage 4 Data Extraction' })).toBeVisible();

    const footer = page.getByTestId('coding-fields-footer');
    await expect(footer.getByRole('button', { name: /Save Human Review/i })).toBeVisible();
    await expect(footer.getByRole('button', { name: /Import JSON/i })).toHaveCount(0);
    await expect(footer.getByRole('button', { name: /Export JSON/i })).toHaveCount(0);

    // Capture light/dark screenshots of the Coding screen with shortcut-only footer
    await captureAndVerifyScreen(page, 'coding-screen-shortcut-only-footer', 'm5-35-json-import.spec.ts');

    const pagesBefore = context.pages().length;
    await page.keyboard.press('Control+j');
    expect(context.pages().length).toBe(pagesBefore);

    const drawer = page.getByRole('dialog', { name: 'Import coding from JSON' });
    await expect(drawer).toBeVisible();

    const textarea = drawer.getByLabel('Stage 4 JSON payload');
    await expect(textarea).toBeFocused();
    const importBtn = drawer.getByRole('button', { name: 'Import', exact: true });
    await expect(importBtn).toBeDisabled();

    // 4. Paste broken JSON -> error shown, Import stays disabled
    await textarea.fill('{ "evidence": [ broken json ');
    await expect(drawer.getByRole('alert')).toContainText(/Failed to parse Stage 4 JSON/i);
    await expect(importBtn).toBeDisabled();

    // 5. Paste valid PV inverter JSON fixture -> validation summary & counts shown
    const rawFixture = fs.readFileSync(
      path.resolve(process.cwd(), 'app/src/application/__tests__/fixtures/stage4-import-pv-inverter.json'),
      'utf8'
    );
    await textarea.fill(rawFixture);
    await expect(drawer.getByText('Validation summary')).toBeVisible();
    await expect(drawer.getByText('18 / 18')).toBeVisible();
    await expect(drawer.getByText('16', { exact: true })).toBeVisible();
    await expect(drawer.getByText(/quotes found in the full text/i)).toBeVisible();
    await expect(importBtn).toBeEnabled();

    // Capture light/dark screenshots of the open JSON import drawer
    await captureAndVerifyScreen(page, 'coding-json-import-drawer', 'm5-35-json-import.spec.ts');

    // 6. Click Import -> drawer closes and form is autofilled as unsaved draft
    await importBtn.click();
    await expect(drawer).not.toBeVisible();
    await expect(page.getByText(/Imported 18 fields and 16 quotes/i)).toBeVisible();
    await expect(page.getByText(/Unsaved human edits/i)).toBeVisible();

    // Verify autofilled form values: twin_label = DT_SELF, hardware H1/H2, 4 runtime rows, 10 model rows
    await expect(
      page.locator('[data-field-id="twin_label"] button[data-code="DT_SELF"]')
    ).toHaveAttribute('aria-pressed', 'true');

    const hwCard = page.getByTestId('coding-item-list-card-hardware_units');
    await expect(hwCard.getByLabel('Unit ID row 1')).toHaveValue('H1');
    await expect(hwCard.getByLabel('Model (verbatim) row 1')).toHaveValue('OPAL-RT OP4512');
    await expect(hwCard.getByLabel('Unit ID row 2')).toHaveValue('H2');
    await expect(hwCard.getByLabel('Model (verbatim) row 2')).toHaveValue('NI sbRIO-9636');

    const rtCard = page.getByTestId('coding-item-list-card-runtime_measurements');
    await expect(rtCard.getByLabel('Value row 1')).toHaveValue('28-32');
    await expect(rtCard.getByLabel('Value row 4')).toHaveValue('67');
    await expect(rtCard.getByLabel('Deployed row 1')).toHaveValue('true');
    await expect(rtCard.locator('[data-dimension-status="LATENCY:R"]')).toBeVisible();

    const modCard = page.getByTestId('coding-item-list-card-models');
    await expect(modCard.getByLabel('Name (verbatim) row 1', { exact: true })).toHaveValue(
      'discrete-time state-space model'
    );
    await expect(modCard.getByLabel('Name (verbatim) row 10', { exact: true })).toHaveValue('SA');

    // 7. Press Ctrl+S -> saves as Human (researcher)
    await page.keyboard.press('Control+s');
    await expect(page.getByText(/Human review saved successfully/i)).toBeVisible();
    await expect(page.getByText('Human (researcher)')).toBeVisible();

    // 8. Press Ctrl+Shift+E -> immediately downloads clean Stage 4 JSON for the current paper
    const expectedFileName = `coding-${recordId!.slice(-8)}.json`;
    const downloadPromise = page.waitForEvent('download');
    await page.keyboard.press('Control+Shift+E');
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(expectedFileName);
    await expect(page.getByText(new RegExp(`Exported ${expectedFileName} \\(18 coded fields, 16 quotes\\)`, 'i'))).toBeVisible();

    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    const exportedText = fs.readFileSync(downloadedPath!, 'utf8');
    const exportedJson = JSON.parse(exportedText) as {
      evidence: Array<Record<string, unknown>>;
      fields: Record<string, unknown>;
    };
    expect(Object.keys(exportedJson).sort()).toEqual(['evidence', 'fields']);
    expect(exportedJson.evidence).toHaveLength(16);
    for (const ev of exportedJson.evidence) {
      expect('quote_verified' in ev).toBe(false);
      expect('page' in ev).toBe(false);
      expect('similarity' in ev).toBe(false);
    }
    expect((exportedJson.fields.twin_label as { codes: string[] }).codes).toEqual(['DT_SELF']);
    expect((exportedJson.fields.hardware_units as { items: unknown[] }).items).toHaveLength(2);
    expect((exportedJson.fields.runtime_measurements as { items: unknown[] }).items).toHaveLength(4);
    expect((exportedJson.fields.models as { items: unknown[] }).items).toHaveLength(10);

    // 9. Make an unsaved edit and verify Ctrl+Shift+E exports the live unsaved draft
    await page.locator('[data-field-id="twin_label"] button[data-code="DT_SELF"]').click();
    await expect(page.getByText(/Unsaved human edits/i)).toBeVisible();
    const unsavedDownloadPromise = page.waitForEvent('download');
    await page.keyboard.press('Control+Shift+E');
    const unsavedDownload = await unsavedDownloadPromise;
    const unsavedPath = await unsavedDownload.path();
    expect(unsavedPath).toBeTruthy();
    const unsavedJson = JSON.parse(fs.readFileSync(unsavedPath!, 'utf8')) as {
      fields: Record<string, { codes?: string[] }>;
    };
    expect(unsavedJson.fields.twin_label?.codes).toEqual([]);
    await expect(page.getByText(/Unsaved human edits/i)).toBeVisible();

    // 10. Round-trip: paste exported JSON back into Ctrl+J Import JSON
    await page.keyboard.press('Control+j');
    await expect(drawer).toBeVisible();
    await textarea.fill(exportedText);
    await expect(drawer.getByText('Validation summary')).toBeVisible();
    await expect(drawer.getByText('18 / 18')).toBeVisible();
    await expect(importBtn).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();
  });
});
