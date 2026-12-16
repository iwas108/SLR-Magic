import { expect, test } from '@playwright/test';
import path from 'node:path';
import { createSimpleTestPdf } from '../src/application/__tests__/fixtures/m4-pdf-fixtures';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';
import { runStage4ViaRunsDrawer } from './helpers/stage4-run-helper';

test.describe('M5.45a supersede independent core sample (D38) & Stage 4 blindness guard', () => {
  test('supersedes active sample as D38 audit trail, locks snowball pool in Coding & Runs, and renders archived CSVs', async ({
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

    // 1. Create project & freeze protocol with codebook v2.3.0
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.45a D38 Blind Guard E2E');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.45a D38 Blind Guard E2E')).toBeVisible();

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

    const projectId = await page.evaluate(() => localStorage.getItem('slr.activeProjectId'));
    expect(projectId).toBeTruthy();

    // 2. Seed one DB-arm paper (S1) and one Snowball paper (BACKWARD_CITATION) with confirmed PDFs and Stage 1+2 Includes
    const dbCreateRes = await page.request.post(`/api/projects/${projectId}/identification`, {
      data: {
        action: 'create_manual_record',
        searchArm: 'S1',
        title: 'DB Arm Visible Study',
        authors: 'Alpha, A.',
        year: '2026',
        abstract: 'Edge digital twin running on STM32H743ZI with latency 124.6 us.',
      },
    });
    expect(dbCreateRes.ok()).toBe(true);
    const dbRecordId = ((await dbCreateRes.json()) as { recordId: string }).recordId;

    const sbCreateRes = await page.request.post(`/api/projects/${projectId}/identification`, {
      data: {
        action: 'create_manual_record',
        searchArm: 'BACKWARD_CITATION',
        title: 'Snowball Pool Locked Study',
        authors: 'Beta, B.',
        year: '2026',
        abstract: 'Edge digital twin running on Jetson Orin with latency 5 ms.',
      },
    });
    expect(sbCreateRes.ok()).toBe(true);
    const sbRecordId = ((await sbCreateRes.json()) as { recordId: string }).recordId;

    for (const recId of [dbRecordId, sbRecordId]) {
      for (const stage of ['STAGE_1', 'STAGE_2'] as const) {
        const decRes = await page.request.post(`/api/projects/${projectId}/review`, {
          data: { action: 'record_decision', recordId: recId, stage, decision: 'INCLUDE', exclusionCodes: [] },
        });
        expect(decRes.ok()).toBe(true);
      }
    }

    const pdfBytes = await createSimpleTestPdf(
      'Digital Twin Study',
      'Measured latency 124.6 us on embedded edge controller.',
      '10.1109/E2E.2026.545'
    );
    const rawPdfData = `data:application/pdf;base64,${pdfBytes.toString('base64')}`;

    for (const [idx, recId] of [dbRecordId, sbRecordId].entries()) {
      const attachRes = await page.request.post(`/api/projects/${projectId}/fulltexts`, {
        data: { action: 'attach_manual', recordId: recId, fileName: `paper-${idx + 1}.pdf`, rawContent: rawPdfData },
      });
      expect(attachRes.ok()).toBe(true);
    }
    const ftData = (await (await page.request.get(`/api/projects/${projectId}/fulltexts`)).json()) as {
      items?: Array<{ recordId: string; retrieval?: { activeFile?: { id: string } } }>;
    };
    let confirmedCount = 0;
    for (const item of ftData.items ?? []) {
      const fileId = item.retrieval?.activeFile?.id;
      if (fileId) {
        const decFileRes = await page.request.post(`/api/projects/${projectId}/fulltexts`, {
          data: { action: 'decide_file', fileId, decision: 'CONFIRM' },
        });
        expect(decFileRes.ok()).toBe(true);
        confirmedCount += 1;
      }
    }
    expect(confirmedCount).toBe(2);

    // 3. Navigate to Coding and run Stage 4 via Runs drawer (MOCK provider creates valid AI codings on/after 2026-11-27)
    await page.getByRole('link', { name: 'Coding', exact: true }).click();
    await runStage4ViaRunsDrawer(page, { targetScope: 'ALL_CANONICAL' });

    // 4. Draw an initial active independent core sample (excluding sbRecordId so dbRecordId is drawn) and save blind coding
    const drawRes = await page.request.post(`/api/projects/${projectId}/validation`, {
      data: {
        action: 'draw_independent_core_sample',
        seed: 'stage4-independent-core',
        targetSize: 1,
        excludedRecordIds: [sbRecordId],
      },
    });
    expect(drawRes.ok()).toBe(true);
    const drawnSampleId = ((await drawRes.json()) as { sample: { id: string } }).sample.id;

    const saveBlindRes = await page.request.post(`/api/projects/${projectId}/coding`, {
      data: {
        action: 'review',
        recordId: dbRecordId,
        reviewerId: 'researcher',
        codingRole: 'BLIND_CORE_CHECK',
        payload: {
          evidence: [],
          fields: {
            topology: { codes: ['EDGE_ONLY'], evidence_ids: [] },
            test_setting: { codes: ['LAB'], evidence_ids: [] },
            physical_twin_type: { codes: ['REAL'], evidence_ids: [] },
            hardware_units: {
              status: 'CODED',
              items: [{ unit_id: 'u1', model_verbatim: 'STM32', role: 'TWIN_HOST', tier: 'MCU', evidence_ids: [] }],
            },
            runtime_measurements: {
              status: 'CODED',
              items: [{ dimension: 'LATENCY', metric_type: 'LAT_STEP', metric_verbatim: 'step', value: '10', unit: 'us', measured_on: 'TARGET', phase: 'RUNTIME', scope: 'EDGE_LOOP', device_ref: 'u1', location: 'Sec 1', evidence_ids: [] }],
            },
          },
        },
      },
    });
    expect(saveBlindRes.ok()).toBe(true);

    // 5. Open Validation -> Coding Check, supersede active sample for D38, verify archived section, CSVs & banner
    await page.getByRole('link', { name: 'Validation', exact: true }).click();
    await page.getByRole('button', { name: 'Coding Check', exact: true }).click();
    await expect(page.getByTestId('supersede-independent-core-btn')).toBeVisible();
    await page.getByTestId('supersede-independent-core-btn').click();
    await expect(page.getByTestId('supersede-independent-core-form')).toBeVisible();
    await page.getByTestId('confirm-supersede-independent-core-btn').click();

    await expect(page.getByTestId('superseded-independent-core-section')).toBeVisible();
    await expect(page.getByTestId(`superseded-badge-${drawnSampleId}`)).toContainText('Superseded (D38)');
    await expect(page.getByTestId('pre-draw-blind-lock-banner')).toBeVisible();
    await expect(page.getByTestId('pre-draw-blind-lock-banner')).toContainText('1');
    await expect(page.getByTestId('d38-readiness-panel')).toBeVisible();
    await expect(page.getByTestId('d38-readiness-eligible')).toContainText('1');
    await expect(page.getByTestId('d38-pool-count')).toContainText('D38 eligible pool (other-methods arm): 1');
    await expect(page.getByText(/Eligible non-pilot pool/i)).toHaveCount(0);
    await expect(page.getByTestId('independent-core-seed-input')).toHaveValue('stage4-independent-core-snowball');
    await expect(page.getByTestId('d38-pool-too-small-notice')).toContainText('1 available');
    await expect(page.getByTestId('draw-independent-core-btn')).toBeDisabled();

    const archDetailRes = await page.request.get(
      `/api/projects/${projectId}/validation?independentCoreAgreement=detail&sampleId=${encodeURIComponent(drawnSampleId)}`
    );
    expect(archDetailRes.ok()).toBe(true);
    expect(archDetailRes.headers()['content-disposition']).toContain('stage4_independent_core_superseded_d38_agreement.csv');
    const archDetailCsv = await archDetailRes.text();
    expect(archDetailCsv).toContain('SUPERSEDED');
    expect(archDetailCsv).toContain('D38');

    const archSummaryRes = await page.request.get(
      `/api/projects/${projectId}/validation?independentCoreAgreement=summary&sampleId=${encodeURIComponent(drawnSampleId)}`
    );
    expect(archSummaryRes.ok()).toBe(true);
    expect(archSummaryRes.headers()['content-disposition']).toContain('stage4_independent_core_superseded_d38_summary.csv');

    await captureAndVerifyScreen(page, 'validation-m5-45a', 'm5-45a-independent-core-d38.spec.ts');

    // 6. Coding screen shows blind-lock shield for Snowball paper and normal AI coding for DB paper
    await page.getByRole('link', { name: 'Coding', exact: true }).click();
    const queueList = page.getByRole('region', { name: 'Coding queue paper list' });
    await queueList.getByRole('button', { name: /Snowball Pool Locked Study/ }).click();
    await expect(page.getByTestId('coding-blind-lock-shield')).toBeVisible();
    await captureAndVerifyScreen(page, 'coding-m5-45a-shield', 'm5-45a-independent-core-d38.spec.ts');

    await queueList.getByRole('button', { name: /DB Arm Visible Study/ }).click();
    await expect(page.getByRole('heading', { name: 'Stage 4 Data Extraction' })).toBeVisible();
    await expect(page.getByTestId('coding-blind-lock-shield')).toHaveCount(0);

    // 7. Runs screen shows Blind locked badge & call detail shield while keeping telemetry accessible
    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    const openMonitor = page.getByRole('button', { name: 'Open Batch Monitor' });
    await expect(openMonitor).toBeVisible({ timeout: 15000 });
    await openMonitor.click();
    await expect(page.getByTestId(`run-feed-blind-locked-${sbRecordId}`)).toBeVisible({ timeout: 15000 });
    await page.getByTestId(`run-record-row-${sbRecordId}`).click();
    await expect(page.getByTestId('run-call-detail-drawer')).toBeVisible();
    await expect(page.getByTestId('call-detail-blind-shield')).toBeVisible();
    await page.getByTestId('call-detail-tab-json').click();
    await expect(page.getByTestId('call-detail-blind-shield')).toBeVisible();
    await page.getByTestId('call-detail-tab-settings').click();
    await expect(page.getByTestId('call-detail-blind-shield')).toHaveCount(0);
    await page.getByTestId('call-detail-close-btn').click();
  });
});
