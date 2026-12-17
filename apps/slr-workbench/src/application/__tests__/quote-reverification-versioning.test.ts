import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  CURRENT_EXTRACTOR_VERSION,
  CURRENT_VERIFIER_VERSION,
  reverifyRunQuotes,
} from '../use-cases/quote-reverification-use-cases';
import { deriveStage2ScreeningResult } from '@/domain/screening/stage2-deriver';
import type {
  QuoteCheckResult,
  Stage2CriterionAssessment,
  Stage2Payload,
} from '@/domain/screening/types';

describe('Quote Reverification Versioning & Audit (A2, A3)', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let protocolVersionId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-reverify-v-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const proj = createProject(container, {
      name: 'Reverification Versioning Test',
      description: 'Testing A2 and A3 verification parity and audit logging',
    });
    if (!proj.ok) throw new Error('Failed to create project');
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

  function makePayload(quote: string, status: 'VIOLATED' | 'NOT_VIOLATED' = 'VIOLATED'): Stage2Payload {
    const criteria: Record<string, Stage2CriterionAssessment> = {};
    for (const k of ['EC1', 'EC4', 'EC5', 'EC6', 'EC7', 'EC8', 'EC9'] as const) {
      if (k === 'EC4') {
        criteria[k] = {
          reasoning: 'Assessment criterion EC4',
          status,
          quotes: [{ quote, location: 'Page 1' }],
          needs_human: false,
        };
      } else {
        criteria[k] = {
          reasoning: 'Met criterion',
          status: 'NOT_VIOLATED',
          quotes: [],
          needs_human: false,
        };
      }
    }
    return {
      twin_label: 'NO_TWIN',
      hil: false,
      criteria: criteria as Stage2Payload['criteria'],
    };
  }

  it('A2: writes stored v1 checks into quote_verifications and logs audit event', async () => {
    seedRunAndRecord('rec-a2', 'run-a2');
    seedFileAndTexts('f-a2', 'rec-a2', 'Initial text', 'Accurate neural network classifications.');

    const quoteStr = 'Accurate neural network classifications.';
    const payload = makePayload(quoteStr);

    seedStage2Result({
      id: 'sr-a2',
      runId: 'run-a2',
      recordId: 'rec-a2',
      payload,
      needsHuman: 1,
      needsHumanReasons: ['UNVERIFIED_QUOTE'],
      quoteChecks: [
        {
          criterionCode: 'EC-4',
          quote: quoteStr,
          quoteVerified: false,
          matchType: 'UNVERIFIED',
          similarityScore: 0,
          page: null,
        },
      ],
    });

    const res = await reverifyRunQuotes(container, projectId, 'run-a2');
    expect(res.ok).toBe(true);

    // v1 verification can be read back unchanged
    const v1Checks = container.quoteVerifications.findVerificationsForStageResult(projectId, 'sr-a2', 1);
    expect(v1Checks.length).toBe(1);
    expect(v1Checks[0]?.verifierVersion).toBe(1);
    expect(v1Checks[0]?.extractorVersion).toBe(1);
    expect(v1Checks[0]?.quoteVerified).toBe(false);
    expect(v1Checks[0]?.matchType).toBe('UNVERIFIED');

    // v4 verification is also saved on the appended stage_results row
    const v2Checks = container.quoteVerifications.findVerificationsForRun(
      projectId,
      'run-a2',
      CURRENT_VERIFIER_VERSION
    );
    expect(v2Checks.length).toBe(1);
    expect(v2Checks[0]?.verifierVersion).toBe(CURRENT_VERIFIER_VERSION);
    expect(v2Checks[0]?.extractorVersion).toBe(CURRENT_EXTRACTOR_VERSION);
    expect(v2Checks[0]?.quoteVerified).toBe(true);
    expect(v2Checks[0]?.matchType).toBe('EXACT');

    // Audit event was logged with before/after counts and stageResultsBefore
    const events = container.auditEvents.listByProject(projectId);
    const revEvent = events.find((e) => e.eventType === 'QUOTE_REVERIFICATION_RUN');
    expect(revEvent).toBeDefined();
    const payloadParsed = JSON.parse(revEvent!.payloadJson);
    expect(payloadParsed.runId).toBe('run-a2');
    expect(payloadParsed.beforeAfterCounts.unverifiedToVerified).toBe(1);
    expect(payloadParsed.stageResultsBefore).toHaveLength(1);
    expect(payloadParsed.stageResultsBefore[0].stageResultId).toBe('sr-a2');
    expect(payloadParsed.stageResultsBefore[0].needsHuman).toBe(1);
  });

  it('A3: re-verify gives identical quote checks to runtime deriveStage2ScreeningResult', async () => {
    seedRunAndRecord('rec-a3', 'run-a3');
    const pageText = 'Edge computing pipelines achieved deterministic latency bounds.';
    seedFileAndTexts('f-a3', 'rec-a3', pageText, pageText);

    const quoteStr = 'Edge computing pipelines achieved deterministic latency bounds.';
    const payload = makePayload(quoteStr, 'NOT_VIOLATED');

    seedStage2Result({
      id: 'sr-a3',
      runId: 'run-a3',
      recordId: 'rec-a3',
      payload,
      needsHuman: 0,
      needsHumanReasons: [],
      quoteChecks: [
        {
          criterionCode: 'EC-4',
          quote: quoteStr,
          quoteVerified: true,
          matchType: 'EXACT',
          similarityScore: 1,
          page: 1,
        },
      ],
    });

    const res = await reverifyRunQuotes(container, projectId, 'run-a3');
    expect(res.ok).toBe(true);

    // Compute expected checks using the runtime function directly
    const fullText = `[Page 1]\n${pageText}`;
    const runtimeDerived = deriveStage2ScreeningResult({
      payload,
      fullText,
      pages: [{ pageNumber: 1, text: pageText }],
    });

    const srRow = container.sqlite
      .prepare('SELECT quote_checks_json FROM stage_results WHERE run_id = ? AND record_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
      .get('run-a3', 'rec-a3') as { quote_checks_json: string };
    const reverifiedChecks = JSON.parse(srRow.quote_checks_json) as QuoteCheckResult[];

    expect(reverifiedChecks).toEqual(runtimeDerived.quoteChecks);
  });
});

