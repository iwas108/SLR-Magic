import crypto from 'node:crypto';
import Database from 'better-sqlite3';

export function seedM8ReportingData(dbPath: string, projectName: string): void {
  const db = new Database(dbPath);
  try {
    const project = db
      .prepare('SELECT id FROM projects WHERE name = ?')
      .get(projectName) as { id: string } | undefined;

    if (!project) {
      throw new Error(`Project "${projectName}" not found in database.`);
    }

    const projectId = project.id;
    const records = db
      .prepare('SELECT id, title, doi FROM records WHERE project_id = ?')
      .all(projectId) as Array<{ id: string; title: string; doi: string }>;

    if (records.length < 8) {
      throw new Error(`Expected at least 8 records for M8 seed, found ${records.length}`);
    }

    const recByDoi = new Map<string, { id: string; title: string; doi: string }>();
    for (const r of records) {
      recByDoi.set(r.doi.trim(), r);
    }
    const r1 = recByDoi.get('10.1109/M8.001') ?? records[0]!;
    const r2 = recByDoi.get('10.1016/M8.002') ?? records[1]!;
    const r3 = recByDoi.get('10.1016/M8.003') ?? records[2]!;
    const r4 = recByDoi.get('10.1109/M8.004') ?? records[3]!;
    const r5 = recByDoi.get('10.1016/M8.005') ?? records[4]!;
    const rWang = recByDoi.get('10.1016/M8.006') ?? records[5]!;
    const rAdams = recByDoi.get('10.1016/M8.007') ?? records[6]!;
    const rRoss = recByDoi.get('10.1109/M8.008') ?? records[7]!;

    const includedRecs = [r1, r2, r3, r4, r5];
    const now = '2026-10-20T12:00:00.000Z';

    db.transaction(() => {
      // 1. Prepared statements
      const insertDecision = db.prepare(`
        INSERT INTO human_decisions (
          id, project_id, record_id, stage, mode, decision, primary_code,
          all_codes_json, qa_scores_json, qa_total, qa_band, rationale, created_at
        ) VALUES (?, ?, ?, ?, 'STANDARD', ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertFile = db.prepare(`
        INSERT INTO files (
          id, project_id, record_id, relative_path, file_name, file_sha256,
          size_bytes, page_count, matched_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'MANUAL_UPLOAD', ?)
      `);
      const insertText = db.prepare(`
        INSERT INTO file_texts (
          id, project_id, file_id, page_number, text_raw, text_norm, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const insertRetrieval = db.prepare(`
        INSERT INTO retrieval_events (
          id, project_id, record_id, status, source, not_retrieved_reason,
          file_id, detail_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '{}', ?)
      `);

      // 2. Stage 1 decisions for DB records
      for (const rec of includedRecs) {
        insertDecision.run(crypto.randomUUID(), projectId, rec.id, 'STAGE_1', 'INCLUDE', null, '[]', null, null, null, 'Empirical edge twin', now);
      }
      insertDecision.run(crypto.randomUUID(), projectId, rWang.id, 'STAGE_1', 'EXCLUDE', 'EC-2', '["EC-2"]', null, null, null, 'Pure simulation without physical twin coupling', now);
      insertDecision.run(crypto.randomUUID(), projectId, rAdams.id, 'STAGE_1', 'EXCLUDE', 'EC-1', '["EC-1"]', null, null, null, 'Literature survey without empirical experimental evaluation', now);
      insertDecision.run(crypto.randomUUID(), projectId, rRoss.id, 'STAGE_1', 'INCLUDE', null, '[]', null, null, null, 'Potentially eligible edge twin trial', now);

      // 3. Retrieval for DB records (0-4 retrieved, rRoss paywalled)
      for (let i = 0; i < 5; i++) {
        const fileId = crypto.randomUUID();
        const sha = crypto.createHash('sha256').update(`paper-${i}`).digest('hex');
        insertFile.run(fileId, projectId, includedRecs[i]!.id, `files/m8-paper-${i + 1}.pdf`, `m8-paper-${i + 1}.pdf`, sha, 1048576, 10, now);
        insertText.run(crypto.randomUUID(), projectId, fileId, 1, `Empirical edge twin text ${i + 1}.`, `empirical edge twin text ${i + 1}.`, now);
        insertRetrieval.run(crypto.randomUUID(), projectId, includedRecs[i]!.id, 'RETRIEVED', 'LOCAL_FOLDER', null, fileId, now);
      }
      insertRetrieval.run(crypto.randomUUID(), projectId, rRoss.id, 'NOT_RETRIEVED', 'UNPAYWALL', 'PAYWALLED', null, now);

      // 4. Stage 2 and Stage 3 for DB records
      const qaBands: Array<'HIGH' | 'MODERATE' | 'LOW'> = ['HIGH', 'HIGH', 'MODERATE', 'LOW', 'HIGH'];
      for (let i = 0; i < 5; i++) {
        insertDecision.run(crypto.randomUUID(), projectId, includedRecs[i]!.id, 'STAGE_2', 'INCLUDE', null, '[]', null, null, null, 'Full-text confirms physical testbed', now);
        insertDecision.run(crypto.randomUUID(), projectId, includedRecs[i]!.id, 'STAGE_3', 'INCLUDE', null, '[]', '{"QA1":"1.0"}', qaBands[i] === 'HIGH' ? 7.0 : qaBands[i] === 'MODERATE' ? 5.0 : 3.0, qaBands[i], `${qaBands[i]} quality`, now);
      }

      // 5. Snowballing records (Other Methods: 1 included, 1 excluded Stage 2)
      const sbSearchId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, notes, created_at)
        VALUES (?, ?, 'Citation chasing', 'BACKWARD_CITATION', 'OTHER_METHODS', 'Manual citation chasing', '2026-10-20', 2, 'Backward citations from seeds', ?)
      `).run(sbSearchId, projectId, now);

      const sbBatchId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO import_batches (id, project_id, search_id, format, file_name, file_sha256, rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted, notes, created_at)
        VALUES (?, ?, ?, 'CSV', 'snowball.csv', ?, 2, 0, 0, 0, 2, 'Snowball batch', ?)
      `).run(sbBatchId, projectId, sbSearchId, crypto.randomBytes(32).toString('hex'), now);

      const insRow = db.prepare('INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_authors, raw_year, raw_doi, raw_row_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      const insRec = db.prepare('INSERT INTO records (id, project_id, title, title_norm, abstract, authors, year, doi, doi_norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      const insSrc = db.prepare("INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, created_at) VALUES (?, ?, ?, ?, ?, 'PRIMARY', ?)");

      const sb1 = { id: crypto.randomUUID(), rowId: crypto.randomUUID(), title: 'Snowball Citation Twin', doi: '10.1109/M8.SB1' };
      const sb2 = { id: crypto.randomUUID(), rowId: crypto.randomUUID(), title: 'Snowball Citation Simulation', doi: '10.1109/M8.SB2' };

      insRow.run(sb1.rowId, projectId, sbBatchId, 1, sb1.title, 'Nakamura, H.', '2025', sb1.doi, '{}', now);
      insRec.run(sb1.id, projectId, sb1.title, sb1.title.toLowerCase(), 'Hardware in the loop twin.', 'Nakamura, H.', 2025, sb1.doi, sb1.doi.toLowerCase(), now, now);
      insSrc.run(crypto.randomUUID(), projectId, sbBatchId, sb1.rowId, sb1.id, now);

      insRow.run(sb2.rowId, projectId, sbBatchId, 2, sb2.title, 'Schmidt, O.', '2025', sb2.doi, '{}', now);
      insRec.run(sb2.id, projectId, sb2.title, sb2.title.toLowerCase(), 'Pure simulation cited paper.', 'Schmidt, O.', 2025, sb2.doi, sb2.doi.toLowerCase(), now, now);
      insSrc.run(crypto.randomUUID(), projectId, sbBatchId, sb2.rowId, sb2.id, now);

      // Decisions & retrieval for snowball records
      insertDecision.run(crypto.randomUUID(), projectId, sb1.id, 'STAGE_1', 'INCLUDE', null, '[]', null, null, null, 'Edge twin cited study', now);
      insertDecision.run(crypto.randomUUID(), projectId, sb2.id, 'STAGE_1', 'INCLUDE', null, '[]', null, null, null, 'Cited simulation study', now);

      for (const sb of [sb1, sb2]) {
        const fid = crypto.randomUUID();
        const fsha = crypto.createHash('sha256').update(sb.doi).digest('hex');
        insertFile.run(fid, projectId, sb.id, `files/${sb.id}.pdf`, `${sb.id}.pdf`, fsha, 524288, 8, now);
        insertText.run(crypto.randomUUID(), projectId, fid, 1, `Full text for ${sb.title}`, `full text for ${sb.title}`, now);
        insertRetrieval.run(crypto.randomUUID(), projectId, sb.id, 'RETRIEVED', 'LOCAL_FOLDER', null, fid, now);
      }

      insertDecision.run(crypto.randomUUID(), projectId, sb1.id, 'STAGE_2', 'INCLUDE', null, '[]', null, null, null, 'Physical deployment verified', now);
      insertDecision.run(crypto.randomUUID(), projectId, sb1.id, 'STAGE_3', 'INCLUDE', null, '[]', '{"QA1":"1.0"}', 5.0, 'MODERATE', 'Moderate quality hardware evaluation', now);
      insertDecision.run(crypto.randomUUID(), projectId, sb2.id, 'STAGE_2', 'EXCLUDE', 'EC-6', '["EC-6"]', null, null, null, 'Lacks empirical edge deployment', now);

      // 6. Stage 4 coding records (5 DB + 1 snowball = 6 included)
      const allIncluded = [...includedRecs, { id: sb1.id }];
      const latencies: Array<'R' | 'M' | 'N'> = ['R', 'R', 'M', 'M', 'N', 'M'];
      const insertCoding = db.prepare(`
        INSERT INTO coding_records (
          id, project_id, record_id, coder_type, coder_id, codebook_version,
          codebook_sha256, prompt_template_id, prompt_hash, payload_json,
          validation_json, derived_json, status, superseded_by, created_at
        ) VALUES (?, ?, ?, 'MANUAL', 'seed-coder', '1.0.0', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'seed', 'seed', '{"fields":{},"evidence":[]}', '{}', ?, 'VALID', NULL, ?)
      `);

      for (let i = 0; i < allIncluded.length; i++) {
        insertCoding.run(
          crypto.randomUUID(),
          projectId,
          allIncluded[i]!.id,
          JSON.stringify({ status_LATENCY: latencies[i], status_FIDELITY: 'HIGH', status_SYNCHRONIZATION: 'BIDIRECTIONAL' }),
          now
        );
      }
    })();
  } finally {
    db.close();
  }
}
