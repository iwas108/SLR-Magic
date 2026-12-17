import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  CURRENT_VERIFIER_VERSION,
  reverifyRunQuotes,
} from '../use-cases/quote-reverification-use-cases';
import type {
  QuoteCheckResult,
  Stage2CriterionAssessment,
  Stage2Payload,
} from '@/domain/screening/types';

describe('Quote Reverification Use Cases (M5.10)', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;

  let protocolVersionId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-reverify-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const proj = createProject(container, {
      name: 'Quote Reverification Project',
      description: 'Testing M5.10 quote reverification behavior',
    });
    if (!proj.ok) throw new Error('Failed to create test project');
    projectId = proj.value.id;

    const pv = await seedProtocolFromDocs(container, projectId);
    if (!pv.ok) throw new Error('Failed to seed protocol from docs');
    protocolVersionId = pv.value.id;
  });

  afterEach(() => {
    container.close();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  function seedRunAndRecord(recordId: string, runId: string) {
    const now = new Date().toISOString();
    container.sqlite
      .prepare('INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(recordId, projectId, `Paper ${recordId}`, `paper ${recordId}`, 2024, 'Author', 'Venue', `10.1234/${recordId}`, now, now);
    container.sqlite
      .prepare('INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, status, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, total_jobs, prompt_sha256, schema_sha256, created_at) VALUES (?, ?, ?, \'STAGE_2\', \'FULL\', \'COMPLETED\', \'MOCK\', \'mock-model\', \'LOW\', 1, 0, 10, 1, \'promptsha\', \'schemasha\', ?)')
      .run(runId, projectId, protocolVersionId, now);
  }

  function seedStage2Result(params: {
    id: string; runId: string; recordId: string; payload: Stage2Payload;
    needsHuman: number; needsHumanReasons: string[]; quoteChecks: readonly QuoteCheckResult[];
  }) {
    const now = new Date().toISOString();
    container.sqlite
      .prepare('INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, \'COMPLETED\', ?, ?)')
      .run(`job-${params.id}`, projectId, params.runId, params.recordId, now, now);
    container.sqlite
      .prepare('INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, status, request_hash, raw_response_text, input_tokens, output_tokens, cost_usd, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, 1, \'MOCK\', \'mock-model\', \'LOW\', \'completed\', \'hash\', \'{}\', 10, 10, 0, 10, ?)')
      .run(`call-${params.id}`, projectId, params.runId, `job-${params.id}`, params.recordId, now);
    container.sqlite
      .prepare('INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, needs_human, needs_human_reasons_json, quote_checks_json, created_at) VALUES (?, ?, ?, ?, ?, \'STAGE_2\', ?, \'{}\', \'EXCLUDE\', \'EC-4\', \'["EC-4"]\', ?, ?, ?, ?)')
      .run(params.id, projectId, params.runId, `call-${params.id}`, params.recordId, JSON.stringify(params.payload), params.needsHuman, JSON.stringify(params.needsHumanReasons), JSON.stringify(params.quoteChecks), now);
  }

  function seedFileAndTexts(fileId: string, recordId: string, v1Text: string, v2Text?: string) {
    const now = new Date().toISOString();
    container.sqlite
      .prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, \'sha256dummy\', 1024, 1, \'MANUAL\', ?)')
      .run(fileId, projectId, recordId, `pdfs/${projectId}/${fileId}.pdf`, `${fileId}.pdf`, now);
    container.sqlite
      .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 1, ?, ?, ?)')
      .run(`${fileId}-p1-v1`, projectId, fileId, v1Text, v1Text, now);
    if (v2Text) {
      container.sqlite
        .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 2, ?, ?, ?)')
        .run(`${fileId}-p1-v2`, projectId, fileId, v2Text, v2Text, now);
    }
  }

  function makePayload(quote: string, needsHuman = false): Stage2Payload {
    const criteria: Record<string, Stage2CriterionAssessment> = {};
    for (const k of ['EC1', 'EC4', 'EC5', 'EC6', 'EC7', 'EC8', 'EC9'] as const) {
      criteria[k] = k === 'EC4'
        ? { reasoning: 'Violated criterion', status: 'VIOLATED', quotes: [{ quote, location: 'Page 1' }], needs_human: needsHuman }
        : { reasoning: 'Not violated', status: 'NOT_VIOLATED', quotes: [], needs_human: false };
    }
    return { twin_label: 'NO_TWIN', hil: false, criteria: criteria as Stage2Payload['criteria'] };
  }

  it('reports unverified -> verified upgrade and clears UNVERIFIED_QUOTE flag', async () => {
    seedRunAndRecord('rec1', 'run1');
    seedFileAndTexts('f1', 'rec1', 'Incomplete text.', 'Extensive classification profiles indicated strong baseline separation.');

    const quoteStr = 'Extensive classification profiles indicated strong baseline separation.';
    const payload = makePayload(quoteStr);

    seedStage2Result({
      id: 'sr1',
      runId: 'run1',
      recordId: 'rec1',
      payload,
      needsHuman: 1,
      needsHumanReasons: ['UNVERIFIED_QUOTE'],
      quoteChecks: [
        { criterionCode: 'EC-4', quote: quoteStr, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null },
      ],
    });

    const res = await reverifyRunQuotes(container, projectId, 'run1');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.unverifiedToVerified).toBe(1);
    expect(res.value.verifiedToUnverified).toBe(0);
    expect(res.value.recordsNeedingReviewBefore).toBe(1);
    expect(res.value.recordsNeedingReviewAfter).toBe(0);

    const srRows = container.sqlite.prepare('SELECT id, needs_human, needs_human_reasons_json FROM stage_results WHERE run_id = ? AND record_id = ? ORDER BY created_at DESC, rowid DESC').all('run1', 'rec1') as Array<{ id: string; needs_human: number; needs_human_reasons_json: string }>;
    expect(srRows).toHaveLength(2);
    expect(srRows[0]?.needs_human).toBe(0);
    expect(JSON.parse(srRows[0]?.needs_human_reasons_json ?? '[]')).toEqual([]);
    expect(srRows[1]?.id).toBe('sr1');
    expect(srRows[1]?.needs_human).toBe(1);

    const qvRows = container.quoteVerifications.findLatestForStageResult(projectId, srRows[0]!.id);
    expect(qvRows).toHaveLength(1);
    expect(qvRows[0]!.quoteVerified).toBe(true);
    expect(qvRows[0]!.verifierVersion).toBe(CURRENT_VERIFIER_VERSION);
  });

  it('reports verified -> unverified downgrade and flags record for review', async () => {
    seedRunAndRecord('rec2', 'run2');
    seedFileAndTexts('f2', 'rec2', 'Old text', 'Completely different text without the words.');

    const quoteStr = 'Unmatched quote that previously had a false positive verified status.';
    const payload = makePayload(quoteStr);

    seedStage2Result({
      id: 'sr2',
      runId: 'run2',
      recordId: 'rec2',
      payload,
      needsHuman: 0,
      needsHumanReasons: [],
      quoteChecks: [
        { criterionCode: 'EC-4', quote: quoteStr, quoteVerified: true, matchType: 'FUZZY', similarityScore: 0.95, page: 1 },
      ],
    });

    const res = await reverifyRunQuotes(container, projectId, 'run2');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.verifiedToUnverified).toBe(1);
    expect(res.value.recordsNeedingReviewBefore).toBe(0);
    expect(res.value.recordsNeedingReviewAfter).toBe(1);

    const sr = container.sqlite.prepare('SELECT needs_human, needs_human_reasons_json FROM stage_results WHERE run_id = ? AND record_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get('run2', 'rec2') as { needs_human: number; needs_human_reasons_json: string };
    expect(sr.needs_human).toBe(1);
    expect(JSON.parse(sr.needs_human_reasons_json)).toContain('UNVERIFIED_QUOTE');
  });

  it('preserves CRITERION_NEEDS_HUMAN when UNVERIFIED_QUOTE is resolved', async () => {
    seedRunAndRecord('rec3', 'run3');
    seedFileAndTexts('f3', 'rec3', 'Text', 'Extensive classification profiles indicated strong baseline separation.');

    const quoteStr = 'Extensive classification profiles indicated strong baseline separation.';
    const payload = makePayload(quoteStr, true);

    seedStage2Result({
      id: 'sr3',
      runId: 'run3',
      recordId: 'rec3',
      payload,
      needsHuman: 1,
      needsHumanReasons: ['UNVERIFIED_QUOTE', 'CRITERION_NEEDS_HUMAN'],
      quoteChecks: [
        { criterionCode: 'EC-4', quote: quoteStr, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null },
      ],
    });

    const res = await reverifyRunQuotes(container, projectId, 'run3');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.recordsNeedingReviewBefore).toBe(1);
    expect(res.value.recordsNeedingReviewAfter).toBe(1);

    const sr = container.sqlite.prepare('SELECT needs_human, needs_human_reasons_json FROM stage_results WHERE run_id = ? AND record_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get('run3', 'rec3') as { needs_human: number; needs_human_reasons_json: string };
    expect(sr.needs_human).toBe(1);
    const reasons = JSON.parse(sr.needs_human_reasons_json);
    expect(reasons).not.toContain('UNVERIFIED_QUOTE');
    expect(reasons).toContain('CRITERION_NEEDS_HUMAN');
  });

  it('is idempotent on subsequent executions', async () => {
    seedRunAndRecord('rec4', 'run4');
    seedFileAndTexts('f4', 'rec4', 'Text', 'Extensive classification profiles indicated strong baseline separation.');

    const quoteStr = 'Extensive classification profiles indicated strong baseline separation.';
    const payload = makePayload(quoteStr);

    seedStage2Result({
      id: 'sr4',
      runId: 'run4',
      recordId: 'rec4',
      payload,
      needsHuman: 1,
      needsHumanReasons: ['UNVERIFIED_QUOTE'],
      quoteChecks: [
        { criterionCode: 'EC-4', quote: quoteStr, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null },
      ],
    });

    const firstRun = await reverifyRunQuotes(container, projectId, 'run4');
    expect(firstRun.ok).toBe(true);
    if (!firstRun.ok) return;
    expect(firstRun.value.unverifiedToVerified).toBe(1);

    const countBefore = (container.sqlite.prepare('SELECT COUNT(*) as c FROM quote_verifications').get() as { c: number }).c;

    const secondRun = await reverifyRunQuotes(container, projectId, 'run4');
    expect(secondRun.ok).toBe(true);
    if (!secondRun.ok) return;
    expect(secondRun.value.unverifiedToVerified).toBe(0);
    expect(secondRun.value.unchanged).toBe(1);

    const countAfter = (container.sqlite.prepare('SELECT COUNT(*) as c FROM quote_verifications').get() as { c: number }).c;
    expect(countAfter).toBe(countBefore);
  });

  it('supports batching via offset/limit, resumes idempotently, and reports matchBreakdown and failures (Item 8)', async () => {
    process.env.SLR_PDF_ROOT = tempDir;
    try {
      const now = new Date().toISOString();
      container.sqlite
        .prepare('INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, status, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, total_jobs, prompt_sha256, schema_sha256, created_at) VALUES (?, ?, ?, \'STAGE_2\', \'FULL\', \'COMPLETED\', \'MOCK\', \'mock-model\', \'LOW\', 1, 0, 10, 2, \'promptsha\', \'schemasha\', ?)')
        .run('run-batch', projectId, protocolVersionId, now);

      for (const id of ['rec-b1', 'rec-b2']) {
        container.sqlite
          .prepare('INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, projectId, `Paper ${id}`, `paper ${id}`, 2024, 'Author', 'Venue', `10.1234/${id}`, now, now);
      }

      // f-b1 has v2 text; f-b2 has only v1 text and is missing on disk
      seedFileAndTexts('f-b1', 'rec-b1', 'Old', 'Extensive classification profiles indicated strong baseline separation.');
      seedFileAndTexts('f-b2', 'rec-b2', 'Fallback v1 text with missing pdf on disk.');

      const quoteStr = 'Extensive classification profiles indicated strong baseline separation.';
      seedStage2Result({
        id: 'sr-b1', runId: 'run-batch', recordId: 'rec-b1', payload: makePayload(quoteStr),
        needsHuman: 1, needsHumanReasons: ['UNVERIFIED_QUOTE'],
        quoteChecks: [{ criterionCode: 'EC-4', quote: quoteStr, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }],
      });
      seedStage2Result({
        id: 'sr-b2', runId: 'run-batch', recordId: 'rec-b2', payload: makePayload(quoteStr),
        needsHuman: 1, needsHumanReasons: ['UNVERIFIED_QUOTE'],
        quoteChecks: [{ criterionCode: 'EC-4', quote: quoteStr, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }],
      });

      const deps = {
        ...container,
        extractPdfPages: async () => ({ pages: [] }),
      };

      const batch1 = await reverifyRunQuotes(deps, projectId, 'run-batch', { offset: 0, limit: 1 });
      expect(batch1.ok).toBe(true);
      if (!batch1.ok) return;
      expect(batch1.value.totalStageResults).toBe(2);
      expect(batch1.value.processedCount).toBe(1);
      expect(batch1.value.matchBreakdown?.exact).toBe(1);

      // Second full call resumes: sr-b1 is already verified so only sr-b2 is newly processed
      const fullResume = await reverifyRunQuotes(deps, projectId, 'run-batch');
      expect(fullResume.ok).toBe(true);
      if (!fullResume.ok) return;
      expect(fullResume.value.unchanged).toBe(2); // sr-b1 (already v2) + sr-b2 (remains unverified)
      expect(fullResume.value.failures).toHaveLength(1);
      expect(fullResume.value.failures?.[0]?.reason).toBe('missing on disk');
    } finally {
      delete process.env.SLR_PDF_ROOT;
    }
  });
});
