import { test, expect } from '@playwright/test';
import path from 'node:path';
import { createSimpleTestPdf } from '../src/application/__tests__/fixtures/m4-pdf-fixtures';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';
import { runStage4ViaRunsDrawer } from './helpers/stage4-run-helper';

test.describe('M5.34 Blind Coding Codebook 2.3.0 E2E', () => {
  test('blind-codes one paper with all 2.3.0 fields, multi-quote evidence, device_ref, 6-dim R/M/N, and agreement export', async ({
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

    // 1. Create project & freeze protocol with codebook 2.3.0
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.34 Blind Coding 2.3.0');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.34 Blind Coding 2.3.0')).toBeVisible();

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

    // 2. Import 1 paper, attach PDF, Stage 1 & 2 INCLUDE, add to pilot sample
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
      '"Smith, J.","STM32 Edge Digital Twin Blind Pilot",2026,"IEEE Trans. Ind. Inf.","10.1109/TII.2026.534","Twin runs on STM32H743ZI with Opal-RT plant emulator.","Article"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('m534.csv');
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
      'STM32 Edge Digital Twin Blind Pilot',
      'Twin runs on STM32H743ZI with Opal-RT plant emulator. Latency step was 124.6 us.',
      '10.1109/TII.2026.534'
    );
    await page.request.post(`/api/projects/${activeProjId}/fulltexts`, {
      data: { action: 'attach_manual', recordId, fileName: 'm534.pdf', rawContent: `data:application/pdf;base64,${pdfBytes.toString('base64')}` },
    });
    const ftData = (await (await page.request.get(`/api/projects/${activeProjId}/fulltexts`)).json()) as {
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

    // 3. Navigate to Coding in blind mode (no AI run yet)
    await page.getByRole('link', { name: 'Coding', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Stage 4 Data Extraction' })).toBeVisible();

    const addScalarQuote = async (fieldId: string, quote: string, loc: string) => {
      const card = page.locator(`[data-field-id="${fieldId}"]`);
      await card.getByRole('button', { name: `Add quote for ${fieldId}` }).click();
      await card.getByLabel(`Quote 1 for ${fieldId}`).fill(quote);
      await card.getByLabel(`Quote location 1 for ${fieldId}`).fill(loc);
    };

    // Scalar fields
    await page.locator('[data-field-id="twin_label"] button[data-code="DT_SELF"]').click();
    await addScalarQuote('twin_label', 'STM32 Edge Digital Twin', 'Sec 1');
    await page.locator('[data-field-id="domain"] button[data-code="MANUF"]').click();
    await addScalarQuote('domain', 'industrial drive', 'Sec 1');
    await page.locator('[data-field-id="topology"] button[data-code="EDGE_ONLY"]').click();
    await addScalarQuote('topology', 'runs on edge MCU', 'Sec 3');
    await page.locator('[data-field-id="power_source"] button[data-code="MAINS"]').click();
    await addScalarQuote('power_source', 'bench supply', 'Sec 3');
    await page.locator('[data-field-id="test_setting"] button[data-code="LAB"]').click();
    await addScalarQuote('test_setting', 'lab bench rig', 'Sec 4');
    await page.locator('[data-field-id="physical_twin_type"] button[data-code="PARTLY_EMULATED"]').click();
    await addScalarQuote('physical_twin_type', 'real motor with load emulator', 'Sec 4');
    await page.locator('[data-field-id="optimisation"] button[data-code="NONE"]').click();
    await addScalarQuote('optimisation', 'standard float32 model', 'Sec 3');
    await page.locator('[data-field-id="actuation"] button[data-code="ADVISORY"]').click();
    await addScalarQuote('actuation', 'monitoring only', 'Sec 3');
    await page.locator('[data-field-id="control_paradigm"] button[data-code="NA"]').click();
    await page.locator('[data-field-id="data_model"] button[data-code="NR"]').click();
    await page.locator('[data-field-id="barriers"] button[data-code="NR"]').click();

    // hardware_units: H1 (STM32, 2 quotes) and H2 (Opal-RT)
    const hwCard = page.getByTestId('coding-item-list-card-hardware_units');
    await hwCard.getByRole('button', { name: 'Add row' }).click();
    await hwCard.getByLabel('Model (verbatim) row 1').fill('STM32H743ZI');
    await hwCard.getByLabel('Spec (verbatim) row 1').fill('Cortex-M7 480 MHz');
    await hwCard.getByLabel('Cost (verbatim) row 1').fill('USD 18');
    await hwCard.getByLabel('Tier row 1').selectOption('MCU');
    await hwCard.getByLabel('Role row 1').selectOption('TWIN_HOST');
    await hwCard.getByRole('button', { name: 'Add quote for hardware_units row 1' }).click();
    await hwCard.getByLabel('Quote 1 for hardware_units row 1').fill('STM32H743ZI MCU');
    await hwCard.getByLabel('Quote location 1 for hardware_units row 1').fill('Sec 3');
    await hwCard.getByRole('button', { name: 'Add quote for hardware_units row 1' }).click();
    await hwCard.getByLabel('Quote 2 for hardware_units row 1').fill('Cortex-M7 at 480 MHz');
    await hwCard.getByLabel('Quote location 2 for hardware_units row 1').fill('Table 1');

    await hwCard.getByRole('button', { name: 'Add row' }).click();
    await hwCard.getByLabel('Model (verbatim) row 2').fill('Opal-RT OP5600');
    await hwCard.getByLabel('Tier row 2').selectOption('RT_SIM');
    await hwCard.getByLabel('Role row 2').selectOption('PLANT_EMULATOR');
    await hwCard.getByRole('button', { name: 'Add quote for hardware_units row 2' }).click();
    await hwCard.getByLabel('Quote 1 for hardware_units row 2').fill('Opal-RT plant emulator');
    await hwCard.getByLabel('Quote location 1 for hardware_units row 2').fill('Sec 3');

    // runtime_measurements: row 1 LAT_STEP on H1 (R), row 2 chart-only MEM_RAM (M)
    const rtCard = page.getByTestId('coding-item-list-card-runtime_measurements');
    await rtCard.getByRole('button', { name: 'Add row' }).click();
    await rtCard.getByLabel('Dimension row 1').selectOption('LATENCY');
    await rtCard.getByLabel('Metric Type row 1').selectOption('LAT_STEP');
    await rtCard.getByLabel('Metric (verbatim) row 1').fill('step latency');
    await rtCard.getByLabel('Value row 1').fill('124.6');
    await rtCard.getByLabel('Unit row 1').fill('us');
    await rtCard.getByLabel('Statistic row 1').selectOption('MAX');
    await rtCard.getByLabel('Scope row 1').selectOption('DEVICE');
    await rtCard.getByLabel('Measured On row 1').selectOption('TARGET');
    await rtCard.getByLabel('Phase row 1').selectOption('RUNTIME');
    await rtCard.getByLabel('Device Ref row 1').selectOption('H1');
    await rtCard.getByLabel('Configuration row 1').fill('final');
    await rtCard.getByLabel('Deployed row 1').selectOption('true');
    await rtCard.getByLabel('Location row 1').fill('Sec 5');
    await rtCard.getByRole('button', { name: 'Add quote for runtime_measurements row 1' }).click();
    await rtCard.getByLabel('Quote 1 for runtime_measurements row 1').fill('Latency step was 124.6 us');
    await rtCard.getByLabel('Quote location 1 for runtime_measurements row 1').fill('Sec 5');
    await rtCard.getByRole('button', { name: 'Add quote for runtime_measurements row 1' }).click();
    await rtCard.getByLabel('Quote 2 for runtime_measurements row 1').fill('measured on STM32H743ZI');
    await rtCard.getByLabel('Quote location 2 for runtime_measurements row 1').fill('Sec 5');

    await rtCard.getByRole('button', { name: 'Add row' }).click();
    await rtCard.getByLabel('Dimension row 2').selectOption('MEMORY');
    await rtCard.getByLabel('Metric Type row 2').selectOption('MEM_RAM');
    await rtCard.getByLabel('Metric (verbatim) row 2').fill('read from figure only');
    await rtCard.getByLabel('Unit row 2').fill('KB');
    await rtCard.getByLabel('Statistic row 2').selectOption('NOT_STATED');
    await rtCard.getByLabel('Scope row 2').selectOption('DEVICE');
    await rtCard.getByLabel('Measured On row 2').selectOption('TARGET');
    await rtCard.getByLabel('Phase row 2').selectOption('RUNTIME');
    await rtCard.getByLabel('Device Ref row 2').selectOption('H1');
    await rtCard.getByLabel('Deployed row 2').selectOption('false');
    await rtCard.getByLabel('Location row 2').fill('Fig 4');
    await rtCard.getByRole('button', { name: 'Add quote for runtime_measurements row 2' }).click();
    await rtCard.getByLabel('Quote 1 for runtime_measurements row 2').fill('RAM plot shown');
    await rtCard.getByLabel('Quote location 1 for runtime_measurements row 2').fill('Fig 4');

    // Verify 6 dimensions in R/M/N strip (no SIZE_MASS)
    await expect(rtCard.locator('[data-dimension-status="LATENCY:R"]')).toBeVisible();
    await expect(rtCard.locator('[data-dimension-status="MEMORY:M"]')).toBeVisible();
    await expect(rtCard.locator('[data-dimension-status="SIZE_MASS:N"]')).toHaveCount(0);

    // physical_footprint
    const fpCard = page.getByTestId('coding-item-list-card-physical_footprint');
    await fpCard.getByRole('button', { name: 'Add row' }).click();
    await fpCard.getByLabel('Kind row 1').selectOption('SIZE');
    await fpCard.getByLabel('Value row 1').fill('90x50');
    await fpCard.getByLabel('Unit row 1').fill('mm');
    await fpCard.getByLabel('Device Ref row 1').selectOption('H1');
    await fpCard.getByLabel('Location row 1').fill('Sec 3');
    await fpCard.getByRole('button', { name: 'Add quote for physical_footprint row 1' }).click();
    await fpCard.getByLabel('Quote 1 for physical_footprint row 1').fill('board 90x50 mm');
    await fpCard.getByLabel('Quote location 1 for physical_footprint row 1').fill('Sec 3');

    // resource_budget
    const rbCard = page.getByTestId('coding-item-list-card-resource_budget');
    await rbCard.getByRole('button', { name: 'Add row' }).click();
    await rbCard.getByLabel('Resource row 1').fill('SRAM');
    await rbCard.getByLabel('Limit Value row 1').fill('512');
    await rbCard.getByLabel('Unit row 1').fill('KB');
    await rbCard.getByRole('button', { name: 'Add quote for resource_budget row 1' }).click();
    await rbCard.getByLabel('Quote 1 for resource_budget row 1').fill('512 KB SRAM limit');
    await rbCard.getByLabel('Quote location 1 for resource_budget row 1').fill('Sec 3');

    // trial_duration
    const tdCard = page.locator('[data-field-id="trial_duration"]');
    await tdCard.getByLabel('trial_duration value').fill('2');
    await tdCard.getByLabel('trial_duration unit').fill('h');
    await tdCard.getByLabel('trial_duration location').fill('Sec 5');
    await tdCard.getByRole('button', { name: 'Add quote for trial_duration' }).click();
    await tdCard.getByLabel('Quote 1 for trial_duration').fill('ran for 2 hours');
    await tdCard.getByLabel('Quote location 1 for trial_duration').fill('Sec 5');

    // models
    const modCard = page.getByTestId('coding-item-list-card-models');
    await modCard.getByRole('button', { name: 'Add row' }).click();
    await modCard.getByLabel('Name (verbatim) row 1').fill('Observer');
    await modCard.getByLabel('Family row 1').selectOption('ESTIMATOR');
    await modCard.getByLabel('Function row 1').selectOption('DIAGNOSIS');
    await modCard.getByLabel('Role row 1').selectOption('DEPLOYED');
    await modCard.getByLabel('Host row 1').selectOption('EDGE');
    await modCard.getByLabel('Device Ref row 1').selectOption('H1');
    await modCard.getByLabel('Model Update row 1').selectOption('STATIC');
    await modCard.getByLabel('Accuracy Reporting row 1').selectOption('ON_TARGET');
    await modCard.getByLabel('Accuracy Metric (verbatim) row 1').fill('Rmse 0.05');
    await modCard.getByLabel('Asset Nature row 1').selectOption('PHYSICAL');
    await modCard.getByRole('button', { name: 'Add quote for models row 1' }).click();
    await modCard.getByLabel('Quote 1 for models row 1').fill('Observer Rmse 0.05 on STM32');
    await modCard.getByLabel('Quote location 1 for models row 1').fill('Sec 5');

    // protocols
    const protCard = page.getByTestId('coding-item-list-card-protocols');
    await protCard.getByRole('button', { name: 'Add row' }).click();
    await protCard.getByLabel('Name (verbatim) row 1').fill('CANopen FD');
    await protCard.getByLabel('Layer row 1').selectOption('LINK');
    await protCard.getByRole('button', { name: 'Add quote for protocols row 1' }).click();
    await protCard.getByLabel('Quote 1 for protocols row 1').fill('CANopen FD bus');
    await protCard.getByLabel('Quote location 1 for protocols row 1').fill('Sec 3');

    // 4. Save Human Review, reload, and verify persistence
    await page.getByRole('button', { name: /Save Human Review/i }).click();
    await expect(page.getByText(/Human review saved successfully/i)).toBeVisible();
    await expect(page.getByText('Human (researcher)')).toBeVisible();

    await page.reload();
    await expect(page.getByText('Human (researcher)')).toBeVisible();
    await expect(rtCard.getByLabel('Device Ref row 1')).toHaveValue('H1');
    await expect(rtCard.getByLabel('Metric Type row 1')).toHaveValue('LAT_STEP');

    // 5. Run Stage 4 AI and verify agreement export includes all 2.3.0 fields
    await runStage4ViaRunsDrawer(page);
    const agrRes = await page.request.get(`/api/projects/${activeProjId}/coding/export?type=agreement`);
    expect(agrRes.ok()).toBe(true);
    const agrCsv = await agrRes.text();
    expect(agrCsv).toContain('"physical_footprint"');
    expect(agrCsv).toContain('"status_LATENCY"');
    expect(agrCsv).toContain('"lowest_edge_twin_tier"');

    // 6. Screenshots in light & dark theme
    await captureAndVerifyScreen(page, 'coding', 'm5-34-blind-coding-230.spec.ts');
  });
});
