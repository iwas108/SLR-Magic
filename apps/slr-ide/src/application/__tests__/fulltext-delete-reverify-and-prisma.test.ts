import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import {
  attachManualFullText,
  deleteFullTextFile,
} from '@/application/use-cases/fulltext-use-cases';
import { reverifyRunQuotes } from '@/application/use-cases/quote-reverification-use-cases';
import { getPrismaFlowDiagram } from '@/application/use-cases/reporting-use-cases';
import { generateUlid } from '@/domain/shared/ulid';

describe('Delete PDF — quote reverification skipping and PRISMA reconciliation', () => {
  let tmpDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;
  let origPdfRoot: string | undefined;

  beforeAll(async () => {
    origPdfRoot = process.env.SLR_PDF_ROOT;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-delete-reverify-prisma-'));
    process.env.SLR_PDF_ROOT = tmpDir;

    container = await createContainer({
      dbPath: path.join(tmpDir, 'test.db'),
      backupDir: path.join(tmpDir, 'backups'),
    });

    const p = createProject(container, { name: 'Delete Reverify PRISMA Test' });
    if (!p.ok) throw new Error('Failed to create project');
    projectId = p.value.id;

    const seed = seedProtocolFromDocs(container, projectId);
    if (!seed.ok) throw new Error('Failed to seed protocol');
    const frz = freezeProtocol(container, projectId, seed.value.id);
    if (!frz.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = frz.value.id;
  });

  afterAll(() => {
    container.close();
    if (origPdfRoot !== undefined) {
      process.env.SLR_PDF_ROOT = origPdfRoot;
    } else {
      delete process.env.SLR_PDF_ROOT;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('quote re-verification skips records with deleted PDF and keeps existing verified status without downgrade', async () => {
    const recRes = createManualRecord(container, projectId, {
      title: 'Quote Reverify Paper',
      authors: 'Author, Q.',
      year: '2026',
    });
    if (!recRes.ok) throw new Error('create record failed');
    const recordId = recRes.value.recordId!;

    const runId = generateUlid(container.clock.nowMs(), container.clock.randomBytes(10));
    const now = new Date().toISOString();
    container.sqlite
      .prepare(
        'INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, status, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, total_jobs, prompt_sha256, schema_sha256, created_at) VALUES (?, ?, ?, \'STAGE_2\', \'FULL\', \'COMPLETED\', \'MOCK\', \'mock-model\', \'LOW\', 1, 0, 10, 1, \'promptsha\', \'schemasha\', ?)'
      )
      .run(runId, projectId, frozenProtocolId, now);

    const attach = await attachManualFullText(container, projectId, {
      recordId,
      fileName: 'reverify_doc.pdf',
      rawContent: '%PDF-1.4\nExact quoted text content',
    });
    expect(attach.ok).toBe(true);
    if (!attach.ok) return;
    const fileId = attach.value.file.id;

    const srId = generateUlid(container.clock.nowMs(), container.clock.randomBytes(10));
    const callId = `call-${srId}`;
    container.sqlite
      .prepare(
        'INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES (\'job-1\', ?, ?, ?, \'COMPLETED\', ?, ?)'
      )
      .run(projectId, runId, recordId, now, now);

    container.sqlite
      .prepare(
        'INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, status, request_hash, raw_response_text, input_tokens, output_tokens, cost_usd, duration_ms, created_at) VALUES (?, ?, ?, \'job-1\', ?, 1, \'MOCK\', \'mock-model\', \'LOW\', \'completed\', \'hash\', \'{}\', 10, 10, 0, 10, ?)'
      )
      .run(callId, projectId, runId, recordId, now);

    container.sqlite
      .prepare(
        'INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, needs_human, needs_human_reasons_json, quote_checks_json, created_at) VALUES (?, ?, ?, ?, ?, \'STAGE_2\', ?, \'{}\', \'INCLUDE\', null, \'[]\', 0, \'[]\', \'[]\', ?)'
      )
      .run(
        srId,
        projectId,
        runId,
        callId,
        recordId,
        JSON.stringify({ criteria: [{ code: 'EC-6', answer: 'NO', quote: 'Exact quoted text content' }] }),
        now
      );

    container.quoteVerifications.saveVerifications(projectId, [
      {
        projectId,
        stageResultId: srId,
        criterionCode: 'EC-6',
        quoteIndex: 0,
        verifierVersion: 1,
        extractorVersion: 2,
        matchType: 'EXACT',
        quoteVerified: true,
        similarityScore: 1.0,
        page: 1,
        matchStart: 0,
        matchEnd: 25,
      },
    ]);

    const del = deleteFullTextFile(container, projectId, fileId);
    expect(del.ok).toBe(true);

    const reverifyRes = await reverifyRunQuotes(
      {
        fulltexts: container.fulltexts,
        quoteVerifications: container.quoteVerifications,
      },
      projectId,
      runId
    );

    expect(reverifyRes.ok).toBe(true);
    if (!reverifyRes.ok) return;

    expect(reverifyRes.value.unchanged).toBe(1);
    expect(reverifyRes.value.verifiedToUnverified).toBe(0);
    expect(reverifyRes.value.matchBreakdown?.exact).toBe(1);

    const saved = container.quoteVerifications.findVerificationsForRun(projectId, runId);
    expect(saved.length).toBe(1);
    expect(saved[0]?.matchType).toBe('EXACT');
  });

  it('PRISMA flow stays reconciled: unscreened delete returns to sought, screened delete stays retrieved and assessed', async () => {
    const pPrisma = createProject(container, { name: 'PRISMA Isolated Project' });
    if (!pPrisma.ok) throw new Error('create project failed');
    const pId = pPrisma.value.id;

    const seedP = seedProtocolFromDocs(container, pId);
    if (!seedP.ok) throw new Error('Failed to seed protocol');
    const frzP = freezeProtocol(container, pId, seedP.value.id);
    if (!frzP.ok) throw new Error('Failed to freeze protocol');
    const pvId = frzP.value.id;

    const sId = 'search-prisma-1';
    const now = new Date().toISOString();

    container.sqlite
      .prepare(
        'INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, created_at) VALUES (?, ?, \'IEEE Xplore\', \'S1\', \'DATABASES\', \'IEEE\', \'2026-10-01\', 2, ?)'
      )
      .run(sId, pId, now);

    // 1. Unscreened record with deleted PDF
    const recUnscreened = createManualRecord(container, pId, {
      title: 'Unscreened Paper',
      authors: 'Author, U.',
      year: '2026',
      searchId: sId,
      searchArm: 'S1',
    });
    if (!recUnscreened.ok) throw new Error('create record failed');
    const uRecId = recUnscreened.value.recordId!;

    container.screening.insertHumanDecision(pId, {
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId: pId,
      recordId: uRecId,
      stage: 'STAGE_1',
      mode: 'STANDARD',
      sampleId: null,
      protocolVersionId: pvId,
      decision: 'INCLUDE',
      primaryCode: null,
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'S1 include',
      createdAt: '2026-11-01T00:00:00.000Z',
    });

    const attachU = await attachManualFullText(container, pId, {
      recordId: uRecId,
      fileName: 'unscreened.pdf',
      rawContent: '%PDF-1.4\nUnscreened file content',
    });
    expect(attachU.ok).toBe(true);
    if (!attachU.ok) return;

    deleteFullTextFile(container, pId, attachU.value.file.id);

    // 2. Stage 2 screened record with deleted PDF
    const recScreened = createManualRecord(container, pId, {
      title: 'Screened Paper',
      authors: 'Author, S.',
      year: '2026',
      searchId: sId,
      searchArm: 'S1',
    });
    if (!recScreened.ok) throw new Error('create record failed');
    const sRecId = recScreened.value.recordId!;

    container.screening.insertHumanDecision(pId, {
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId: pId,
      recordId: sRecId,
      stage: 'STAGE_1',
      mode: 'STANDARD',
      sampleId: null,
      protocolVersionId: pvId,
      decision: 'INCLUDE',
      primaryCode: null,
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'S1 include',
      createdAt: '2026-11-01T00:00:00.000Z',
    });

    const attachS = await attachManualFullText(container, pId, {
      recordId: sRecId,
      fileName: 'screened.pdf',
      rawContent: '%PDF-1.4\nScreened file content',
    });
    expect(attachS.ok).toBe(true);
    if (!attachS.ok) return;

    container.screening.insertHumanDecision(pId, {
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId: pId,
      recordId: sRecId,
      stage: 'STAGE_2',
      mode: 'STANDARD',
      sampleId: null,
      protocolVersionId: pvId,
      decision: 'INCLUDE',
      primaryCode: null,
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'S2 include',
      createdAt: '2026-11-02T00:00:00.000Z',
    });

    deleteFullTextFile(container, pId, attachS.value.file.id);

    const flowInput = container.reporting.getPrismaFlowData(pId, pvId);
    const flowRes = getPrismaFlowDiagram(container, pId, pvId);
    expect(flowRes.ok).toBe(true);
    if (!flowRes.ok) return;

    const { metrics } = flowRes.value;

    // Both records were S1 included => reports sought = 2
    expect(metrics.fulltextReportsSought).toBe(2);

    // Screened record (Stage 2) with deleted PDF is counted as retrieved and assessed
    const retrievedCount = flowInput.retrievalEvents.filter((r) => r.retrieved).length;
    expect(retrievedCount).toBe(1);
    expect(metrics.fulltextReportsAssessed).toBe(1);

    // Unscreened record with deleted PDF returned to sought (pending/not retrieved)
    expect(flowInput.awaitingCounts?.retrieval).toBeDefined();
    const awaitingCount = flowInput.awaitingCounts!.retrieval!;
    expect(awaitingCount).toBe(1);

    // PRISMA invariants:
    // assessed <= retrieved
    expect(metrics.fulltextReportsAssessed).toBeLessThanOrEqual(retrievedCount);

    // reportsSought = retrieved + notRetrieved + awaiting
    const totalAccounted = retrievedCount + metrics.fulltextReportsNotRetrieved + awaitingCount;
    expect(metrics.fulltextReportsSought).toBe(totalAccounted);
  });
});
