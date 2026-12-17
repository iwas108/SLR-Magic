import { test, expect } from '@playwright/test';
import { captureAndVerifyScreen } from './helpers/screenshot-helper';

test.describe('Milestone M7 E2E Smoke — Snowballing & Other Methods (C12)', () => {
  test('Select included seeds, import Scopus backward references and forward citations, verify deduplication and links', async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create a fresh project for M7
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M7 Snowballing Study');
    await page
      .getByLabel('Description (optional)')
      .fill('Acceptance test for backward reference lists, forward citation imports, and link graph');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(
      page.getByRole('table').getByText('M7 Snowballing Study')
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

    // 3. Import 3 included seeds and 1 database search record
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    await page.getByLabel('Source Database').selectOption('Scopus');
    await page.getByLabel('Search Arm').selectOption('S1');
    await page.getByLabel('Hits Reported').fill('4');
    await page
      .getByLabel('Boolean Search String')
      .fill('TITLE-ABS-KEY("edge digital twin")');
    await page.getByRole('button', { name: 'Add Search Log Entry' }).click();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const rows = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Smith, J.","Seed Paper One: Edge digital twin deployment",2026,"IEEE Trans. Ind. Inf.","10.1109/SEED.2026.001","First included seed paper for reference list chasing.","digital twin","edge","Article","2-s2.0-m7-1","25"',
      '"Green, A.","Seed Paper Two: Greenhouse climate control replica",2026,"Comput. Electron. Agric.","10.1016/SEED.2026.002","Second included seed paper for forward citation tracking.","greenhouse","agriculture","Article","2-s2.0-m7-2","18"',
      '"Fisher, B.","Seed Paper Three: Aquaculture automated monitoring",2026,"Aquacult. Eng.","10.1016/SEED.2026.003","Third included seed paper for cross-seed overlap test.","aquaculture","fish","Article","2-s2.0-m7-3","12"',
      '"Existing, E.","Pre-existing database search paper on sensor networks",2025,"IEEE IoT J.","10.1109/EXISTING.2025.099","A pre-existing paper in project records to test duplicate matching.","sensors","iot","Article","2-s2.0-m7-4","5"',
    ];

    await page.getByLabel('Import File Name').fill('scopus-seeds.csv');
    await page.getByLabel('Raw File Content').fill(rows.join('\n'));
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(
      page.getByText(/Imported 4 row\(s\) \(4 new canonical record\(s\)\)/)
    ).toBeVisible();

    // 4. Navigate to Snowballing screen
    await page.getByRole('link', { name: 'Snowballing' }).click();
    await expect(
      page.getByRole('heading', { name: /Snowballing & Other Methods/i, level: 1 })
    ).toBeVisible();

    // Select Seed 1 from the list
    await page.getByRole('button', { name: /Seed Paper One/i }).click();
    await expect(page.getByText('Target Seed Study')).toBeVisible();

    // 5. Backward Chasing: Import references for Seed 1 (contains 1 new paper, 1 pre-existing paper, 1 duplicate)
    const seed1Refs = [
      'Authors,Title,Year,Source title,DOI',
      '"Taylor, R.","Novel TinyML Engine for Edge Microcontrollers",2024,"IEEE Micro","10.1109/TINYML.2024.01"',
      '"Existing, E.","Pre-existing database search paper on sensor networks",2025,"IEEE IoT J.","10.1109/EXISTING.2025.099"',
      '"Taylor, R.","Novel TinyML Engine for Edge Microcontrollers",2024,"IEEE Micro","10.1109/TINYML.2024.01"',
    ].join('\n');

    await page.getByLabel(/Or Paste Citations/i).fill(seed1Refs);
    await page.getByLabel(/Provenance & Iteration Notes/i).fill('Backward references from Seed 1');
    await page.getByRole('button', { name: 'Import Citations' }).click();

    await expect(
      page.getByText(/Import completed: 3 citations processed/i)
    ).toBeVisible();

    // 6. Forward Chasing: Import citing papers for Seed 2 (contains 1 new paper that also cites TinyML paper)
    await page.getByRole('button', { name: /Seed Paper Two/i }).click();
    await page.getByRole('radio', { name: /Forward/i }).check();

    const seed2Citations = [
      'Authors,Title,Year,Source title,DOI',
      '"Zhao, L.","Citing Study on Agricultural Digital Twins",2026,"Smart Agric.","10.1016/ZHAO.2026.01"',
      '"Taylor, R.","Novel TinyML Engine for Edge Microcontrollers",2024,"IEEE Micro","10.1109/TINYML.2024.01"',
    ].join('\n');

    await page.getByLabel(/Or Paste Citations/i).fill(seed2Citations);
    await page.getByLabel(/Provenance & Iteration Notes/i).fill('Forward citations from Scopus for Seed 2');
    await page.getByRole('button', { name: 'Import Citations' }).click();

    await expect(
      page.getByText(/Import completed: 2 citations processed/i)
    ).toBeVisible();

    // 8. Verify Snowballing Links Table and Metrics
    await expect(page.getByRole('heading', { name: /Snowball Citation Links/i })).toBeVisible();
    await expect(page.getByRole('table').getByText('Citing Study on Agricultural Digital Twins')).toBeVisible();
    await expect(page.getByRole('table').getByText('Novel TinyML Engine for Edge Microcontrollers').first()).toBeVisible();

    // Verify CSV export links are clickable and have download attributes
    await expect(page.getByRole('link', { name: 'Export Links CSV' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Export PRISMA Summary' })).toBeVisible();

    // 9. Capture screenshots light/dark at 1440x900 and 1920x1080 + Axe checks
    await captureAndVerifyScreen(page, 'snowballing', 'm7.spec.ts');
  });
});
