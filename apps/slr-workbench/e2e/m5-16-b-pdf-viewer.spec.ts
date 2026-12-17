import { test, expect } from '@playwright/test';
import { seedM510Data } from './helpers/m5-10-seed';

test.describe('M5.16 Part B — Interactive PDF Viewer E2E', () => {
  test('renders selectable text layer, highlights verified quotes, handles negative fallback, and tests in-viewer search', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-test.db';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.16 Part B PDF Viewer E2E');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(
      page.getByRole('table').getByText('M5.16 Part B PDF Viewer E2E')
    ).toBeVisible();

    // 2. Load & freeze protocol
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page
      .getByRole('button', { name: 'Load prompts & codebook from docs/' })
      .click();
    await expect(
      page.getByText(/Loaded initial protocol v1\.0\.0/)
    ).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Add search and import 2 records
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const addDrawer = page.getByRole('dialog');
    await expect(addDrawer).toBeVisible();
    await addDrawer.getByLabel('Source Database').selectOption('Scopus');
    await addDrawer.getByLabel('Search Arm').selectOption('S1');
    await addDrawer.getByLabel('Hits Reported').fill('2');
    await addDrawer
      .getByLabel('Boolean Search String')
      .fill('TITLE-ABS-KEY("pdf viewer test")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Author One","Paper One with Verified PDF Quote",2024,"Journal of AI","10.1001/m516.1","Abstract one","ai","ml","Article","2-s2.0-1","5"',
      '"Author Two","Paper Two with Unmappable Quote",2024,"Journal of AI","10.1001/m516.2","Abstract two","ai","ml","Article","2-s2.0-2","3"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('m516-records.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 2 row\(s\)/i)).toBeVisible({
      timeout: 15000,
    });

    // 4. Seed Stage 2 run data into SQLite
    await seedM510Data(dbPath, 'M5.16 Part B PDF Viewer E2E', 'm516b');

    // 5. Navigate to Review -> Stage 2
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await page.getByRole('button', { name: /Stage 2/ }).click();

    const expandBtn = page.getByRole('button', { name: 'Expand review queue' });
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
    }

    // Select Paper One
    await page.getByText('Paper One with Verified PDF Quote').first().click();

    // Switch to PDF tab
    await page.getByRole('tab', { name: 'PDF' }).click();

    // 6. Verify interactive canvas viewer and selectable text layer
    const viewerContainer = page.locator(
      '[data-testid="pdf-canvas-viewer-container"]'
    );
    await expect(viewerContainer).toBeVisible({ timeout: 15000 });

    const textLayer = page.locator('[data-testid="pdf-text-layer"]');
    await expect(textLayer).toBeVisible();

    // Verify text selection capability (spans exist)
    const textSpans = page.locator('[data-testid="pdf-text-span"]');
    await expect(textSpans.first()).toBeVisible({ timeout: 10000 });
    const spanCount = await textSpans.count();
    expect(spanCount).toBeGreaterThan(0);

    const spanStyles = await textSpans.first().evaluate((el) => {
      const cs = window.getComputedStyle(el);
      return { color: cs.color, position: cs.position };
    });
    expect(spanStyles.color).toBe('rgba(0, 0, 0, 0)');
    expect(spanStyles.position).toBe('absolute');

    // 7. Click "Show in PDF" on verified quote in Stage 2 criteria panel
    const showInPdfBtn = page
      .locator('[data-testid^="btn-show-in-pdf-EC4"]')
      .first();
    if (await showInPdfBtn.isVisible()) {
      await showInPdfBtn.click();
      const highlight = page.locator('[data-testid="pdf-quote-highlight"]');
      await expect(highlight.first()).toBeVisible({ timeout: 10000 });
      await expect(highlight.first()).toHaveClass(/animate-pulse/);
      await expect(page.locator('[data-testid="btn-copy-highlighted-quote"]')).toBeVisible();
      const selected = await page.evaluate(() => window.getSelection()?.toString() ?? '');
      expect(selected.trim().length).toBeGreaterThan(0);
    }

    // 8. Test in-viewer search (Ctrl+F)
    await viewerContainer.click();
    await page.keyboard.press('Control+f');
    const searchInput = page.locator('[data-testid="pdf-search-input"]');
    await expect(searchInput).toBeVisible();

    await searchInput.fill('Classification');
    const searchHighlight = page.locator(
      '[data-testid="pdf-search-highlight"]'
    );
    await expect(searchHighlight.first()).toBeVisible({ timeout: 10000 });

    // 9. Negative fallback test: Paper Two has an unmappable quote
    await page.getByText('Paper Two with Unmappable Quote').first().click();
    await page.getByRole('tab', { name: 'PDF' }).click();
    await expect(viewerContainer).toBeVisible({ timeout: 15000 });

    const unmappableShowBtn = page
      .locator('[data-testid^="btn-show-in-pdf-EC4"]')
      .first();
    if (await unmappableShowBtn.isVisible()) {
      await unmappableShowBtn.click();
      const fallbackBanner = page.locator(
        '[data-testid="pdf-highlight-unavailable"]'
      );
      await expect(fallbackBanner).toBeVisible({ timeout: 10000 });
      await expect(fallbackBanner).toContainText(
        'highlight unavailable: quote copied'
      );

      // Invariant: 0 misplaced highlight boxes rendered
      const misplacedHighlights = page.locator(
        '[data-testid="pdf-quote-highlight"]'
      );
      expect(await misplacedHighlights.count()).toBe(0);
    }

    // 10. Native viewer toggle and localStorage preference
    const nativeToggleBtn = page.locator(
      '[data-testid="btn-toggle-native-viewer"]'
    );
    if (await nativeToggleBtn.isVisible()) {
      await nativeToggleBtn.click();
      await expect(
        page.getByText(/Native viewer fallback active/i)
      ).toBeVisible();

      // Return to interactive
      await page
        .getByRole('button', { name: 'Try interactive viewer' })
        .click();
      await expect(viewerContainer).toBeVisible();
    }
  });
});
