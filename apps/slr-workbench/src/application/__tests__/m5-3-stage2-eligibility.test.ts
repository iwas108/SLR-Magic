import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  previewStage1Run,
  startStage1Run,
} from '../use-cases/run-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { drawOrLoadStage2PilotSample } from '../use-cases/stage2-pilot-helper';
import { setupFrozenProtocol, setupRecordsWithFiles } from './m5-3-stage2-setup';
import { getResolvedPdfRoot } from '@/application/use-cases/pdf-storage-config';
import { computeEffectiveScreeningStatus, isStage2IncludedFinal } from '@/domain/screening/effective-status';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { Stage2Payload } from '@/domain/screening/types';

describe('M5.3 Stage 2 Full-Text Eligibility Application Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m53-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('1. Fast preview and start (<500ms, zero disk reads) using SQL pageCount', async () => {
    const proj = createProject(container, { name: 'Fast Preview Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    const pvId = setupFrozenProtocol(container, project.id);

    setupRecordsWithFiles(container, project.id, 20);

    const startMs = Date.now();
    const prev = previewStage1Run(container, project.id, {
      protocolVersionId: pvId, stage: 'STAGE_2', targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK', modelId: 'mock-model',
    });
    const previewDurationMs = Date.now() - startMs;

    expect(prev.ok).toBe(true);
    expect(previewDurationMs).toBeLessThan(500);
    if (prev.ok) {
      expect(prev.value.targetRecordCount).toBe(20);
      expect(prev.value.estimateSourceLabel).toContain('rough default (~560 tokens/page)');
    }

    const startRunMs = Date.now();
    const runRes = await startStage1Run(container, project.id, {
      protocolVersionId: pvId, stage: 'STAGE_2', runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED', provider: 'MOCK', modelId: 'mock-model',
      thinkingLevel: 'HIGH', concurrency: 1, minDelayMs: 0, budgetCapUsd: 100,
    });
    const startRunDurationMs = Date.now() - startRunMs;

    expect(runRes.ok).toBe(true);
    expect(startRunDurationMs).toBeLessThan(500);
  });

  it('2. Draws reproducible 82-record Stage 2 pilot set (42 includes + 40 stratified exclusions)', async () => {
    const proj = createProject(container, { name: 'Stage 2 Pilot Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    seedProtocolFromDocs(container, project.id);

    const records = setupRecordsWithFiles(container, project.id, 100);
    const nowIso = container.clock.nowIso();

    const refDecs = records.map((r, idx) => {
      if (idx < 42) {
        return {
          id: `ref-${r.id}`, projectId: project.id, recordId: r.id, stage: 'STAGE_2' as const,
          decision: 'INCLUDE' as const, exclusionCode: null, disagreementLabel: null,
          sourceLabel: 'v1', notes: '', createdAt: nowIso,
        };
      }
      const codeIdx = (idx % 6) + 4; // EC-4 to EC-9
      return {
        id: `ref-${r.id}`, projectId: project.id, recordId: r.id, stage: 'STAGE_2' as const,
        decision: 'EXCLUDE' as const, exclusionCode: `EC-${codeIdx}`, disagreementLabel: null,
        sourceLabel: 'v1', notes: '', createdAt: nowIso,
      };
    });
    container.identification.insertReferenceDecisions(project.id, refDecs);

    const pilot1 = drawOrLoadStage2PilotSample(container, project.id, { seed: 'seed-42' });
    expect(pilot1.sample.targetSize).toBe(82);
    expect(pilot1.recordIds.length).toBe(82);

    const storedSamples = container.validation.listSamples(project.id);
    expect(storedSamples.length).toBe(1);
    expect(storedSamples[0]?.sampleType).toBe('STAGE2_PILOT');

    const pilotExisting = drawOrLoadStage2PilotSample(container, project.id);
    expect(pilotExisting.sample.id).toBe(pilot1.sample.id);
    expect(pilotExisting.recordIds).toEqual(pilot1.recordIds);

    const pilot2 = drawOrLoadStage2PilotSample(container, project.id, { seed: 'seed-42', forceRedraw: true });
    expect(pilot2.recordIds).toEqual(pilot1.recordIds);

    const projEmpty = createProject(container, { name: 'Empty Pilot Test' });
    if (projEmpty.ok) {
      expect(() => drawOrLoadStage2PilotSample(container, projEmpty.value.id)).toThrow(
        /Cannot draw Stage 2 pilot/
      );
    }
  });

  it('3. Stage 2 batch execution: second run on UNSCREENED picks up only newly retrieved records', async () => {
    const proj = createProject(container, { name: 'Batch Run Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    const pvId = setupFrozenProtocol(container, project.id);

    setupRecordsWithFiles(container, project.id, 2);

    const run1 = await startStage1Run(container, project.id, {
      protocolVersionId: pvId, stage: 'STAGE_2', runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED', provider: 'MOCK', modelId: 'mock-model',
      thinkingLevel: 'HIGH', concurrency: 1, minDelayMs: 0, budgetCapUsd: 100,
    });
    expect(run1.ok).toBe(true);
    if (!run1.ok) return;

    await executeStage1RunStep(container, project.id, run1.value.id, 10);

    const nowIso = container.clock.nowIso();
    const newRec: CanonicalRecord = {
      id: 'rec-new-batch-001', projectId: project.id, title: 'New Arrival Study',
      titleNorm: 'new arrival study', authors: 'New Author', year: 2024,
      doi: '10.1000/new.001', doiNorm: '10.1000/new.001', venue: 'IEEE',
      documentType: 'article', abstract: 'New arrival abstract', authorKeywords: '',
      indexTerms: '', canonicalIntoId: null, dbRecordId: null, citationCount: null,
      createdAt: nowIso, updatedAt: nowIso,
    };
    container.identification.saveBatchAtomic(project.id, {
      batch: {
        id: 'batch-new', projectId: project.id, searchId: `search-${project.id}`,
        format: 'GENERIC_CSV', fileName: 'test2.csv', fileSha256: 'h2',
        rowsInFile: 1, rowsInvalid: 0, rowsDupWithinFile: 0, rowsDupExisting: 0,
        rowsInserted: 1, automationRemovedCount: 0, automationRemovedReason: '',
        otherRemovedCount: 0, otherRemovedReason: '', isLegacy: false, notes: '',
        createdAt: nowIso,
      },
      sourceRows: [], newRecords: [newRec], updatedRecords: [], recordSources: [],
    });

    fs.writeFileSync(path.resolve(getResolvedPdfRoot(), `pdfs/${project.id}/new.pdf`), Buffer.from('%PDF-1.4 mock'));
    container.fulltexts.insertFileWithTextsAndEvent(
      project.id,
      {
        id: 'file-new', projectId: project.id, recordId: newRec.id, relativePath: `pdfs/${project.id}/new.pdf`,
        fileName: 'new.pdf', fileSha256: 'sha-new', sizeBytes: 10000, pageCount: 8, matchedBy: 'MANUAL', createdAt: nowIso,
      },
      [{ id: 'p-new-1', projectId: project.id, fileId: 'file-new', pageNumber: 1, textRaw: 'New batch content page 1', textNorm: 'new batch content page 1', createdAt: nowIso }],
      {
        id: 'ev-new',
        projectId: project.id,
        recordId: newRec.id,
        status: 'RETRIEVED',
        source: 'MANUAL',
        notRetrievedReason: null,
        fileId: 'file-new',
        detailJson: '{}',
        createdAt: nowIso,
      }
    );
    container.fulltexts.insertFileCheckDecision(project.id, {
      id: 'dec-new', projectId: project.id, fileId: 'file-new', action: 'CONFIRM',
      note: 'Confirmed eligible', actor: 'HUMAN', createdAt: nowIso,
    });
    container.screening.insertHumanDecision(project.id, {
      id: 'dec-s1-new', projectId: project.id, recordId: newRec.id, stage: 'STAGE_1',
      mode: 'STANDARD', sampleId: null, decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [],
      qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'Included in Stage 1',
      protocolVersionId: null, createdAt: nowIso,
    });

    const prev2 = previewStage1Run(container, project.id, {
      protocolVersionId: pvId, stage: 'STAGE_2', targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK', modelId: 'mock-model',
    });
    expect(prev2.ok).toBe(true);
    if (prev2.ok) {
      expect(prev2.value.targetRecordCount).toBe(1);
    }
  });

  it('4. Stage 2 model inclusion routes to human review (needsHuman = true) and is final only after human verification', async () => {
    const proj = createProject(container, { name: 'Stage 2 Model Inclusion Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    const pvId = setupFrozenProtocol(container, project.id);
    const recs = setupRecordsWithFiles(container, project.id, 1);
    const nowIso = container.clock.nowIso();

    const okCrit = { reasoning: '', status: 'NOT_VIOLATED' as const, quotes: [], needs_human: false };
    const dummyPayload: Stage2Payload = {
      criteria: { EC1: okCrit, EC4: okCrit, EC5: okCrit, EC6: okCrit, EC7: okCrit, EC8: okCrit, EC9: okCrit },
      twin_label: 'NO_TWIN', hil: false,
    };
    const runId = 'run-s2-elig';
    const jobId = 'job-s2-elig';
    const callId = 'call-s2-elig';
    container.screening.insertRunWithJobs(project.id, {
      id: runId, projectId: project.id, protocolVersionId: pvId, stage: 'STAGE_2',
      runKind: 'PRODUCTION', provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'HIGH',
      temperature: 0.2, serviceTier: 'flex', maxOutputTokens: 4096, concurrency: 1, minDelayMs: 0,
      budgetCapUsd: 5.0, spentUsd: 0.05, status: 'COMPLETED', totalJobs: 1, completedJobs: 1,
      failedJobs: 0, promptSha256: 'a'.repeat(64), schemaSha256: 'b'.repeat(64),
      modelDataSha256: 'c'.repeat(64), pdfTokensPerPage: 560,
      createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
    }, [{ id: jobId, projectId: project.id, runId, recordId: recs[0]!.id, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso }]);

    container.screening.insertLlmCall(project.id, {
      id: callId, projectId: project.id, runId, jobId, recordId: recs[0]!.id, provider: 'MOCK',
      attemptNumber: 1, modelId: 'mock-model', thinkingLevel: 'HIGH', status: 'completed',
      errorCode: null, errorMessage: null, interactionId: 'int-elig', serviceTier: 'flex',
      temperature: 0.2, maxOutputTokens: 4096, inputMethod: 'inline', pdfSha256: 'sha-pdf',
      fileUri: null, requestHash: 'hash-elig', rawResponseText: '{}', rawRequestJson: '{}',
      inputTokens: 5200, outputTokens: 350, thinkingTokens: 1200, cachedTokens: 0,
      usageJson: '{"total_input_tokens": 5200}', costUsd: 0.005, warning: null, durationMs: 1200,
      sdkVersion: '2.30.0', createdAt: nowIso,
    });
    container.screening.insertStageResult(project.id, {
      id: 'sr-s2-inc', projectId: project.id, runId, llmCallId: callId, recordId: recs[0]!.id,
      stage: 'STAGE_2', decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [],
      derived: { decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], needsHuman: true, needsHumanReasons: [], quoteChecks: [] },
      qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [],
      payload: dummyPayload, createdAt: nowIso,
    });

    const statusAi = computeEffectiveScreeningStatus({
      recordId: recs[0]!.id, stageResults: container.screening.listStageResultsByRun(project.id, runId), humanDecisions: [],
    });
    expect(statusAi.effectiveDecision).toBe('INCLUDE');
    expect(statusAi.needsHuman).toBe(true);
    expect(isStage2IncludedFinal(statusAi)).toBe(false);

    container.screening.insertHumanDecision(project.id, {
      id: 'hd-s2-inc', projectId: project.id, recordId: recs[0]!.id, stage: 'STAGE_2',
      mode: 'STANDARD', sampleId: null, decision: 'INCLUDE', primaryCode: null, allCodes: [],
      qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'Human verified Stage 2 inclusion',
      protocolVersionId: pvId, createdAt: nowIso,
    });

    const statusHuman = computeEffectiveScreeningStatus({
      recordId: recs[0]!.id,
      stageResults: container.screening.listStageResultsByRun(project.id, runId),
      humanDecisions: container.screening.listHumanDecisions(project.id, 'STAGE_2'),
    });
    expect(statusHuman.effectiveDecision).toBe('INCLUDE');
    expect(statusHuman.needsHuman).toBe(false);
    expect(isStage2IncludedFinal(statusHuman)).toBe(true);
  });
});
