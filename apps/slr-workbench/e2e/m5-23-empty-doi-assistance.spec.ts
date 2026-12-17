import { test, expect } from '@playwright/test';

test.describe('M5.23 — Empty DOI Filter & DOI Retrieval Assistance E2E', () => {
  test('verifies Empty DOI queue filter, keyword search aliases, external search links, duplicate conflict detection, and inline editing', async ({
    page,
  }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    // 1. Create fresh project
    const projectName = `M5.23 Empty DOI Test ${Date.now()}`;
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill(projectName);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText(projectName)).toBeVisible();

    // 2. Load and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Add search log entry
    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const searchDrawer = page.getByRole('dialog');
    await expect(searchDrawer).toBeVisible();
    await searchDrawer.getByLabel('Source Database').selectOption('Scopus');
    await searchDrawer.getByLabel('Search Arm').selectOption('S1');
    await searchDrawer.getByLabel('Hits Reported').fill('3');
    await searchDrawer.getByLabel('Boolean Search String').fill('TITLE("Digital Twin")');
    await searchDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(searchDrawer).not.toBeVisible();

    // 4. Import 3 records: 1 with DOI, 2 without DOI
    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = [
      'Authors,Title,Year,Source title,DOI,Abstract,Document Type',
      '"Smith, J.","Digital Twin Existing Canonical Paper",2026,"IEEE Access","10.1109/M523.001","Existing paper with DOI","Article"',
      '"Taylor, K.","Digital Twin Fulltext Retrieval Without DOI",2026,"Agr. Systems","","Fulltext queue paper without DOI","Article"',
      '"Walker, A.","Digital Twin Records Explorer Without DOI",2026,"Computers in Agr.","","Records explorer paper without DOI","Article"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('scopus-m5-23.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 3 row\(s\)/)).toBeVisible();

    // 5. Test Records screen Status filter: Empty DOI Only
    await page.getByRole('link', { name: /Records/ }).click();
    await expect(page.getByRole('heading', { name: 'Records' })).toBeVisible();

    // Select "Empty DOI Only" filter
    const statusSelect = page.getByTestId('records-status-filter');
    await statusSelect.selectOption('EMPTY_DOI');

    // Both records without DOI should be visible, record with DOI should be hidden
    await expect(page.getByRole('table').getByText('Digital Twin Fulltext Retrieval Without DOI')).toBeVisible();
    await expect(page.getByRole('table').getByText('Digital Twin Records Explorer Without DOI')).toBeVisible();
    await expect(page.getByRole('table').getByText('Digital Twin Existing Canonical Paper')).not.toBeVisible();

    // Test search filter alias "doi:empty"
    await statusSelect.selectOption('ALL');
    const recordsSearchInput = page.getByTestId('records-search-input');
    await recordsSearchInput.fill('doi:empty');
    await expect(page.getByRole('table').getByText('Digital Twin Existing Canonical Paper')).not.toBeVisible();
    await expect(page.getByRole('table').getByText('Digital Twin Fulltext Retrieval Without DOI')).toBeVisible();
    await recordsSearchInput.fill('');

    // Open detail pane for "Digital Twin Records Explorer Without DOI"
    await page.getByRole('table').getByText('Digital Twin Records Explorer Without DOI').click();
    const recordDetail = page.getByTestId('record-detail-pane');
    await expect(recordDetail).toBeVisible();

    // Test Unified DoiAssistant in Records Explorer
    const assistant = recordDetail.getByTestId('doi-assistant');
    await expect(assistant).toBeVisible();
    await expect(assistant.getByText('Empty DOI')).toBeVisible();

    // Check external search links
    const scholarLink = assistant.getByTestId('search-scholar-btn');
    await expect(scholarLink).toHaveAttribute('href', /scholar\.google\.com\/scholar\?q=/);
    const crossrefLink = assistant.getByTestId('search-crossref-btn');
    await expect(crossrefLink).toHaveAttribute('href', /crossref\.org\/\?q=/);

    // Test Copy Title button
    await assistant.getByTestId('copy-title-btn').click();
    await expect(assistant.getByText('Copied')).toBeVisible();

    // Test Review Item 2: Duplicate Conflict Detection on Records Explorer
    await assistant.getByTestId('edit-doi-btn').click();
    const doiInput = assistant.getByTestId('doi-input-field');
    await doiInput.fill('https://doi.org/10.1109/M523.001'); // Conflicts with existing record
    await assistant.getByTestId('save-doi-btn').click();

    const conflictAlert = assistant.getByTestId('doi-conflict-alert');
    await expect(conflictAlert).toBeVisible();
    await expect(conflictAlert).toContainText('Digital Twin Existing Canonical Paper');
    await expect(conflictAlert).toContainText('review it in Duplicates');

    // Test saving a valid unique DOI
    await doiInput.fill('10.1016/j.agwat.2026.888777');
    await assistant.getByTestId('save-doi-btn').click();
    await expect(conflictAlert).not.toBeVisible();
    await expect(assistant.getByTestId('current-doi-display')).toHaveText('10.1016/j.agwat.2026.888777');
    await expect(assistant.getByTestId('publisher-doi-link')).toBeVisible();

    // 6. Run Stage 1 to Include remaining records so they are sought in Full texts
    await page.getByRole('link', { name: /Runs/ }).click();
    await page.getByRole('button', { name: 'New Run' }).click();
    const runDrawer = page.getByRole('dialog');
    await runDrawer.locator('#run-provider-select').selectOption('MOCK');
    await runDrawer.getByRole('button', { name: 'Estimate Cost & Preview' }).click();
    await runDrawer.getByRole('button', { name: 'Start Stage 1 Run' }).click();
    await expect(page.getByText('3/3 done')).toBeVisible({ timeout: 60000 });

    // 7. Test Full texts screen: Empty DOI Queue Filter & DoiAssistant
    await page.getByRole('link', { name: /Full texts/ }).click();
    await expect(page.getByRole('heading', { name: 'Full texts' })).toBeVisible();

    // Select "Empty DOI" from Full texts queue filter
    const fullTextFilterSelect = page.getByTestId('fulltext-queue-filter');
    await fullTextFilterSelect.selectOption('EMPTY_DOI');

    // Only "Digital Twin Fulltext Retrieval Without DOI" should be in the queue
    await expect(page.getByRole('table').getByText('Digital Twin Fulltext Retrieval Without DOI')).toBeVisible();
    await expect(page.getByRole('table').getByText('Digital Twin Existing Canonical Paper')).not.toBeVisible();
    await expect(page.getByRole('table').getByText('Digital Twin Records Explorer Without DOI')).not.toBeVisible();

    // Select the record row to view FullTextInspectorPane
    await page.getByRole('table').getByText('Digital Twin Fulltext Retrieval Without DOI').click();
    const inspectorAssistant = page.getByTestId('doi-assistant');
    await expect(inspectorAssistant).toBeVisible();
    await expect(inspectorAssistant.getByText('Empty DOI')).toBeVisible();

    // Click "Add DOI" and verify inline form
    await inspectorAssistant.getByTestId('edit-doi-btn').click();
    const ftDoiInput = inspectorAssistant.getByTestId('doi-input-field');
    await expect(ftDoiInput).toBeVisible();

    // Test "Save & Check Unpaywall" button presence in Full texts
    await expect(inspectorAssistant.getByTestId('save-and-check-unpaywall-btn')).toBeVisible();

    // Save DOI
    await ftDoiInput.fill('https://doi.org/10.1016/j.compag.2026.777666');
    await inspectorAssistant.getByTestId('save-doi-btn').click();

    // Verify DOI is saved and rendered
    await expect(inspectorAssistant.getByTestId('current-doi-display')).toHaveText('10.1016/j.compag.2026.777666');

    // Return back to queue table
    await page.getByRole('button', { name: 'Back to Full texts' }).click();

    // Verify Empty DOI filter queue now reflects that no items remain without DOI
    await expect(page.getByText('No reports match the current filter.')).toBeVisible();
    await expect(page.getByText(/Showing 0 of 0/i)).toBeVisible();
  });
});
