import { test, expect } from '@playwright/test';
import { seedM510Data } from './helpers/m5-10-seed';

test.describe('M5.10 Quote Verification & PDF Highlighting E2E', () => {
  test('re-verifies quotes on a seeded run with upgrade & downgrade, and opens Show in PDF', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-test.db';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.10 Quote Verification E2E');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.10 Quote Verification E2E')).toBeVisible();

    // 2. Load & freeze protocol
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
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
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("quote verification")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Author One","Paper One on Classification Fidelity",2024,"Journal of AI","10.1001/m510.1","Abstract one","ai","ml","Article","2-s2.0-1","5"',
      '"Author Two","Paper Two on Divergent Quotes",2024,"Journal of AI","10.1001/m510.2","Abstract two","ai","ml","Article","2-s2.0-2","3"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('m510-records.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 2 row\(s\)/i)).toBeVisible({ timeout: 15000 });

    // 4. Seed Stage 2 run data into SQLite
    await seedM510Data(dbPath, 'M5.10 Quote Verification E2E');

    // 5. Navigate to Runs tab
    await page.getByRole('link', { name: /Runs/ }).click();
    const runRow = page.locator('tr').filter({ hasText: '5-10-e2e' });
    await expect(runRow).toBeVisible();
    await runRow.click();

    // Verify "Re-verify quotes" button
    const reverifyBtn = page.getByRole('button', { name: 'Re-verify quotes' });
    await expect(reverifyBtn).toBeVisible();
    await reverifyBtn.click();

    // Check confirmation dialog
    const reverifyDialog = page.getByRole('dialog');
    await expect(reverifyDialog).toBeVisible();
    await expect(reverifyDialog.getByText(/contains/i)).toBeVisible();

    // Click "Confirm & Re-verify"
    await reverifyDialog.getByRole('button', { name: 'Confirm & Re-verify' }).click();

    // Expect results summary inside dialog
    await expect(reverifyDialog.getByText(/Unverified → Verified:\s*1/i)).toBeVisible({ timeout: 10000 });
    await expect(reverifyDialog.getByText(/Verified → Unverified \(Downgrades\):\s*1/i)).toBeVisible();
    await reverifyDialog.getByRole('button', { name: 'Close' }).first().click();
    await expect(reverifyDialog).not.toBeVisible();

    // 6. Navigate to Review -> Stage 2 Full-Text Queue
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await page.getByRole('button', { name: /Stage 2/ }).click();

    // Expand review queue if collapsed
    const expandBtn = page.getByRole('button', { name: 'Expand review queue' });
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
    }

    // Select Paper One (which has the verified quote with matching geometry)
    await page.getByText('Paper One on Classification Fidelity').first().click();

    // Verify "Open PDF" link and Review PDF tab serve the seeded PDF (Item 12)
    const openPdfLink = page.getByRole('link', { name: 'Open PDF' });
    await expect(openPdfLink).toBeVisible({ timeout: 10000 });
    const openPdfHref = await openPdfLink.getAttribute('href');
    expect(openPdfHref).toContain('/fulltexts/files/f-m510-1');
    const pdfResp = await page.request.get(openPdfHref!);
    expect(pdfResp.status()).toBe(200);
    expect(pdfResp.headers()['content-type']).toBe('application/pdf');
    const pdfBody = await pdfResp.text();
    expect(pdfBody.startsWith('%PDF-')).toBe(true);

    // Review PDF tab renders viewer pointing to the seeded PDF (Item 12)
    await page.getByRole('tab', { name: 'PDF' }).click();
    await expect(page.locator('[data-testid="pdf-canvas-viewer-container"]')).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Native view' }).click();
    const directPdfIframe = page.locator('iframe[title="PDF document viewer"]');
    await expect(directPdfIframe).toBeVisible({ timeout: 10000 });
    expect(await directPdfIframe.getAttribute('src')).toContain('/fulltexts/files/f-m510-1');

    // Item 14: Ctrl+F and Ctrl+E do not trigger decision shortcuts; typing 'e' in rationale does not; 'i'/'e' alone do
    await page.getByRole('tab', { name: 'Abstract' }).click();
    await page.keyboard.press('i');
    const excludeBtn = page.getByRole('button', { name: /^Exclude/i }).first();
    await page.keyboard.press('Control+e');
    await page.keyboard.press('Control+f');
    const rationaleBox = page.locator('#human-rationale-input');
    await rationaleBox.focus();
    await rationaleBox.fill('testing e shortcut in rationale');
    await expect(excludeBtn).toHaveAttribute('aria-pressed', 'false');
    await page.locator('#source-pane-heading').click();
    await page.keyboard.press('e');
    await expect(excludeBtn).toHaveAttribute('aria-pressed', 'true');

    // Item 15: Native viewer is the default; "Show in PDF" stays in native viewer, sets #page=N&search=, and shows toast
    const showInPdfBtn = page.getByRole('button', { name: 'Show in PDF' }).first();
    await expect(showInPdfBtn).toBeVisible({ timeout: 10000 });
    await showInPdfBtn.click();

    await expect(page.getByText('Quote copied: press Ctrl+F, Ctrl+V')).toBeVisible({ timeout: 10000 });
    const pdfIframe = page.locator('iframe[title="PDF document viewer"]');
    await expect(pdfIframe).toBeVisible({ timeout: 10000 });
    const iframeSrc = await pdfIframe.getAttribute('src');
    expect(iframeSrc).toContain('/fulltexts/files/f-m510-1#page=1&search=');

    // Opt into interactive Canvas viewer (persisted in localStorage)
    await page.getByRole('button', { name: 'Canvas view' }).click();
    await expect(page.getByRole('button', { name: 'Native view' })).toBeVisible({ timeout: 10000 });
    expect(await page.evaluate(() => window.localStorage.getItem('slr_pdf_viewer_mode'))).toBe('interactive');

    // Verify quote highlight overlay exists and rectangle overlaps quoted words in text layer (B6, Item 10)
    const highlight = page.locator('[data-testid="pdf-quote-highlight"]').first();
    await expect(highlight).toBeVisible({ timeout: 15000 });
    const box = await highlight.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(20);
    expect(box!.height).toBeGreaterThan(5);

    const quotedWordSpan = page
      .locator('[data-testid="pdf-text-span"]')
      .filter({ hasText: 'Classification' })
      .first();
    await expect(quotedWordSpan).toBeAttached({ timeout: 10000 });
    const wordBox = await quotedWordSpan.boundingBox();
    expect(wordBox).not.toBeNull();

    // Verify bounding boxes intersect in both X and Y axes
    const overlapsX = box!.x < wordBox!.x + wordBox!.width && box!.x + box!.width > wordBox!.x;
    const overlapsY = box!.y < wordBox!.y + wordBox!.height && box!.y + box!.height > wordBox!.y;
    expect(overlapsX).toBe(true);
    expect(overlapsY).toBe(true);
  });
});
