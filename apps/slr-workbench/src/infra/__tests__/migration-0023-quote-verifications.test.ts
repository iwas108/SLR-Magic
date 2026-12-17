import { describe, expect, it } from 'vitest';
import { createDatabaseHandle } from '@/infra/db/connection';
import { runMigrationsWithAutoBackup } from '@/infra/db/migrate';

describe('Migration 0023 quote verifications', () => {
  it('applies migration 0023, creates quote_verifications table and extractor_version column', async () => {
    const handle = createDatabaseHandle(':memory:');
    try {
      await runMigrationsWithAutoBackup(handle);

      // 1. Column presence check on file_texts
      const fileTextCols = handle.sqlite
        .prepare('PRAGMA table_info(file_texts)')
        .all() as Array<{ name: string; type: string }>;
      const fileTextColNames = new Set(fileTextCols.map((c) => c.name));
      expect(fileTextColNames.has('extractor_version')).toBe(true);

      // 2. Table presence check on quote_verifications
      const quoteVerifCols = handle.sqlite
        .prepare('PRAGMA table_info(quote_verifications)')
        .all() as Array<{ name: string; type: string }>;
      const quoteVerifColNames = new Set(quoteVerifCols.map((c) => c.name));
      expect(quoteVerifColNames.has('id')).toBe(true);
      expect(quoteVerifColNames.has('project_id')).toBe(true);
      expect(quoteVerifColNames.has('stage_result_id')).toBe(true);
      expect(quoteVerifColNames.has('criterion_code')).toBe(true);
      expect(quoteVerifColNames.has('quote_index')).toBe(true);
      expect(quoteVerifColNames.has('verifier_version')).toBe(true);
      expect(quoteVerifColNames.has('extractor_version')).toBe(true);
      expect(quoteVerifColNames.has('match_type')).toBe(true);
      expect(quoteVerifColNames.has('quote_verified')).toBe(true);
      expect(quoteVerifColNames.has('similarity_score')).toBe(true);
      expect(quoteVerifColNames.has('page')).toBe(true);
      expect(quoteVerifColNames.has('match_start')).toBe(true);
      expect(quoteVerifColNames.has('match_end')).toBe(true);
      expect(quoteVerifColNames.has('created_at')).toBe(true);

      // 3. Index presence check
      const rows = handle.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .all() as { name: string }[];
      const indexNames = new Set(rows.map((r) => r.name));
      expect(indexNames.has('idx_quote_verifications_project_stage_result')).toBe(true);
      expect(indexNames.has('idx_quote_verifications_lookup')).toBe(true);
      expect(indexNames.has('idx_quote_verifications_scope')).toBe(true);
      expect(indexNames.has('idx_file_texts_project_file_ver')).toBe(true);

      // 4. Test multi-version file_texts insertion (v1 and v2 on same page)
      const now = new Date().toISOString();
      handle.sqlite
        .prepare(
          'INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run('p1', 'Quote Verif Project', 'Testing 0023', now, now);

      handle.sqlite
        .prepare(
          `INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('rec-1', 'p1', 'Test Title', 'test title', 2024, 'Author A', 'Venue A', '10.1001/a', now, now);

      handle.sqlite
        .prepare(
          `INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('f-1', 'p1', 'rec-1', 'pdfs/rec-1.pdf', 'rec-1.pdf', 'sha-1', 1024, 1, 'MANUAL', now);

      // Insert v1 text
      handle.sqlite
        .prepare(
          `INSERT INTO file_texts (id, project_id, file_id, page_number, text_raw, text_norm, extractor_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('ft-1', 'p1', 'f-1', 1, 'v1 text', 'v1 text', 1, now);

      // Insert v2 text for same page without unique conflict
      handle.sqlite
        .prepare(
          `INSERT INTO file_texts (id, project_id, file_id, page_number, text_raw, text_norm, extractor_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('ft-2', 'p1', 'f-1', 1, 'v2 text', 'v2 text', 2, now);

      const fileTexts = handle.sqlite
        .prepare('SELECT id, extractor_version FROM file_texts WHERE file_id = ? ORDER BY extractor_version')
        .all('f-1') as Array<{ id: string; extractor_version: number }>;
      expect(fileTexts).toHaveLength(2);
      expect(fileTexts[0]!.extractor_version).toBe(1);
      expect(fileTexts[1]!.extractor_version).toBe(2);

      // 5. Test quote_verifications row insertion
      handle.sqlite
        .prepare(
          `INSERT INTO protocol_versions (id, project_id, version_number, semver, status, criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json, content_sha256, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('pv-1', 'p1', 1, '1.0.0', 'FROZEN', '[]', '{}', '{}', '{}', '{}', 'sha-proto', now);

      handle.sqlite
        .prepare(
          `INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, status, total_jobs, prompt_sha256, schema_sha256, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('run-1', 'p1', 'pv-1', 'STAGE_2', 'SCREENING', 'MOCK', 'mock-model', 'LOW', 1, 0, 10, 'COMPLETED', 1, 'p-sha', 's-sha', now);

      handle.sqlite
        .prepare(
          `INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run('job-1', 'p1', 'run-1', 'rec-1', 'COMPLETED', now, now);

      handle.sqlite
        .prepare(
          `INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, status, request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cost_usd, duration_ms, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('llm-1', 'p1', 'run-1', 'job-1', 'rec-1', 1, 'MOCK', 'mock-model', 'LOW', 'completed', 'hash-1', '{}', 100, 50, 0, 0.01, 100, now);

      handle.sqlite
        .prepare(
          `INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, needs_human, needs_human_reasons_json, quote_checks_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('sr-1', 'p1', 'run-1', 'llm-1', 'rec-1', 'STAGE_2', '{}', '{}', 'EXCLUDE', 0, '[]', '[]', now);

      handle.sqlite
        .prepare(
          `INSERT INTO quote_verifications (id, project_id, stage_result_id, criterion_code, quote_index, verifier_version, extractor_version, match_type, quote_verified, similarity_score, page, match_start, match_end, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run('qv-1', 'p1', 'sr-1', 'EC-1', 0, 2, 2, 'EXACT', 1, 1.0, 1, 10, 35, now);

      const verifs = handle.sqlite
        .prepare('SELECT id, criterion_code, match_type, quote_verified FROM quote_verifications WHERE stage_result_id = ?')
        .all('sr-1') as Array<{ id: string; criterion_code: string; match_type: string; quote_verified: number }>;
      expect(verifs).toHaveLength(1);
      expect(verifs[0]!.criterion_code).toBe('EC-1');
      expect(verifs[0]!.quote_verified).toBe(1);
    } finally {
      handle.sqlite.close();
    }
  });
});
