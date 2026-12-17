import { expect, test } from '@playwright/test';
import { seedM552AnatomyData } from './helpers/m5-52-anatomy-seed';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('M5.52b Twin Anatomy Viewer — 3D/2D, Evidence Quotes, Gallery & Cohort Body', () => {
  test('renders coded studies, shows verbatim quote on ring click, switches 2D/Gallery/Cohort, and passes visual/a11y checks', async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('Twin Anatomy Verification');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('Twin Anatomy Verification')).toBeVisible();

    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const addDrawer = page.getByRole('dialog');
    await addDrawer.getByLabel('Source Database').selectOption('Scopus');
    await addDrawer.getByLabel('Search Arm').selectOption('S1');
    await addDrawer.getByLabel('Hits Reported').fill('3');
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("edge digital twin")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const rows = [
      'Authors,Title,Year,Source title,DOI,Abstract',
      '"Alpha, A.","Alpha Greenhouse Edge Twin",2026,"IEEE IoT","10.1000/anat-1","Real greenhouse twin."',
      '"Beta, B.","Beta Fog Energy Mobility Twin",2026,"IEEE Trans","10.1000/anat-2","Fog twin."',
      '"Gamma, G.","Gamma Unreported Twin Study",2026,"Sensors","10.1000/anat-3","Minimal twin."',
    ];
    await page.getByLabel('Import File Name').fill('anatomy-seed.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 3 row\(s\)/)).toBeVisible();

    seedM552AnatomyData(process.env.SLR_DB_PATH || 'data/e2e-test.db', 'Twin Anatomy Verification');

    await page.getByRole('link', { name: 'Twin anatomy' }).click();
    await expect(page.getByRole('heading', { name: 'Twin anatomy', level: 1 })).toBeVisible();
    await expect(page.getByText('3 coded studies')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Physical asset', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sync bridge', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Digital twin', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Top view', exact: true })).toBeVisible();

    // Verify Sort by QA score (high -> low and low -> high)
    const sortSelect = page.getByTestId('anatomy-sort-select');
    await expect(sortSelect).toBeVisible();
    await sortSelect.selectOption('qa_desc');
    const studyItems = page.locator('aside[aria-label="Coded studies list"] button:has-text("Twin")');
    await expect(studyItems.first()).toContainText('Beta Fog Energy Mobility Twin');
    await expect(studyItems.last()).toContainText('Gamma Unreported Twin Study');

    await sortSelect.selectOption('qa_asc');
    await expect(studyItems.first()).toContainText('Gamma Unreported Twin Study');
    await expect(studyItems.last()).toContainText('Beta Fog Energy Mobility Twin');
    await sortSelect.selectOption('default');

    // Verify 3D pan navigation, zoom-reveal component labels, and hover callout (when WebGL is active)
    const panBtn = page.getByTestId('anatomy-pan-mode-btn');
    if (await panBtn.isVisible()) {
      await expect(page.getByTestId('anatomy-3d-nav-pad')).toBeVisible();
      const labelSelect = page.getByTestId('anatomy-label-mode-select');
      const detailLabels = page.locator('[data-testid^="scene-detail-label-"]');

      // Smart (zoom): detail labels appear when zooming in / focusing Digital twin preset
      await page.getByRole('button', { name: 'Digital twin', exact: true }).click();
      await expect(detailLabels.first()).toBeVisible({ timeout: 5000 });

      // All components shows detail labels at overview distance; Off hides all labels
      await page.getByRole('button', { name: 'Reset 3D view' }).click();
      await labelSelect.selectOption('all');
      await expect(detailLabels.first()).toBeVisible({ timeout: 5000 });
      await labelSelect.selectOption('off');
      await expect(detailLabels).toHaveCount(0);
      await labelSelect.selectOption('auto');

      // Pan mode toggle + CAD pan buttons + canvas mouse drag + keyboard Arrow pan + Reset
      await panBtn.click();
      await expect(panBtn).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('button', { name: 'Pan view left' }).click();
      const canvas = page.getByTestId('anatomy-3d-canvas');
      const box = await canvas.boundingBox();
      if (box) {
        const cx = box.x + box.width * 0.5;
        const cy = box.y + box.height * 0.5;
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.mouse.move(cx + 80, cy + 30, { steps: 4 });
        await page.mouse.up();
      }
      await page.getByRole('button', { name: 'Reset 3D view' }).click();
      await page.getByTestId('anatomy-orbit-mode-btn').click();

      // Focus Physical asset preset & sweep pointer across center to verify ThreeHoverCallout raycast picking
      await page.getByRole('button', { name: 'Physical asset', exact: true }).click();
      await page.waitForTimeout(250);
      const box2 = await canvas.boundingBox();
      if (box2) {
        let hoverSeen = false;
        for (const dy of [-0.08, 0, 0.06, 0.12]) {
          for (const dx of [-0.1, 0, 0.1]) {
            await page.mouse.move(box2.x + box2.width * (0.5 + dx), box2.y + box2.height * (0.5 + dy));
            if (await page.getByTestId('anatomy-hover-tooltip').isVisible()) {
              hoverSeen = true;
              break;
            }
          }
          if (hoverSeen) break;
        }
        expect(hoverSeen).toBe(true);
        await expect(page.getByTestId('anatomy-hover-tooltip')).toContainText('Click to inspect evidence');
      }
      await page.getByRole('button', { name: 'Overview', exact: true }).click();

      // Verify toggling Ideal body overlay OFF/ON and switching template v1 <-> v2 cleanly
      const ghostToggle = page.getByLabel('Ideal body overlay');
      await ghostToggle.uncheck();
      await expect(ghostToggle).not.toBeChecked();
      await ghostToggle.check();
      await expect(ghostToggle).toBeChecked();
      const tplSelect = page.getByLabel('Select Anatomy Template');
      const evidenceAside = page.locator('aside[aria-label="Study evidence and completeness"]');
      await tplSelect.selectOption('edge-dt-anatomy.v1.yaml');
      await expect(evidenceAside).toContainText('edge-dt-anatomy.v1.yaml');
      await tplSelect.selectOption('edge-dt-anatomy.v2.yaml');
      await expect(evidenceAside).toContainText('edge-dt-anatomy.v2.yaml');
    }

    // Select Study 1, click lit Latency ring, verify verbatim quote + location
    await page.getByRole('button', { name: /Alpha Greenhouse Edge Twin/ }).click();
    await page.getByTestId('vital-ring-LATENCY').click();
    const detail = page.getByTestId('anatomy-evidence-detail');
    await expect(detail).toContainText('Measured closed-loop cycle time was 12 ms on the Raspberry Pi 4.');
    await expect(detail).toContainText('Section 4.2, Table 3');

    // Click an N ring (Energy) -> verify "Not reported"
    await page.getByTestId('vital-ring-ENERGY').click();
    await expect(detail).toContainText('Not reported in this study.');

    // Switch to 2D diagram fallback and verify table renders
    await page.getByRole('button', { name: '2D diagram' }).click();
    await expect(page.getByTestId('anatomy-2d-table')).toBeVisible();
    await page.getByRole('button', { name: '3D view' }).click();

    // Gallery & Cohort views + Clickable Cohort Cross-Filtering
    await page.getByRole('button', { name: 'Gallery' }).click();
    await expect(page.getByTestId('anatomy-gallery-grid')).toBeVisible();
    await page.getByRole('button', { name: 'Cohort body' }).click();
    await expect(page.getByTestId('anatomy-cohort-view')).toContainText('of 3 studies reported (R)');
    await page.getByTestId('cohort-rmn-LATENCY-R').click();
    await expect(page.getByTestId('anatomy-gallery-grid')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();

    // Return to Study view, test QA Band & Core-Triad quick filters + Provenance Ribbon + Focus in 3D + Compare Diff
    await page.getByRole('button', { name: 'Study view' }).click();
    await page.getByTestId('anatomy-qa-filter').selectOption('LOW');
    await expect(page.locator('aside[aria-label="Coded studies list"] button:has-text("Gamma Unreported Twin Study")')).toBeVisible();
    await page.getByTestId('anatomy-qa-filter').selectOption('ALL');
    await page.getByTestId('anatomy-filter-core-triad').click();
    await expect(page.getByTestId('anatomy-filter-core-triad')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('anatomy-filter-core-triad').click();
    await expect(page.getByTestId('anatomy-filter-core-triad')).toHaveAttribute('aria-pressed', 'false');

    await page.getByRole('button', { name: /Alpha Greenhouse Edge Twin/ }).click();
    await expect(page.getByTestId('anatomy-provenance-ribbon')).toBeVisible();
    await expect(page.getByTestId('anatomy-provenance-ribbon')).toContainText('S0:');
    await expect(page.getByTestId('anatomy-provenance-ribbon')).toContainText('S4:');
    await page.getByTestId('vital-ring-LATENCY').click();
    await expect(detail).toContainText('Section 4.2, Table 3');
    if (await page.getByTestId('anatomy-focus-3d-btn').isVisible()) {
      await page.getByTestId('anatomy-focus-3d-btn').click();
    }

    // 2-Study Side-by-Side Architecture Diff
    await page.getByTestId('anatomy-pin-compare-btn').click();
    await expect(page.getByTestId('anatomy-compare-view')).toBeVisible();
    await expect(page.getByTestId('anatomy-diff-tables')).toBeVisible();
    const leftValBefore = await page.getByTestId('anatomy-diff-left-select').inputValue();
    await page.getByTestId('anatomy-diff-swap-btn').click();
    const rightValAfter = await page.getByTestId('anatomy-diff-right-select').inputValue();
    expect(rightValAfter).toBe(leftValBefore);

    // Return to Study view, select lit Latency ring for screenshots + axe-core checks, then test QA deep-link
    await page.getByRole('button', { name: 'Study view' }).click();
    await page.getByRole('button', { name: /Alpha Greenhouse Edge Twin/ }).click();
    await page.getByTestId('vital-ring-LATENCY').click();
    await expect(detail).toContainText('Section 4.2, Table 3');
    await captureAndVerifyScreen(page, 'anatomy-m552b', 'm5-52b-twin-anatomy.spec.ts');

    await page.getByTestId('anatomy-qa-score-pill').click();
    await expect(page.getByRole('heading', { name: 'Record Journey Inspector', level: 1 })).toBeVisible();
    await expect(page.locator('#journey-proof-stage3')).toBeVisible();
  });
});
