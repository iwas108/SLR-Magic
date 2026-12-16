import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { test, expect } from '@playwright/test';

async function seedM5321ProjectData(dbPath: string, projectName: string) {
  const db = new Database(dbPath);
  try {
    const project = db.prepare('SELECT id FROM projects WHERE name = ?').get(projectName) as { id: string } | undefined;
    if (!project) throw new Error(`Project ${projectName} not found`);
    const projectId = project.id;

    const protocol = db.prepare('SELECT id FROM protocol_versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1').get(projectId) as { id: string } | undefined;
    if (!protocol) throw new Error('Protocol not found');

    const records = db.prepare('SELECT id FROM records WHERE project_id = ? ORDER BY id ASC').all(projectId) as Array<{ id: string }>;
    if (records.length < 2) throw new Error('Expected 2 records');
    const [recRemId, recRevId] = [records[0]!.id, records[1]!.id];

    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const quoteText = 'Measured edge inference latency remained under 10 ms.';
    pdfDoc.addPage([600, 400]).drawText(quoteText, { font, size: 12, x: 40, y: 350 });
    const pdfBytes = await pdfDoc.save();
    const pdfRoot = process.env.SLR_PDF_ROOT || 'data/e2e-pdfs';
    const relPath = `pdfs/${projectId}/m5321-rev.pdf`;
    const absPath = path.resolve(pdfRoot, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, pdfBytes);

    const now = '2026-11-16T09:00:00.000Z';
    const runId = 'run-m5321-e2e';
    db.prepare(
      `INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, status, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at, started_at, finished_at)
       VALUES (?, ?, ?, 'STAGE_2', 'PRODUCTION', 'RUNNING', 'MOCK', 'mock-model', 'LOW', 1, 0, 10, 2, 2, 0, 'psha', 'ssha', ?, ?, ?)`
    ).run(runId, projectId, protocol.id, now, now, now);

    for (const [jid, cid, rid] of [['job-rem', 'call-rem', recRemId], ['job-rev', 'call-rev', recRevId]] as const) {
      db.prepare('INSERT INTO jobs (id, project_id, run_id, record_id, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, \'SUCCEEDED\', 1, ?, ?)').run(jid, projectId, runId, rid, now, now);
      db.prepare('INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, status, error_code, request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cost_usd, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, 1, \'MOCK\', \'mock-model\', \'LOW\', ?, ?, ?, \'{}\', 10, 10, 0, 0, 10, ?)').run(cid, projectId, runId, jid, rid, rid === recRemId ? 'error' : 'completed', rid === recRemId ? 'PDF_LIMIT_EXCEEDED' : null, cid, now);
    }

    db.prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 1024, 1, \'MANUAL\', ?)').run('f-m5321', projectId, recRevId, relPath, 'm5321-rev.pdf', 'sha-m5321', now);
    db.prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 2, ?, ?, ?)').run('ft-m5321-v2', projectId, 'f-m5321', quoteText, quoteText, now);

    db.prepare(
      `INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, needs_human, needs_human_reasons_json, quote_checks_json, outcome_status, created_at)
       VALUES (?, ?, ?, 'call-rem', ?, 'STAGE_2', ?, ?, 'EXCLUDE', 'EC-4', '["EC-4"]', 1, '["PDF_LIMIT_EXCEEDED"]', '[]', 'ASSESSED', ?)`
    ).run('sr-m5321-rem', projectId, runId, recRemId, JSON.stringify({ absent: true, reason: 'PDF_LIMIT_EXCEEDED' }), JSON.stringify({ decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], needsHuman: true, needsHumanReasons: ['PDF_LIMIT_EXCEEDED'], quoteChecks: [] }), now);

    const revPayload = {
      criteria: {
        EC1: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
        EC2: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
        EC3: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
        EC4: { status: 'VIOLATED', reasoning: 'Edge runtime latency metric.', quotes: [{ quote: quoteText, location: 'p.1' }], needs_human: false },
        EC5: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
        EC6: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
        EC7: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
        EC8: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
        EC9: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
      },
    };
    db.prepare(
      `INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, needs_human, needs_human_reasons_json, quote_checks_json, outcome_status, created_at)
       VALUES (?, ?, ?, 'call-rev', ?, 'STAGE_2', ?, ?, 'EXCLUDE', 'EC-4', '["EC-4"]', 1, '["UNVERIFIED_QUOTE"]', ?, 'ASSESSED', ?)`
    ).run('sr-m5321-rev', projectId, runId, recRevId, JSON.stringify(revPayload), JSON.stringify({ decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'], quoteChecks: [] }), JSON.stringify([{ criterionCode: 'EC-4', quote: quoteText, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }]), now);

    return { projectId, runId, recRemId, recRevId };
  } finally {
    db.close();
  }
}

test.describe('M5.32.1 Technical-Error Remediation & Safe Quote Re-verification UI', () => {
  test('remediation disables during active run, previews dry-run, backs up and applies; quote re-verify shows dry-run and appends rows', async ({ page, request }) => {
    test.setTimeout(120000);
    const dbPath = process.env.SLR_DB_PATH || 'data/e2e-test.db';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('[data-status-ready="true"]')).toBeVisible();

    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Project name').fill('M5.32.1 Safe Actions E2E');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('table').getByText('M5.32.1 Safe Actions E2E')).toBeVisible();

    await page.getByRole('link', { name: /Protocol/ }).click();
    await page.getByRole('button', { name: 'Load prompts & codebook from docs/' }).click();
    await expect(page.getByText(/Loaded initial protocol v1\.0\.0/)).toBeVisible();
    await page.getByRole('button', { name: 'Freeze protocol' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Freeze protocol' }).click();
    await expect(page.getByText(/Protocol v1\.0\.0 is now Frozen/i)).toBeVisible();

    await page.getByRole('link', { name: /Searches/ }).click();
    await page.getByRole('button', { name: 'Add search' }).click();
    const addDrawer = page.getByRole('dialog');
    await addDrawer.getByLabel('Source Database').selectOption('Scopus');
    await addDrawer.getByLabel('Search Arm').selectOption('S1');
    await addDrawer.getByLabel('Hits Reported').fill('2');
    await addDrawer.getByLabel('Boolean Search String').fill('TITLE-ABS-KEY("m5321")');
    await addDrawer.getByRole('button', { name: 'Add Search Log Entry' }).click();
    await expect(addDrawer).not.toBeVisible();

    await page.getByRole('tab', { name: 'Import File (CSV / RIS / BibTeX)' }).click();
    const csvContent = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Author A","Poisoned Limit Paper",2025,"J","10.1/a","Abs","k","k","Article","1","0"',
      '"Author B","Unverified Quote Paper",2025,"J","10.1/b","Abs","k","k","Article","2","0"',
    ].join('\n');
    await page.getByLabel('Import File Name').fill('m5321.csv');
    await page.getByLabel('Raw File Content').fill(csvContent);
    await page.getByRole('button', { name: 'Preview File & Detect Columns' }).click();
    await page.getByRole('button', { name: 'Commit Import Batch' }).click();
    await expect(page.getByText(/Imported 2 row\(s\)/i)).toBeVisible({ timeout: 15000 });

    const { projectId, runId } = await seedM5321ProjectData(dbPath, 'M5.32.1 Safe Actions E2E');

    await page.getByRole('link', { name: /Runs/ }).click();
    const remBtn = page.locator('#btn-remediate-technical-errors');
    await expect(remBtn).toBeDisabled();

    const db = new Database(dbPath);
    db.prepare('UPDATE runs SET status = \'COMPLETED\' WHERE id = ?').run(runId);
    db.close();

    await page.reload();
    await expect(remBtn).toBeEnabled();
    await remBtn.click();

    const remDialog = page.getByRole('dialog');
    await expect(remDialog.getByTestId('remediation-candidates-table')).toBeVisible({ timeout: 10000 });
    await expect(remDialog.getByText(/PDF_LIMIT_EXCEEDED/)).toBeVisible();
    await expect(remDialog.getByText(/EXCLUDE \(EC-4\) → NOT_ASSESSED/)).toBeVisible();

    await request.patch('/api/system/status', {
      data: { automaticBackups: 'EVERY_PRODUCTION_RUN' },
    });
    await remDialog.getByRole('button', { name: 'Back up and apply' }).click();
    await expect(remDialog.getByTestId('remediation-apply-result')).toBeVisible({ timeout: 15000 });
    await expect(remDialog.getByTestId('remediation-backup-filename')).toContainText(/\.sqlite$/);
    await remDialog.getByRole('button', { name: 'Close' }).first().click();

    const getRes = await request.get(`/api/projects/${projectId}/runs/${runId}/reverify-quotes`);
    expect(getRes.ok()).toBe(true);
    const dbCheck = new Database(dbPath, { readonly: true });
    const countAfterGet = (dbCheck.prepare('SELECT COUNT(*) as c FROM stage_results WHERE run_id = ?').get(runId) as { c: number }).c;
    dbCheck.close();
    expect(countAfterGet).toBe(3);

    await page.locator('tr').filter({ hasText: '321-e2e' }).click();
    await page.locator('#btn-reverify-quotes').click();
    const revDialog = page.getByRole('dialog');
    await expect(revDialog.getByTestId('reverify-dryrun-unverified-rows')).toContainText('1 / 1', { timeout: 10000 });
    await expect(revDialog.getByTestId('reverify-dryrun-needs-human-delta')).toContainText('needsHuman true → false: 1');

    await revDialog.getByRole('button', { name: 'Confirm & Re-verify' }).click();
    await expect(revDialog.getByTestId('reverify-verifier-version')).toContainText('Applied with verifier v4', { timeout: 10000 });
    await revDialog.getByRole('button', { name: 'Close' }).first().click();

    const dbFinal = new Database(dbPath, { readonly: true });
    const countAfterApply = (dbFinal.prepare('SELECT COUNT(*) as c FROM stage_results WHERE run_id = ?').get(runId) as { c: number }).c;
    dbFinal.close();
    expect(countAfterApply).toBe(4);
  });
});
