import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';
import { createSimpleTestPdf } from '../src/application/__tests__/fixtures/m4-pdf-fixtures';

test.describe('Milestone M5.6 E2E — Snowballing & Other Methods (C12)', () => {
  test('Restricts seeds strictly to Stage 2 confirmed includes, imports Iteration 1 backward/forward citations, screens new records, recovers benchmark, and reconciles PRISMA', async ({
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

    // 1. Create a fresh project for M5.6
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.6 Snowballing E2E Study');
    await page
      .getByLabel('Description (optional)')
      .fill('Acceptance test for Stage 2 seed restriction, Iteration 1 snowballing, and PRISMA reconciliation');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(
      page.getByRole('table').getByText('M5.6 Snowballing E2E Study')
    ).toBeVisible();

    // 2. Load and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();

    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Import 2 database search records
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('2');
    await page
      .getByLabel('Boolean Search String')
      .fill('TITLE-ABS-KEY("edge digital twin")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const dbRows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Smith, J.","Seed Paper One: Edge digital twin deployment",2026,"IEEE Trans. Ind. Inf.","10.1109/SEED.2026.001","First included seed paper for reference list chasing on STM32 microcontrollers.","digital twin","edge","Article","2-s2.0-m56-1","25"',
      '"Existing, E.","Pre-existing database search paper on sensor networks",2025,"IEEE IoT J.","10.1109/EXISTING.2025.099","A pre-existing paper in project records to test duplicate matching.","sensors","iot","Article","2-s2.0-m56-2","5"',
    ];

    await page.getByLabel('Import File Name').fill('scopus-seeds.csv');
    await page.getByLabel('Raw File Content').fill(dbRows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(
      page.getByText(/Imported 2 row\(s\) \(2 new canonical record\(s\)\)/)
    ).toBeVisible();

    // 4. Verify Snowballing screen shows 0 seeds before Stage 2 confirmation (no fallback)
    await page.getByRole('link', { name: 'Snowballing' }).click();
    await expect(
      page.getByRole('heading', { name: /Snowballing & Other Methods/i, level: 1 })
    ).toBeVisible();
    await expect(page.getByText('0 seed studies')).toBeVisible();
    await expect(
      page.getByText(/No confirmed Stage 2 included seed studies found yet/i)
    ).toBeVisible();

    // 5. Screen database records through Stage 1 & Stage 2 so Seed Paper One becomes a confirmed Stage 2 include
    const activeProjId = await page.evaluate(() => localStorage.getItem('slr.activeProjectId'));
    const revRes = await page.request.get(`/api/projects/${activeProjId}/review?stage=STAGE_1&filter=UNSCREENED`);
    const revWb = (await revRes.json()) as {
      items: Array<{ record: { id: string; title: string } }>;
    };
    const seedRec = revWb.items.find((i) => i.record.title.includes('Seed Paper One'))!.record;
    const existingRec = revWb.items.find((i) => i.record.title.includes('Pre-existing database'))!.record;

    // Stage 1: Include Seed Paper One, Exclude Pre-existing DB paper
    await page.request.post(`/api/projects/${activeProjId}/review`, {
      data: {
        action: 'record_decision',
        stage: 'STAGE_1',
        recordId: seedRec.id,
        decision: 'INCLUDE',
        exclusionCodes: [],
        mode: 'STANDARD',
        rationale: 'Relevant edge digital twin study',
      },
    });
    await page.request.post(`/api/projects/${activeProjId}/review`, {
      data: {
        action: 'record_decision',
        stage: 'STAGE_1',
        recordId: existingRec.id,
        decision: 'EXCLUDE',
        exclusionCodes: ['EC-1'],
        mode: 'STANDARD',
        rationale: 'Sensor network only',
      },
    });

    // Attach PDF for Seed Paper One and confirm Stage 2 INCLUDE
    const seedPdf = await createSimpleTestPdf(
      'Seed Paper One: Edge digital twin deployment',
      'First included seed paper for reference list chasing on STM32 microcontrollers. DOI: 10.1109/SEED.2026.001.'
    );
    await page.request.post(`/api/projects/${activeProjId}/fulltexts`, {
      data: {
        action: 'attach_manual',
        recordId: seedRec.id,
        fileName: 'seed-paper-one.pdf',
        rawContent: `data:application/pdf;base64,${seedPdf.toString('base64')}`,
      },
    });
    await page.request.post(`/api/projects/${activeProjId}/review`, {
      data: {
        action: 'record_decision',
        stage: 'STAGE_2',
        recordId: seedRec.id,
        decision: 'INCLUDE',
        exclusionCodes: [],
        mode: 'STANDARD',
        rationale: 'Confirmed Stage 2 included seed study',
      },
    });

    // 6. Reload Snowballing and verify strictly Seed Paper One appears as a seed
    await page.reload();
    await expect(page.getByText('1 seed study')).toBeVisible();
    await expect(page.getByRole('button', { name: /Seed Paper One/i })).toBeVisible();
    await expect(page.getByText(/Pre-existing database search paper/i)).toHaveCount(0);
    await expect(page.getByText('Open (Seeds arrive over time)')).toBeVisible();

    // 7. Backward Chasing on Seed Paper One (1 new study, 1 missing benchmark study, 1 DB duplicate, 1 intra-file duplicate)
    await page.getByRole('button', { name: /Seed Paper One/i }).click();
    const backwardCsv = [
      'Authors,Title,Year,Source title,DOI',
      '"Taylor, R.","Novel TinyML Engine for Edge Microcontrollers",2024,"IEEE Micro","10.1109/TINYML.2024.01"',
      '"Zhou, L.","A Federated Digital Twin Framework for UAVs-Based Mobile Scenarios",2024,"IEEE TMC","10.1109/TMC.2023.3335386"',
      '"Existing, E.","Pre-existing database search paper on sensor networks",2025,"IEEE IoT J.","10.1109/EXISTING.2025.099"',
      '"Taylor, R.","Novel TinyML Engine for Edge Microcontrollers",2024,"IEEE Micro","10.1109/TINYML.2024.01"',
    ].join('\n');

    await page.getByLabel(/Or Paste Citations/i).fill(backwardCsv);
    await page.getByLabel(/Provenance & Iteration Notes/i).fill('Backward references for Seed 1');
    await page.getByRole('button', { name: 'Import Citations' }).click();

    await expect(
      page.getByText(/Import completed: 4 citations processed/i)
    ).toBeVisible();

    // 8. Forward Chasing on Seed Paper One (remains in Iteration 1)
    await page.getByRole('radio', { name: /Forward/i }).check();
    const forwardCsv = [
      'Authors,Title,Year,Source title,DOI',
      '"Zhao, L.","Citing Study on Agricultural Digital Twins",2026,"Smart Agric.","10.1016/ZHAO.2026.01"',
      '"Taylor, R.","Novel TinyML Engine for Edge Microcontrollers",2024,"IEEE Micro","10.1109/TINYML.2024.01"',
    ].join('\n');

    await page.getByLabel(/Or Paste Citations/i).fill(forwardCsv);
    await page.getByLabel(/Provenance & Iteration Notes/i).fill('Forward citations for Seed 1');
    await page.getByRole('button', { name: 'Import Citations' }).click();

    await expect(
      page.getByText(/Import completed: 2 citations processed/i)
    ).toBeVisible();

    // Seed Paper One now has both backward & forward imports -> Chased
    await expect(page.getByRole('button', { name: 'Chased (1)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Seeds Not Yet Chased (0)' })).toBeVisible();

    // Close Iteration 1 explicitly
    await page.getByRole('button', { name: 'Close Iteration 1' }).click();
    await expect(page.getByText('Closed', { exact: true })).toBeVisible();

    await captureAndVerifyScreen(page, 'M5.6-snowballing', 'm5-6-snowballing.spec.ts');

    // 9. Screen the 3 newly discovered snowball records through Stage 1 & Stage 2
    const s1UnscreenedRes = await page.request.get(
      `/api/projects/${activeProjId}/review?stage=STAGE_1&filter=UNSCREENED`
    );
    const s1Unscreened = (await s1UnscreenedRes.json()) as {
      items: Array<{ record: { id: string; title: string } }>;
    };
    expect(s1Unscreened.items).toHaveLength(3);

    for (const item of s1Unscreened.items) {
      const isInclude = item.record.title.includes('A Federated Digital Twin Framework');
      await page.request.post(`/api/projects/${activeProjId}/review`, {
        data: {
          action: 'record_decision',
          stage: 'STAGE_1',
          recordId: item.record.id,
          decision: isInclude ? 'INCLUDE' : 'EXCLUDE',
          exclusionCodes: isInclude ? [] : ['EC-1'],
          mode: 'STANDARD',
          rationale: isInclude ? 'Include snowball benchmark study' : 'Exclude snowball study',
        },
      });
      if (isInclude) {
        const sbPdf = await createSimpleTestPdf(
          item.record.title,
          `${item.record.title} full text content on UAV digital twins. DOI: 10.1109/TMC.2023.3335386.`
        );
        await page.request.post(`/api/projects/${activeProjId}/fulltexts`, {
          data: {
            action: 'attach_manual',
            recordId: item.record.id,
            fileName: 'snowball-included.pdf',
            rawContent: `data:application/pdf;base64,${sbPdf.toString('base64')}`,
          },
        });
        await page.request.post(`/api/projects/${activeProjId}/review`, {
          data: {
            action: 'record_decision',
            stage: 'STAGE_2',
            recordId: item.record.id,
            decision: 'INCLUDE',
            exclusionCodes: [],
            mode: 'STANDARD',
            rationale: 'Confirmed Stage 2 snowball inclusion',
          },
        });
      }
    }

    // 10. Verify Validation benchmark recall shows "plus citation chasing (1 recovered)"
    await page.getByRole('link', { name: /Validation/ }).click();
    await page.getByRole('button', { name: 'Agreement & Benchmark Recall' }).click();
    await expect(page.getByText(/plus citation chasing \(1 recovered\)/i)).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('Citation Chasing', { exact: true })).toBeVisible();

    // 11. Verify PRISMA 2020 Reconciliation is Consistent (diff = 0) on Reports & Export
    await page.getByRole('link', { name: 'Reports & Export' }).click();
    await expect(
      page.getByText('PRISMA 2020 Reconciliation: Consistent', { exact: true })
    ).toBeVisible({ timeout: 30000 });
  });
});
