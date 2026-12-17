import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import {
  exportEvidenceQuotes,
  exportMethodsLog,
  exportScreeningLong,
  getPrismaFlowDiagram,
} from '@/application/use-cases/reporting-use-cases';
import { createStageDecisionsExportStream } from '@/application/use-cases/stage-decisions-export-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';

function makeCrit(quote: string) {
  const ok = { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false };
  return {
    EC1: ok, EC2: ok, EC3: ok, EC5: ok, EC6: ok, EC7: ok, EC8: ok, EC9: ok,
    EC4: { status: 'VIOLATED', reasoning: 'Test', quotes: [{ quote, location: 'p.1' }], needs_human: false },
  };
}

describe('M5.39 Reporting & export queries use only the latest stage_results row per record', () => {
  let tempDir: string;
  let prevPdfRoot: string | undefined;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m539-rep-'));
    prevPdfRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tempDir;
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      textsDbPath: path.join(tempDir, 'texts.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container.close();
    if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
    else process.env.SLR_PDF_ROOT = prevPdfRoot;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('deduplicates stage_results in PRISMA, replication counts, stage-decisions export, screening_long, evidence_quotes, and methods_log', async () => {
    const p = createProject(container, { name: 'M5.39 Reporting', description: 'Latest row' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');
    const projectId = p.value.id;
    const protocolId = frozen.value.id;

    const rec = createManualRecord(container, projectId, { title: 'Test Study', abstract: 'Abs', year: '2026', searchArm: 'S1' });
    if (!rec.ok) throw new Error('record failed');
    const recordId = rec.value.recordId!;

    const t1 = '2026-11-23T10:00:00.000Z';
    const t2 = '2026-11-23T10:05:00.000Z';
    const s1RunId = 'run-s1';
    const s2RunId = 'run-s2';

    container.screening.insertRunWithJobs(projectId, {
      id: s1RunId, projectId, protocolVersionId: protocolId, stage: 'STAGE_1', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 8192, stream: false,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: 1, completedJobs: 1, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: t1, startedAt: t1, finishedAt: t1,
    }, [{ id: 'j-s1', projectId, runId: s1RunId, recordId, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: t1, updatedAt: t1 }]);

    container.screening.insertLlmCall(projectId, {
      id: 'c-s1', projectId, runId: s1RunId, jobId: 'j-s1', recordId, attemptNumber: 1, provider: 'MOCK', modelId: 'mock',
      thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'flex',
      temperature: 1, maxOutputTokens: 8192, inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: 'c-s1',
      rawResponseText: '{}', rawRequestJson: null, inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0,
      usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: t1,
    });

    container.screening.insertStageResult(projectId, {
      id: 'sr-s1', projectId, runId: s1RunId, llmCallId: 'c-s1', recordId, stage: 'STAGE_1',
      payload: { criteria: makeCrit('abs') }, derived: { decision: 'INCLUDE' }, decision: 'INCLUDE', primaryCode: null, allCodes: [],
      qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: t1,
    });

    container.sqlite.prepare(
      'INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 100, 1, ?, ?)'
    ).run('f-1', projectId, recordId, `pdfs/${projectId}/f-1.pdf`, 'f-1.pdf', 'sha-1', 'MANUAL', t1);
    container.sqlite.prepare(
      `INSERT INTO retrieval_events (id, project_id, record_id, status, source, file_id, created_at) VALUES ('re-1', ?, ?, 'RETRIEVED', 'MANUAL', 'f-1', ?)`
    ).run(projectId, recordId, t1);

    container.screening.insertRunWithJobs(projectId, {
      id: s2RunId, projectId, protocolVersionId: protocolId, stage: 'STAGE_2', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 8192, stream: false,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: 1, completedJobs: 1, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: t1, startedAt: t1, finishedAt: t1,
    }, [{ id: 'j-s2', projectId, runId: s2RunId, recordId, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: t1, updatedAt: t1 }]);

    container.screening.insertLlmCall(projectId, {
      id: 'c-s2', projectId, runId: s2RunId, jobId: 'j-s2', recordId, attemptNumber: 1, provider: 'MOCK', modelId: 'mock',
      thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'flex',
      temperature: 1, maxOutputTokens: 8192, inputMethod: 'files', pdfSha256: 'sha-1', fileUri: null, requestHash: 'c-s2',
      rawResponseText: '{}', rawRequestJson: null, inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0,
      usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: t1,
    });

    // Older Stage 2 row: NOT_ASSESSED (superseded later)
    container.screening.insertStageResult(projectId, {
      id: 'sr-s2-old-na', projectId, runId: s2RunId, llmCallId: 'c-s2', recordId, stage: 'STAGE_2',
      payload: { criteria: makeCrit('Old unverified quote') }, derived: {}, decision: null, primaryCode: null, allCodes: [],
      qaTotal: null, qaBand: null, needsHuman: true, needsHumanReasons: ['SCHEMA_VALIDATION_FAILED'],
      quoteChecks: [{ criterionCode: 'EC-4', quote: 'Old unverified quote', quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }],
      outcomeStatus: 'NOT_ASSESSED', errorCode: 'SCHEMA_VALIDATION_FAILED', createdAt: t1,
    });

    // Newer Stage 2 row: ASSESSED, verified quote, needsHuman = false
    container.screening.insertStageResult(projectId, {
      id: 'sr-s2-new', projectId, runId: s2RunId, llmCallId: 'c-s2', recordId, stage: 'STAGE_2',
      payload: { criteria: makeCrit('Verified latest quote') }, derived: {}, decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'],
      qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [],
      quoteChecks: [{ criterionCode: 'EC-4', quote: 'Verified latest quote', quoteVerified: true, matchType: 'EXACT', similarityScore: 1, page: 1 }],
      outcomeStatus: 'ASSESSED', errorCode: null, createdAt: t2,
    });

    const repDeps = { clock: container.clock, projects: container.projects, protocols: container.protocols, reporting: container.reporting };

    // 1) PRISMA counts
    const prisma = getPrismaFlowDiagram(repDeps, projectId, protocolId);
    expect(prisma.ok).toBe(true);
    if (prisma.ok) {
      expect(prisma.value.metrics.fulltextReportsExcluded).toBe(1);
      expect(prisma.value.metrics.awaitingStage2Assessment).toBe(0);
    }

    // 2) Reporting replication counts
    const repCounts = container.reporting.getReplicationCounts(projectId);
    expect(repCounts.screeningDecisions).toBe(2); // 1 Stage 1 + 1 latest Stage 2

    // 3) Stage-decision export
    const stream = createStageDecisionsExportStream(
      { screening: container.screening, protocols: container.protocols } as unknown as Parameters<typeof createStageDecisionsExportStream>[0],
      projectId, 'STAGE_2', protocolId
    );
    const reader = stream.getReader();
    let exportText = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      exportText += new TextDecoder().decode(value);
    }
    const exportLines = exportText.trim().split(/\r?\n/);
    expect(exportLines.length).toBe(2); // header + 1 record
    expect(exportLines[1]).toContain('Verified latest quote');
    expect(exportLines[1]).not.toContain('Old unverified quote');

    // 4) screening_long.csv
    const sLong = exportScreeningLong(repDeps, projectId);
    expect(sLong.ok).toBe(true);
    if (sLong.ok) {
      const lines = sLong.value.csv.trim().split(/\r?\n/);
      expect(lines.length).toBe(2);
      expect(lines[1]).toContain('EXCLUDED_STAGE_2');
    }

    // 5) evidence_quotes.csv
    const evQuotes = exportEvidenceQuotes(repDeps, projectId);
    expect(evQuotes.ok).toBe(true);
    if (evQuotes.ok) {
      expect(evQuotes.value.csv).toContain('Verified latest quote');
      expect(evQuotes.value.csv).not.toContain('Old unverified quote');
    }

    // 6) methods_log.json
    const methods = exportMethodsLog(repDeps, projectId);
    expect(methods.ok).toBe(true);
    if (methods.ok) {
      const parsed = JSON.parse(methods.value.json) as { methodsLog: Array<{ runId: string; notAssessedByError?: Record<string, number> }> };
      const s2Entry = parsed.methodsLog.find((r) => r.runId === s2RunId);
      expect(s2Entry).toBeDefined();
      expect(s2Entry?.notAssessedByError ?? {}).toEqual({});
    }
  });
});
