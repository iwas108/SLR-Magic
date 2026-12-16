import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  CURRENT_VERIFIER_VERSION,
  previewRunQuoteReverification,
  reverifyRunQuotes,
} from '../use-cases/quote-reverification-use-cases';
import { normalizeTextForQuoteMatch } from '@/domain/screening/quote-text-normalizer';
import { matchQuoteInFullText } from '@/domain/screening/quote-verifier';
import type { QuoteCheckResult, Stage2CriterionAssessment, Stage2Payload } from '@/domain/screening/types';

describe('M5.11.1 Quote Reverification Provenance (A1, A2, A3)', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let protocolVersionId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m511-test-'));
    container = await createContainer({ dbPath: path.join(tempDir, 'test.db'), backupDir: path.join(tempDir, 'backups') });
    const proj = createProject(container, { name: 'M5.11.1 Provenance Project', description: 'Testing A1-A3 rules' });
    if (!proj.ok) throw new Error('Failed to create test project');
    projectId = proj.value.id;
    const pv = await seedProtocolFromDocs(container, projectId);
    if (!pv.ok) throw new Error('Failed to seed protocol from docs');
    protocolVersionId = pv.value.id;
  });

  afterEach(() => {
    container.close();
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  function seedRunAndRecord(recordId: string, runId: string) {
    const now = new Date().toISOString();
    container.sqlite.prepare('INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(recordId, projectId, `Paper ${recordId}`, `paper ${recordId}`, 2024, 'Author', 'Venue', `10.1234/${recordId}`, now, now);
    container.sqlite.prepare('INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, status, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, total_jobs, prompt_sha256, schema_sha256, created_at) VALUES (?, ?, ?, \'STAGE_2\', \'FULL\', \'COMPLETED\', \'MOCK\', \'mock-model\', \'LOW\', 1, 0, 10, 1, \'promptsha\', \'schemasha\', ?)').run(runId, projectId, protocolVersionId, now);
  }

  function seedStage2Result(params: { id: string; runId: string; recordId: string; payload: Stage2Payload; needsHuman: number; needsHumanReasons: string[]; quoteChecks: readonly QuoteCheckResult[] }) {
    const now = new Date().toISOString();
    container.sqlite.prepare('INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, \'COMPLETED\', ?, ?)').run(`job-${params.id}`, projectId, params.runId, params.recordId, now, now);
    container.sqlite.prepare('INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, status, request_hash, raw_response_text, input_tokens, output_tokens, cost_usd, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, 1, \'MOCK\', \'mock-model\', \'LOW\', \'completed\', \'hash\', \'{}\', 10, 10, 0, 10, ?)').run(`call-${params.id}`, projectId, params.runId, `job-${params.id}`, params.recordId, now);
    container.sqlite.prepare('INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, needs_human, needs_human_reasons_json, quote_checks_json, created_at) VALUES (?, ?, ?, ?, ?, \'STAGE_2\', ?, \'{}\', \'EXCLUDE\', \'EC-4\', \'["EC-4"]\', ?, ?, ?, ?)').run(params.id, projectId, params.runId, `call-${params.id}`, params.recordId, JSON.stringify(params.payload), params.needsHuman, JSON.stringify(params.needsHumanReasons), JSON.stringify(params.quoteChecks), now);
  }

  function seedFileAndTexts(fileId: string, recordId: string, v1Text: string) {
    const now = new Date().toISOString();
    container.sqlite.prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, \'sha256dummy\', 1024, 1, \'MANUAL\', ?)').run(fileId, projectId, recordId, `pdfs/${projectId}/${fileId}.pdf`, `${fileId}.pdf`, now);
    container.sqlite.prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 1, ?, ?, ?)').run(`${fileId}-p1-v1`, projectId, fileId, v1Text, v1Text, now);
  }

  function makePayload(quote: string): Stage2Payload {
    const criteria: Record<string, Stage2CriterionAssessment> = {};
    for (const k of ['EC1', 'EC4', 'EC5', 'EC6', 'EC7', 'EC8', 'EC9'] as const) {
      criteria[k] = k === 'EC4'
        ? { reasoning: 'Violated criterion', status: 'VIOLATED', quotes: [{ quote, location: 'Page 1' }], needs_human: false }
        : { reasoning: 'Not violated', status: 'NOT_VIOLATED', quotes: [], needs_human: false };
    }
    return { twin_label: 'NO_TWIN', hil: false, criteria: criteria as Stage2Payload['criteria'] };
  }

  it('A1: pins CURRENT_VERIFIER_VERSION = 4 with normaliser and matcher baseline pairs', () => {
    expect(CURRENT_VERIFIER_VERSION).toBe(4);
    expect(normalizeTextForQuoteMatch('real-time telemetry')).toBe('realtime telemetry');
    expect(normalizeTextForQuoteMatch('inter-operative')).toBe('interoperative');
    expect(normalizeTextForQuoteMatch('state-of-the-art')).toBe('stateoftheart');
    expect(normalizeTextForQuoteMatch('e\u0D75ective di\u0D75usion coe\u0D75icient')).toBe('effective diffusion coefficient');
    expect(normalizeTextForQuoteMatch('x ¼ 5')).toBe('x = 5');
    expect(normalizeTextForQuoteMatch('\uFB00 \uFB01 \uFB02 \uFB03 \uFB04 \uFB05 \uFB06')).toBe('ff fi fl ffi ffl st st');
    expect(normalizeTextForQuoteMatch('multi\u00ADstep')).toBe('multistep');
    expect(normalizeTextForQuoteMatch('classifi-\ncation')).toBe('classification');

    const m1 = matchQuoteInFullText({ quote: 'The controller processes real-time telemetry.', sourceText: '[Page 1]\nThe controller processes real-\ntime telemetry.' });
    expect(m1.quoteVerified).toBe(true);
    expect(m1.matchType).toBe('EXACT');
    const m2 = matchQuoteInFullText({ quote: 'The controller processes real-time telemetry.', sourceText: '[Page 1]\nThe controller processes realtime telemetry.' });
    expect(m2.quoteVerified).toBe(true);
    expect(m2.matchType).toBe('EXACT');
    const m3 = matchQuoteInFullText({ quote: 'The effective diffusion coefficient remained constant.', sourceText: '[Page 1]\nThe e\u0D75ective di\u0D75usion coe\u0D75icient remained constant.' });
    expect(m3.quoteVerified).toBe(true);
    expect(m3.matchType).toBe('EXACT');
  });

  it('A2: re-extraction fails -> rows have extractor_version = 1, and fallback count is 1', async () => {
    seedRunAndRecord('rec-fb', 'run-fb');
    seedFileAndTexts('f-fb', 'rec-fb', 'The fallback v1 text containing target keywords.');
    const quoteStr = 'The fallback v1 text containing target keywords.';
    seedStage2Result({
      id: 'sr-fb', runId: 'run-fb', recordId: 'rec-fb', payload: makePayload(quoteStr),
      needsHuman: 1, needsHumanReasons: ['UNVERIFIED_QUOTE'],
      quoteChecks: [{ criterionCode: 'EC-4', quote: quoteStr, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }],
    });

    const res = await reverifyRunQuotes({ ...container, extractPdfPages: async () => ({ pages: [] }) }, projectId, 'run-fb');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.fallbackCount).toBe(1);
    expect(res.value.verifierVersion).toBe(4);
    expect(res.value.failures).toHaveLength(1);
    expect(res.value.failures?.[0]?.reason).toBe('missing on disk');

    const rows = container.quoteVerifications.findLatestForRun(projectId, 'run-fb');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.verifierVersion).toBe(4);
    expect(rows[0]?.extractorVersion).toBe(1);
    expect(rows[0]?.quoteVerified).toBe(true);
  });

  it('A2: file on disk fails extraction -> rows have extractor_version = 1, and fallback count is 1', async () => {
    process.env.SLR_PDF_ROOT = tempDir;
    try {
      seedRunAndRecord('rec-fb2', 'run-fb2');
      const pdfDiskPath = path.join(tempDir, 'pdfs', projectId, 'f-fb2.pdf');
      fs.mkdirSync(path.dirname(pdfDiskPath), { recursive: true });
      fs.writeFileSync(pdfDiskPath, '%PDF-1.4 dummy corrupted content');
      seedFileAndTexts('f-fb2', 'rec-fb2', 'Content from v1 fallback text layer.');
      const quoteStr = 'Content from v1 fallback text layer.';
      seedStage2Result({
        id: 'sr-fb2', runId: 'run-fb2', recordId: 'rec-fb2', payload: makePayload(quoteStr),
        needsHuman: 1, needsHumanReasons: ['UNVERIFIED_QUOTE'],
        quoteChecks: [{ criterionCode: 'EC-4', quote: quoteStr, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }],
      });

      const res = await reverifyRunQuotes({ ...container, extractPdfPages: async () => { throw new Error('Worker crash'); } }, projectId, 'run-fb2');
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.value.fallbackCount).toBe(1);
      expect(res.value.failures).toHaveLength(1);
      expect(res.value.failures?.[0]?.reason).toBe('extraction error');

      const rows = container.quoteVerifications.findLatestForRun(projectId, 'run-fb2');
      expect(rows).toHaveLength(1);
      expect(rows[0]?.verifierVersion).toBe(4);
      expect(rows[0]?.extractorVersion).toBe(1);
    } finally {
      delete process.env.SLR_PDF_ROOT;
    }
  });

  it('A3: stage result whose latest verification used v1 text is re-checked once v2 text exists even at verifier v4', async () => {
    seedRunAndRecord('rec-a3-reverify', 'run-a3-reverify');
    seedFileAndTexts('f-a3-rev', 'rec-a3-reverify', 'Initial incomplete v1 text without quote.');
    const quoteStr = 'Distinctive neural patterns emerged under high-frequency stimulation.';
    seedStage2Result({
      id: 'sr-a3-rev', runId: 'run-a3-reverify', recordId: 'rec-a3-reverify', payload: makePayload(quoteStr),
      needsHuman: 1, needsHumanReasons: ['UNVERIFIED_QUOTE'],
      quoteChecks: [{ criterionCode: 'EC-4', quote: quoteStr, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }],
    });

    const firstRes = await reverifyRunQuotes(container, projectId, 'run-a3-reverify');
    expect(firstRes.ok).toBe(true);
    if (!firstRes.ok) return;
    expect(firstRes.value.fallbackCount).toBe(1);

    const rowsAfterFirst = container.quoteVerifications.findLatestForRun(projectId, 'run-a3-reverify');
    expect(rowsAfterFirst[0]?.verifierVersion).toBe(4);
    expect(rowsAfterFirst[0]?.extractorVersion).toBe(1);
    expect(rowsAfterFirst[0]?.quoteVerified).toBe(false);

    const preview1 = await previewRunQuoteReverification(container, projectId, 'run-a3-reverify');
    expect(preview1.ok && preview1.value.alreadyReverifiedCount).toBe(1);

    const idempotentRes = await reverifyRunQuotes(container, projectId, 'run-a3-reverify');
    expect(idempotentRes.ok && idempotentRes.value.unchanged).toBe(1);

    container.sqlite.prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 2, ?, ?, ?)').run(
      'f-a3-rev-p1-v2', projectId, 'f-a3-rev',
      'Distinctive neural patterns emerged under high-frequency stimulation.',
      'Distinctive neural patterns emerged under high-frequency stimulation.',
      new Date().toISOString()
    );

    const preview2 = await previewRunQuoteReverification(container, projectId, 'run-a3-reverify');
    expect(preview2.ok && preview2.value.alreadyReverifiedCount).toBe(0);

    const secondRes = await reverifyRunQuotes(container, projectId, 'run-a3-reverify');
    expect(secondRes.ok).toBe(true);
    if (!secondRes.ok) return;
    expect(secondRes.value.unverifiedToVerified).toBe(1);
    expect(secondRes.value.fallbackCount).toBe(0);

    const rowsAfterSecond = container.quoteVerifications.findLatestForRun(projectId, 'run-a3-reverify');
    expect(rowsAfterSecond[0]?.verifierVersion).toBe(4);
    expect(rowsAfterSecond[0]?.extractorVersion).toBe(2);
    expect(rowsAfterSecond[0]?.quoteVerified).toBe(true);

    const srRow = container.sqlite.prepare('SELECT needs_human, needs_human_reasons_json FROM stage_results WHERE run_id = ? AND record_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get('run-a3-reverify', 'rec-a3-reverify') as { needs_human: number; needs_human_reasons_json: string };
    expect(srRow.needs_human).toBe(0);
    expect(JSON.parse(srRow.needs_human_reasons_json)).toEqual([]);

    const thirdRes = await reverifyRunQuotes(container, projectId, 'run-a3-reverify');
    expect(thirdRes.ok && thirdRes.value.unchanged).toBe(1);
  });

  it('A3: countAlreadyReverifiedStageResults correctly inspects only the latest file when a record has multiple attached files', async () => {
    seedRunAndRecord('rec-multi-file', 'run-multi-file');
    const oldTime = new Date('2026-01-01T10:00:00.000Z').toISOString();
    container.sqlite.prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('f-old', projectId, 'rec-multi-file', `pdfs/${projectId}/f-old.pdf`, 'f-old.pdf', 'sha-old', 100, 1, 'MANUAL', oldTime);
    container.sqlite.prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 2, ?, ?, ?)').run('f-old-p1-v2', projectId, 'f-old', 'Old file v2 text', 'Old file v2 text', oldTime);

    const newTime = new Date('2026-01-02T10:00:00.000Z').toISOString();
    container.sqlite.prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('f-new', projectId, 'rec-multi-file', `pdfs/${projectId}/f-new.pdf`, 'f-new.pdf', 'sha-new', 100, 1, 'MANUAL', newTime);
    container.sqlite.prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 1, ?, ?, ?)').run('f-new-p1-v1', projectId, 'f-new', 'New file fallback v1 text', 'New file fallback v1 text', newTime);

    const quoteStr = 'New file fallback v1 text';
    seedStage2Result({
      id: 'sr-multi', runId: 'run-multi-file', recordId: 'rec-multi-file', payload: makePayload(quoteStr),
      needsHuman: 0, needsHumanReasons: [],
      quoteChecks: [{ criterionCode: 'EC-4', quote: quoteStr, quoteVerified: true, matchType: 'EXACT', similarityScore: 1, page: 1 }],
    });

    container.quoteVerifications.saveVerifications(projectId, [{
      projectId, stageResultId: 'sr-multi', criterionCode: 'EC-4', quoteIndex: 0,
      verifierVersion: 4, extractorVersion: 1, matchType: 'EXACT', quoteVerified: true,
      similarityScore: 1, page: 1, matchStart: null, matchEnd: null,
    }]);

    const preview1 = await previewRunQuoteReverification(container, projectId, 'run-multi-file');
    expect(preview1.ok && preview1.value.alreadyReverifiedCount).toBe(1);

    const rev1 = await reverifyRunQuotes(container, projectId, 'run-multi-file');
    expect(rev1.ok && rev1.value.unchanged).toBe(1);

    container.sqlite.prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 2, ?, ?, ?)').run('f-new-p1-v2', projectId, 'f-new', 'New file fallback v1 text', 'New file fallback v1 text', new Date().toISOString());

    const preview2 = await previewRunQuoteReverification(container, projectId, 'run-multi-file');
    expect(preview2.ok && preview2.value.alreadyReverifiedCount).toBe(0);

    const rev2 = await reverifyRunQuotes(container, projectId, 'run-multi-file');
    expect(rev2.ok).toBe(true);
    const latestRows = container.quoteVerifications.findLatestForRun(projectId, 'run-multi-file');
    expect(latestRows[0]?.extractorVersion).toBe(2);
  });
});
