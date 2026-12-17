import { test, expect } from '@playwright/test';
import { attachPageErrorListeners, captureScreenshot } from './helpers/screenshot-helper';
import {
  downgradeProtocolsToScheme1,
  resolveE2eDbPath,
  resolveE2ePdfRoot,
  seedM529Stage1And2Eligibility,
} from './helpers/m5-29-seed';

const SPEC_NAME = 'm5-29-stage4-new-run.spec.ts';

async function apiJson<T>(res: { ok: () => boolean; status: () => number; json: () => Promise<unknown> }): Promise<T> {
  if (!res.ok()) {
    throw new Error(`HTTP ${res.status()}: ${JSON.stringify(await res.json())}`);
  }
  return (await res.json()) as T;
}

test.describe('M5.29 — Cross-Scheme Lineage, Stage 4 New Run Drawer & Coding Queue', () => {
  test('resolves scheme-1->2 lineage, runs Stage 4 pilot from Coding -> /runs drawer with 65,536+stream, preserves blind human coding', async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(180000);
    attachPageErrorListeners(page);
    const dbPath = resolveE2eDbPath(testInfo.project.use.baseURL);
    const pdfRoot = resolveE2ePdfRoot(testInfo.project.use.baseURL);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const projectName = `M5.29 Stage 4 Flow ${Date.now()}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();

    const projectId = await page.evaluate(() => localStorage.getItem('slr.activeProjectId'));
    if (!projectId) throw new Error('Missing activeProjectId');

    // Seed v1.0.0 -> v1.1.0 -> v1.2.0 -> v1.3.0 (own S3) -> v1.4.0 (scheme 1), then v1.4.1 (scheme 2 own S4) & v1.5.0 (own S2, inherited S4)
    const v100Draft = (await apiJson<{ version: { id: string } }>(
      await request.post(`/api/projects/${projectId}/protocols`, { data: { action: 'seed_from_docs' } })
    )).version;
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v100Draft.id}`, { data: { action: 'freeze' } }));

    const v110 = (await apiJson<{ version: { id: string } }>(
      await request.post(`/api/projects/${projectId}/protocols`, { data: { action: 'amend_draft', source: 'parent', parentVersionId: v100Draft.id, bumpKind: 'minor', changeNote: 'v1.1.0' } })
    )).version;
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v110.id}`, { data: { action: 'freeze' } }));

    const v120 = (await apiJson<{ version: { id: string } }>(
      await request.post(`/api/projects/${projectId}/protocols`, { data: { action: 'amend_draft', source: 'parent', parentVersionId: v110.id, bumpKind: 'minor', changeNote: 'v1.2.0' } })
    )).version;
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v120.id}`, { data: { action: 'freeze' } }));

    const v130 = (await apiJson<{ version: { id: string; prompts: Record<string, { systemPrompt: string; userPrompt: string }> } }>(
      await request.post(`/api/projects/${projectId}/protocols`, { data: { action: 'amend_draft', source: 'parent', parentVersionId: v120.id, bumpKind: 'minor', changeNote: 'v1.3.0 S3 prompt' } })
    )).version;
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v130.id}`, {
      data: { action: 'update_draft', prompts: { ...v130.prompts, stage3: { ...v130.prompts.stage3!, userPrompt: `${v130.prompts.stage3!.userPrompt}\n# m529 s3` } } },
    }));
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v130.id}`, { data: { action: 'freeze' } }));

    const v140 = (await apiJson<{ version: { id: string; prompts: Record<string, { systemPrompt: string; userPrompt: string }> } }>(
      await request.post(`/api/projects/${projectId}/protocols`, { data: { action: 'amend_draft', source: 'parent', parentVersionId: v130.id, bumpKind: 'minor', changeNote: 'v1.4.0 S1+S2 prompt' } })
    )).version;
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v140.id}`, {
      data: {
        action: 'update_draft',
        prompts: {
          ...v140.prompts,
          stage1: { ...v140.prompts.stage1!, userPrompt: `${v140.prompts.stage1!.userPrompt}\n# v1.4.0` },
          stage2: { ...v140.prompts.stage2!, userPrompt: `${v140.prompts.stage2!.userPrompt}\n# v1.4.0` },
        },
      },
    }));
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v140.id}`, { data: { action: 'freeze' } }));
    downgradeProtocolsToScheme1(dbPath, [v120.id, v130.id, v140.id]);

    const v141 = (await apiJson<{ version: { id: string; prompts: Record<string, { systemPrompt: string; userPrompt: string }> } }>(
      await request.post(`/api/projects/${projectId}/protocols`, { data: { action: 'amend_draft', source: 'parent', parentVersionId: v140.id, bumpKind: 'patch', changeNote: 'v1.4.1 S4 streaming' } })
    )).version;
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v141.id}`, {
      data: { action: 'update_draft', prompts: { ...v141.prompts, stage4: { ...v141.prompts.stage4!, userPrompt: `${v141.prompts.stage4!.userPrompt}\n# v1.4.1` } } },
    }));
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v141.id}`, { data: { action: 'freeze' } }));

    const v150 = (await apiJson<{ version: { id: string; prompts: Record<string, { systemPrompt: string; userPrompt: string }> } }>(
      await request.post(`/api/projects/${projectId}/protocols`, { data: { action: 'amend_draft', source: 'parent', parentVersionId: v141.id, bumpKind: 'minor', changeNote: 'v1.5.0 S3 only (S4 inherited)' } })
    )).version;
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v150.id}`, {
      data: { action: 'update_draft', prompts: { ...v150.prompts, stage3: { ...v150.prompts.stage3!, userPrompt: `${v150.prompts.stage3!.userPrompt}\n# v1.5.0` } } },
    }));
    await apiJson(await request.patch(`/api/projects/${projectId}/protocols/${v150.id}`, { data: { action: 'freeze' } }));

    // Verify cross-scheme lineage on Protocol -> Versions tab (v1.4.1 inherits S1,S2 from v1.4.0, S3 from v1.3.0, owns S4)
    await page.goto(`/?screen=protocol&projectId=${projectId}`);
    await page.getByRole('tab', { name: /^Versions/i }).click();
    const v141Lineage = page.getByTestId('version-lineage-1.4.1');
    await expect(v141Lineage).toContainText('Stage 1: inherited from v1.4.0');
    await expect(v141Lineage).toContainText('Stage 2: inherited from v1.4.0');
    await expect(v141Lineage).toContainText('Stage 3: inherited from v1.3.0');
    await expect(v141Lineage).toContainText('Stage 4: own');

    // Import 3 papers via Searches & Import UI, then mark Stage 1 & Stage 2 eligibility under v1.4.0 and 2 pilot papers
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('3');
    await page.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("digital twin")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvRows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Smith, J.","Edge digital twin deployment on STM32 microcontrollers",2026,"IEEE Trans.","10.1109/TII.2026.901","Edge digital twin on STM32H7.","digital twin","edge","Article","eid-901","5"',
      '"Green, A.","Micro-climate digital replica on ARM Cortex-M",2026,"Comput. Electron. Agric.","10.1016/j.compag.2026.902","Embedded digital twin loop on Cortex-M.","digital twin","agriculture","Article","eid-902","4"',
      '"Fisher, B.","Autonomous pump digital twin control",2026,"Aquacult. Eng.","10.1016/j.aquaeng.2026.903","Twin pump monitoring.","digital twin","control","Article","eid-903","3"',
    ];
    await page.getByLabel('Import File Name').fill('m529-papers.csv');
    await page.getByLabel('Raw File Content').fill(csvRows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 3 row\(s\) \(3 new canonical record\(s\)\)/)).toBeVisible();

    const recordIds = seedM529Stage1And2Eligibility(dbPath, pdfRoot, projectId, v140.id);
    await apiJson(await request.post(`/api/projects/${projectId}/validation/pilot-sample`, {
      data: { recordIds: recordIds.slice(0, 2) },
    }));

    // Part 3: Open Coding workbench, filter PILOT_SAMPLE, save blind human coding before AI exists
    await page.getByRole('link', { name: 'Coding' }).click();
    await expect(page.getByRole('heading', { name: /^Coding$/i, level: 1 })).toBeVisible({ timeout: 30000 });
    const codingFilter = page.getByLabel('Filter status');
    await expect(codingFilter.locator('option[value="PILOT_SAMPLE"]')).toContainText('Pilot sample · 2', { timeout: 45000 });
    await codingFilter.selectOption('PILOT_SAMPLE');
    await expect(page).toHaveURL(/filter=PILOT_SAMPLE/);

    await page.getByRole('button', { name: /Edge digital twin deployment/i }).click();
    const saveBtn = page.getByRole('button', { name: /Save Human Review/i });
    await expect(saveBtn).toBeEnabled({ timeout: 30000 });
    const savePostPromise = page.waitForResponse(
      (res) => res.url().includes(`/api/projects/${projectId}/coding`) && res.request().method() === 'POST',
      { timeout: 45000 }
    );
    await saveBtn.click();
    const savePostRes = await savePostPromise;
    expect(savePostRes.ok()).toBe(true);
    await expect(page.getByText('Human (researcher)')).toBeVisible({ timeout: 30000 });

    // Part 2: Click "Run Stage 4" -> must navigate to /?screen=runs&newRunStage=STAGE_4 without calling coding POST action:'run'
    let legacyRunCalled = false;
    await page.route(`**/api/projects/${projectId}/coding`, async (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postData() ?? '';
        if (body.includes('"action":"run"')) legacyRunCalled = true;
      }
      await route.continue();
    });

    await page.getByRole('button', { name: /^Run Stage 4$/i }).click();
    await expect(page).toHaveURL(/screen=runs.*newRunStage=STAGE_4/, { timeout: 30000 });
    expect(legacyRunCalled).toBe(false);

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 30000 });
    await expect(dialog).toContainText('New Stage 4 Screening Run');
    await expect(dialog.locator('#run-stage-select')).toHaveValue('STAGE_4');

    // Only own Stage 4 versions appear (v1.4.1 yes, v1.5.0 with inherited Stage 4 no!)
    const protocolValues = await dialog.locator('#run-protocol-select option').evaluateAll((opts) =>
      opts.map((o) => (o as HTMLOptionElement).value)
    );
    expect(protocolValues).toContain(v141.id);
    expect(protocolValues).not.toContain(v150.id);

    // Check Stage 3 auto-switch + inherited block across hash schemes -> switches cleanly back to STAGE_4
    await dialog.locator('#run-stage-select').selectOption('STAGE_3');
    await expect(dialog.getByTestId('protocol-auto-switched-notice')).toContainText(/Stage 3 in v1\.4\.1 is inherited from v1\.3\.0/i);
    await dialog.locator('#run-protocol-select').selectOption(v141.id);
    await expect(dialog.getByTestId('preview-inherited-stage-reason')).toContainText(/Stage 3 is inherited from v1\.3\.0/i);
    await dialog.locator('#run-stage-select').selectOption('STAGE_4');
    await expect(dialog).toContainText('New Stage 4 Screening Run');
    await dialog.locator('#run-protocol-select').selectOption(v141.id);

    // Verify GEMINI defaults show 65,536 + stream checked + flex, then run MOCK on STAGE3_4_PILOT
    await dialog.locator('#run-provider-select').selectOption('GEMINI');
    await expect(dialog.locator('#run-max-tokens')).toHaveValue('65536');
    await expect(dialog.locator('#run-stream-checkbox')).toBeChecked();
    await expect(dialog.getByLabel('Service tier')).toHaveValue('flex');

    await dialog.locator('#run-provider-select').selectOption('MOCK');
    await dialog.locator('#run-scope-select').selectOption('STAGE3_4_PILOT');
    await dialog.getByRole('button', { name: /Estimate Cost & Preview/i }).click();
    await expect(dialog).toContainText('Target records (Stage 4)2', { timeout: 45000 });

    const startBtn = dialog.getByRole('button', { name: /Start Stage 4 Run/i });
    await expect(startBtn).toBeEnabled({ timeout: 30000 });
    await startBtn.click();
    await expect(dialog).toBeHidden({ timeout: 30000 });

    const openMonitorBtn = page.getByRole('button', { name: 'Open Batch Monitor' });
    await expect(openMonitorBtn).toBeVisible({ timeout: 30000 });
    await openMonitorBtn.click();
    const strip = page.getByTestId('run-header-strip');
    await expect(strip).toContainText('Stage 4', { timeout: 30000 });
    await expect(strip).toContainText('Completed', { timeout: 60000 });
    await expect(strip).toContainText('65,536 tok');
    await expect(strip).toContainText('Streaming: On (streamed)');

    // Light + dark screenshots of completed Stage 4 Run Dashboard
    await page.evaluate(() => {
      document.querySelectorAll<HTMLElement>('[data-sonner-toast]').forEach((t) => { t.style.display = 'none'; });
    });
    if ((await page.locator('html').getAttribute('data-theme')) === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
    }
    await captureScreenshot(page, 'm5-29-runs-stage4-1440x900-light.png', SPEC_NAME);
    await page.getByRole('button', { name: /Theme:/ }).click();
    await captureScreenshot(page, 'm5-29-runs-stage4-1440x900-dark.png', SPEC_NAME);

    // Return to Coding: blind human coding preserved while second pilot study has AI result
    await page.getByRole('navigation', { name: 'Primary workbench navigation' }).getByRole('link', { name: 'Coding' }).click();
    await expect(page.getByRole('heading', { name: /^Coding$/i, level: 1 })).toBeVisible();
    await page.getByRole('button', { name: /Edge digital twin deployment/i }).click();
    await expect(page.getByText('Human (researcher)')).toBeVisible();
  });
});
