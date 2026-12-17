import { test, expect } from '@playwright/test';
import { seedM8ReportingData } from './helpers/m8-reporting-seed';

test.describe('Delete PDF Feature E2E', () => {
  test('User can delete an attached PDF and switch record status back to no PDF', async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme === 'dark') {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // 1. Create a new project
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('Delete PDF E2E Test Project');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('Delete PDF E2E Test Project')).toBeVisible();

    // 2. Load and freeze protocol v1.0.0
    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    const freezeDialog = page.getByRole('alertdialog');
    await expect(freezeDialog).toBeVisible();
    await freezeDialog.getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    // 3. Import 1 record and mark it Stage 1 INCLUDE
    const projectId = await page.evaluate(() => window.localStorage.getItem('slr.activeProjectId'));
    expect(projectId).toBeTruthy();

    const createRecRes = await page.request.post(`/api/projects/${projectId}/identification`, {
      data: {
        action: 'create_manual_record',
        title: 'Digital Twin-Based AAHP/CFRP Battery Enclosure Hybrid Optimization Method',
        authors: 'Liu, Jun; Xu, Liyou; Yan, Mi; Zhang, Hao; Deng, Heng',
        year: '2026',
        doi: '10.1115/1.4069678',
        abstract: 'Statistical design and hybrid optimization for battery enclosure.',
      },
    });
    expect(createRecRes.ok()).toBe(true);
    const createData = await createRecRes.json();
    const recordId = createData.recordId;

    // Fetch active protocol version ID
    const protoRes = await page.request.get(`/api/projects/${projectId}/protocol`);
    const protoData = await protoRes.json();
    const protocolVersionId = protoData.versions[0].id;

    // Record Stage 1 Human Decision: INCLUDE
    const reviewRes = await page.request.post(`/api/projects/${projectId}/review`, {
      data: {
        action: 'record_decision',
        recordId,
        stage: 'STAGE_1',
        decision: 'INCLUDE',
        exclusionCodes: [],
        protocolVersionId,
      },
    });
    expect(reviewRes.ok()).toBe(true);

    // 4. Navigate to Full texts workbench
    await page.getByRole('link', { name: /Full texts/ }).click();
    await expect(page.getByRole('heading', { name: 'Full texts' })).toBeVisible();
    await expect(page.getByRole('table').getByText(/Digital Twin-Based AAHP/)).toBeVisible();

    // 5. Open the record full view
    await page.getByRole('table').getByText(/Digital Twin-Based AAHP/).click();
    await expect(page).toHaveURL(/[?&]record=/);

    // Verify initial state: Abstract is shown, "Attach PDF Report" in inspector
    await expect(page.getByRole('heading', { name: 'Abstract' })).toBeVisible();
    await expect(page.getByText('Attach PDF Report')).toBeVisible();

    // 6. Attach a wrong PDF file via API to simulate attaching a file
    const attachRes = await page.request.post(`/api/projects/${projectId}/fulltexts`, {
      data: {
        action: 'attach_manual',
        recordId,
        fileName: '81M5EY8ES3GDHK6A_wrong.pdf',
        rawContent: '%PDF-1.4\nStatistical Design of Thermal Protection System Using Physics-Informed Neural Network',
      },
    });
    expect(attachRes.ok()).toBe(true);
    const attachData = await attachRes.json();
    const fileId = attachData.file?.id;

    // Reload or re-select to see the attached PDF
    await page.reload();
    await expect(page.getByText('PDF Verification Check')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('81M5EY8ES3GDHK6A_wrong.pdf')).toBeVisible();

    // Verify "Delete PDF" button is visible in both the header and the inspector pane
    const deleteButtons = page.getByRole('button', { name: 'Delete PDF', exact: true });
    await expect(deleteButtons.first()).toBeVisible();

    // 7. Accept the confirmation dialog and click "Delete PDF"
    page.once('dialog', async (dialog) => {
      expect(dialog.message()).toContain('Delete this PDF?');
      await dialog.accept();
    });

    await deleteButtons.first().click();

    // 8. Verify PDF is deleted and record status switched back to no PDF
    await expect(page.getByText(/PDF deleted\. Status switched to no PDF\./i)).toBeVisible();
    if (fileId) {
      const fileRes = await page.request.get(`/api/projects/${projectId}/fulltexts/files/${fileId}`);
      expect(fileRes.status()).toBe(410);
      const fileBody = await fileRes.text();
      expect(fileBody).toContain('PDF deleted');
    }
    await expect(page.getByText('PDF Verification Check')).toBeHidden();
    await expect(page.getByText('Attach PDF Report')).toBeVisible();

    // Click "PDF Document" tab to verify empty viewer state
    await page.getByRole('tab', { name: 'PDF Document' }).click();
    await expect(page.getByText('No Local PDF File Attached')).toBeVisible();

    // 9. Back to fulltexts table and verify status is Pending (Sought) and no filename is shown
    await page.getByRole('button', { name: 'Back to Full texts' }).click();
    await expect(page.getByRole('table').getByText(/Digital Twin-Based AAHP/)).toBeVisible();
    await expect(page.getByRole('table').getByText('81M5EY8ES3GDHK6A_wrong.pdf')).toBeHidden();
  });
});
