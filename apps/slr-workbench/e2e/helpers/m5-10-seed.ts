import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { PDFDocument, StandardFonts } from 'pdf-lib';

export async function seedM510Data(dbPath: string, projectName: string, idPrefix = ''): Promise<void> {
  const db = new Database(dbPath);
  try {
    const project = db
      .prepare('SELECT id FROM projects WHERE name = ?')
      .get(projectName) as { id: string } | undefined;
    if (!project) throw new Error(`Project ${projectName} not found`);
    const projectId = project.id;

    const pfx = idPrefix ? `${idPrefix}-` : '';
    const pdf1Name = `m510-${pfx}1.pdf`;
    const pdf2Name = `m510-${pfx}2.pdf`;

    // Create real PDF on disk for rec1 with target sentence
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const pdfPage = pdfDoc.addPage([600, 400]);
    pdfPage.drawText('Classification models demonstrated high discriminative fidelity.', {
      font,
      size: 14,
      x: 50,
      y: 350,
    });
    const pdfBytes = await pdfDoc.save();
    const pdfRootDir = process.env.SLR_PDF_ROOT || 'data/e2e-pdfs';
    const targetPdfPath = path.resolve(pdfRootDir, 'pdfs', pdf1Name);
    fs.mkdirSync(path.dirname(targetPdfPath), { recursive: true });
    fs.writeFileSync(targetPdfPath, pdfBytes);
    fs.writeFileSync(path.resolve(pdfRootDir, 'pdfs', pdf2Name), pdfBytes);

    const protocol = db
      .prepare('SELECT id FROM protocol_versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (!protocol) throw new Error(`Protocol not found for project ${projectId}`);
    const protocolVersionId = protocol.id;

    const records = db
      .prepare('SELECT id FROM records WHERE project_id = ? LIMIT 2')
      .all(projectId) as Array<{ id: string }>;
    if (records.length < 2) throw new Error('Expected at least 2 records for M5.10 seed');

    const rec1 = records[0]!.id;
    const rec2 = records[1]!.id;
    const now = new Date().toISOString();
    const runId = `run-${pfx}m5-10-e2e`;
    const hd1 = `hd-${pfx}m510-1`;
    const hd2 = `hd-${pfx}m510-2`;
    const f1 = `f-${pfx}m510-1`;
    const ft1v1 = `ft-${pfx}m510-1-v1`;
    const ft1v2 = `ft-${pfx}m510-1-v2`;
    const f2 = `f-${pfx}m510-2`;
    const ft2v2 = `ft-${pfx}m510-2-v2`;
    const job1 = `job-${pfx}m510-1`;
    const call1 = `call-${pfx}m510-1`;
    const sr1 = `sr-${pfx}m510-1`;
    const job2 = `job-${pfx}m510-2`;
    const call2 = `call-${pfx}m510-2`;
    const sr2 = `sr-${pfx}m510-2`;

    db.transaction(() => {
      db.prepare(`
        INSERT INTO runs (
          id, project_id, protocol_version_id, stage, run_kind, status, provider,
          model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd,
          total_jobs, prompt_sha256, schema_sha256, created_at
        ) VALUES (?, ?, ?, 'STAGE_2', 'PILOT', 'COMPLETED', 'MOCK', 'mock-model', 'LOW', 1, 0, 10, 2, 'psha', 'ssha', ?)
      `).run(runId, projectId, protocolVersionId, now);

      // Stage 1 inclusion so records are eligible in Stage 2 queue
      db.prepare(`
        INSERT INTO human_decisions (
          id, project_id, record_id, stage, mode, decision, protocol_version_id, rationale, created_at
        ) VALUES (?, ?, ?, 'STAGE_1', 'STANDARD', 'INCLUDE', ?, 'Eligible in Stage 1', ?)
      `).run(hd1, projectId, rec1, protocolVersionId, now);

      db.prepare(`
        INSERT INTO human_decisions (
          id, project_id, record_id, stage, mode, decision, protocol_version_id, rationale, created_at
        ) VALUES (?, ?, ?, 'STAGE_1', 'STANDARD', 'INCLUDE', ?, 'Eligible in Stage 1', ?)
      `).run(hd2, projectId, rec2, protocolVersionId, now);

      // Files & file_texts for rec1
      db.prepare(`
        INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at)
        VALUES (?, ?, ?, ?, 'paper1.pdf', 'sha1', ?, 1, 'MANUAL_UPLOAD', ?)
      `).run(f1, projectId, rec1, `pdfs/${pdf1Name}`, pdfBytes.length, now);

      db.prepare(`
        INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at)
        VALUES (?, ?, ?, 1, 1, 'Incomplete text.', 'Incomplete text.', ?)
      `).run(ft1v1, projectId, f1, now);

      db.prepare(`
        INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at)
        VALUES (?, ?, ?, 1, 2,
          'Classification models demonstrated high discriminative fidelity.',
          'Classification models demonstrated high discriminative fidelity.', ?)
      `).run(ft1v2, projectId, f1, now);

      // Files & file_texts for rec2
      db.prepare(`
        INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at)
        VALUES (?, ?, ?, ?, 'paper2.pdf', 'sha2', 1024, 1, 'MANUAL_UPLOAD', ?)
      `).run(f2, projectId, rec2, `pdfs/${pdf2Name}`, now);

      db.prepare(`
        INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at)
        VALUES (?, ?, ?, 1, 2, 'Completely different text without the words.', 'Completely different text without the words.', ?)
      `).run(ft2v2, projectId, f2, now);

      // Stage result 1 (will upgrade: unverified -> verified)
      const payload1 = {
        twin_label: 'NO_TWIN',
        hil: false,
        criteria: {
          EC1: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC4: {
            reasoning: 'Violated EC4',
            status: 'VIOLATED',
            quotes: [{ quote: 'Classification models demonstrated high discriminative fidelity.', location: 'Page 1' }],
            needs_human: true,
          },
          EC5: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC6: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC7: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC8: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC9: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        },
      };

      db.prepare(`
        INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'COMPLETED', ?, ?)
      `).run(job1, projectId, runId, rec1, now, now);

      db.prepare(`
        INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, status, request_hash, raw_response_text, input_tokens, output_tokens, cost_usd, duration_ms, created_at)
        VALUES (?, ?, ?, ?, ?, 1, 'MOCK', 'mock-model', 'LOW', 'completed', 'h1', '{}', 10, 10, 0, 10, ?)
      `).run(call1, projectId, runId, job1, rec1, now);

      db.prepare(`
        INSERT INTO stage_results (
          id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json,
          decision, primary_code, all_codes_json, needs_human, needs_human_reasons_json,
          quote_checks_json, created_at
        ) VALUES (
          ?, ?, ?, ?, ?, 'STAGE_2', ?, '{}',
          'EXCLUDE', 'EC-4', '["EC-4"]', 1, '["UNVERIFIED_QUOTE"]',
          '[{"criterionCode":"EC-4","quote":"Classification models demonstrated high discriminative fidelity.","quoteVerified":false,"matchType":"UNVERIFIED","similarityScore":0,"page":null}]',
          ?
        )
      `).run(sr1, projectId, runId, call1, rec1, JSON.stringify(payload1), now);

      // Stage result 2 (will downgrade: verified -> unverified)
      const payload2 = {
        twin_label: 'NO_TWIN',
        hil: false,
        criteria: {
          EC1: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC4: {
            reasoning: 'Violated EC4',
            status: 'VIOLATED',
            quotes: [{ quote: 'Unmatched quote that previously had a false positive.', location: 'Page 1' }],
            needs_human: false,
          },
          EC5: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC6: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC7: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC8: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC9: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        },
      };

      db.prepare(`
        INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'COMPLETED', ?, ?)
      `).run(job2, projectId, runId, rec2, now, now);

      db.prepare(`
        INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, status, request_hash, raw_response_text, input_tokens, output_tokens, cost_usd, duration_ms, created_at)
        VALUES (?, ?, ?, ?, ?, 1, 'MOCK', 'mock-model', 'LOW', 'completed', 'h2', '{}', 10, 10, 0, 10, ?)
      `).run(call2, projectId, runId, job2, rec2, now);

      db.prepare(`
        INSERT INTO stage_results (
          id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json,
          decision, primary_code, all_codes_json, needs_human, needs_human_reasons_json,
          quote_checks_json, created_at
        ) VALUES (
          ?, ?, ?, ?, ?, 'STAGE_2', ?, '{}',
          'EXCLUDE', 'EC-4', '["EC-4"]', 0, '[]',
          '[{"criterionCode":"EC-4","quote":"Unmatched quote that previously had a false positive.","quoteVerified":true,"matchType":"FUZZY","similarityScore":0.95,"page":1}]',
          ?
        )
      `).run(sr2, projectId, runId, call2, rec2, JSON.stringify(payload2), now);
    })();
  } finally {
    db.close();
  }
}
