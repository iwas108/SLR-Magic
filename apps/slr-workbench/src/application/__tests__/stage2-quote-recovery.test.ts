import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LlmGenerateRequest, LlmGenerateResponse } from '@/application/ports/screening-llm-types';
import { createContainer } from '@/infra/container';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { persistRawContent } from '../use-cases/pdf-storage-config';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { getRunCallDetail } from '../use-cases/run-call-detail-use-cases';
import { submitHumanStage1Decision } from '../use-cases/review-use-cases';
import { validateAndBuildStageResult } from '../use-cases/run-stage-validator';
import { listProjectRunsOverview, recoverNotAssessedFromStoredResponses, startStage1Run } from '../use-cases/run-use-cases';
import { normalizeTextForQuoteMatch } from '@/domain/screening/quote-verifier';
import { generateUlid } from '@/domain/shared/ulid';

function uid(): string {
  return generateUlid(Date.now(), crypto.randomBytes(10));
}

function makeStage2Json(ec5Quote: string, status: 'VIOLATED' | 'NOT_VIOLATED' = 'VIOLATED') {
  return JSON.stringify({
    criteria: {
      EC1: { reasoning: 'Primary study in English.', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
      EC4: { reasoning: 'Model-based digital twin.', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
      EC5: {
        reasoning: status === 'VIOLATED' ? 'Evaluated by offline replay.' : 'Connected to physical testbed.',
        status, quotes: ec5Quote ? [{ quote: ec5Quote, location: 'Section 4' }] : [], needs_human: false,
      },
      EC6: { reasoning: 'Runtime latency reported.', status: 'NOT_VIOLATED', quotes: [{ quote: 'latency 12 ms', location: 'Table 1' }], needs_human: false },
      EC7: { reasoning: 'STM32H743 identified.', status: 'NOT_VIOLATED', quotes: [{ quote: 'STM32H743 MCU', location: 'Section 3' }], needs_human: false },
      EC8: { reasoning: 'Executed on edge.', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
      EC9: { reasoning: 'Implemented prototype.', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
    },
    twin_label: 'DT_SELF',
    hil: false,
  });
}

function makeStage3Json(qa1Quote: string) {
  return JSON.stringify({
    items: {
      QA1: { reasoning: 'Twin defined.', score: '1.0', quotes: [{ quote: qa1Quote, location: 'Section 2' }] },
      QA2: { reasoning: 'Hardware stated.', score: '1.0', quotes: [{ quote: 'STM32H743 MCU', location: 'Section 3' }] },
      QA3: { reasoning: 'Physical rig.', score: '1.0', quotes: [{ quote: 'testbed rig', location: 'Section 4' }] },
      QA4: { reasoning: 'Runtime measured.', score: '1.0', quotes: [{ quote: 'latency 12 ms', location: 'Table 1' }] },
      QA5: { reasoning: 'Baseline compared.', score: '1.0', quotes: [{ quote: 'PID baseline', location: 'Section 5' }] },
      QA6: { reasoning: 'Operating duration.', score: '1.0', quotes: [{ quote: '30 min test', location: 'Section 4' }] },
      QA7: { reasoning: 'Limitations noted.', score: '1.0', quotes: [{ quote: 'linear model limit', location: 'Section 6' }] },
      QA8: { reasoning: 'Code available.', score: '1.0', quotes: [{ quote: 'GitHub repository', location: 'Section 7' }] },
    },
  });
}

async function setupProjectWithPdfRecords(count: number) {
  const container = await createContainer({ dbPath: ':memory:' });
  const proj = createProject(container, { name: 'Quote Recovery Test', description: 'Testing' });
  if (!proj.ok) throw new Error('Project creation failed');
  const projectId = proj.value.id;
  const seeded = seedProtocolFromDocs(container, projectId);
  if (!seeded.ok) throw new Error('Protocol seed failed');
  const frozen = freezeProtocol(container, projectId, seeded.value.id);
  if (!frozen.ok) throw new Error('Protocol freeze failed');
  const protocol = frozen.value;

  const over40Quote = Array.from({ length: 45 }, (_, idx) => `w${idx + 1}`).join(' ');
  const padding = 'Experimental edge digital twin validation details and methodology background. '.repeat(150);
  const fullText = `${over40Quote} latency 12 ms STM32H743 MCU testbed rig PID baseline 30 min test linear model limit GitHub repository. ${padding}`;
  const pdfBuf = await createSimpleTestPdf('Edge Digital Twin', fullText);
  const pdfSha = crypto.createHash('sha256').update(pdfBuf).digest('hex');
  const recordIds: string[] = [];

  for (let i = 0; i < count; i += 1) {
    const recRes = createManualRecord(container, projectId, {
      title: `Study ${i + 1}`, authors: 'Author', year: '2026', abstract: 'Empirical STM32 edge twin abstract',
    });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Record creation failed');
    const recordId = recRes.value.recordId;
    recordIds.push(recordId);
    const relPath = `pdfs/${projectId}/${recordId}.pdf`;
    const persistRes = persistRawContent(relPath, pdfBuf);
    if (!persistRes.ok) throw new Error(persistRes.error);
    const fileId = uid();
    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      { id: fileId, projectId, recordId, fileName: `${recordId}.pdf`, relativePath: relPath, fileSha256: pdfSha, sizeBytes: pdfBuf.length, pageCount: 1, matchedBy: 'MANUAL', createdAt: '2026-11-28T10:00:00Z', deletedAt: null },
      [{ id: uid(), projectId, fileId, pageNumber: 1, textRaw: fullText, textNorm: normalizeTextForQuoteMatch(fullText), extractorVersion: 2, createdAt: '2026-11-28T10:00:00Z' }],
      { id: uid(), projectId, recordId, status: 'RETRIEVED', source: 'MANUAL', notRetrievedReason: null, fileId, detailJson: '{}', createdAt: '2026-11-28T10:00:00Z' },
      { id: uid(), projectId, fileId, status: 'OK', reasonsJson: '[]', titleSimilarity: 1, matchedRule: 'PASS', settingsJson: '{}', settingsHash: 'h', checkedAt: '2026-11-28T10:00:00Z' }
    );
    submitHumanStage1Decision(container, projectId, {
      recordId, decision: 'INCLUDE', exclusionCodes: [], rationale: 'Confirmed Stage 1 include', protocolVersionId: protocol.id,
    });
  }
  return { container, projectId, protocol, recordIds, over40Quote };
}

describe('Quote over limit, recovery from stored responses, and call-detail fixes', () => {
  it('never issues Attempt #2 repair calls for quote length in Stage 2 or Stage 3, while still repairing invalid JSON', async () => {
    const { container, projectId, protocol, recordIds, over40Quote } = await setupProjectWithPdfRecords(2);
    container.llmProvider.generate = async (req: LlmGenerateRequest): Promise<LlmGenerateResponse> => {
      if (req.stage === 'STAGE_2') {
        if (req.recordId === recordIds[1] && req.attemptNumber === 1) {
          return { status: 'completed', rawResponseText: '{not-valid-json', inputTokens: 1000, outputTokens: 100, thinkingTokens: 100, cachedTokens: 0, durationMs: 10, usageJson: '{"totalTokenCount":1200}' };
        }
        return { status: 'completed', rawResponseText: makeStage2Json(over40Quote, 'VIOLATED'), inputTokens: 1000, outputTokens: 200, thinkingTokens: 100, cachedTokens: 0, durationMs: 10, usageJson: '{"totalTokenCount":1300}' };
      }
      return { status: 'completed', rawResponseText: makeStage3Json(over40Quote), inputTokens: 1000, outputTokens: 200, thinkingTokens: 100, cachedTokens: 0, durationMs: 10, usageJson: '{"totalTokenCount":1300}' };
    };

    const s2Run = await startStage1Run(container, projectId, {
      stage: 'STAGE_2', protocolVersionId: protocol.id, runKind: 'PILOT', targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK', modelId: 'mock-stage2-v2', thinkingLevel: 'LOW', serviceTier: 'flex',
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, skipPreRunBackup: true,
    });
    expect(s2Run.ok).toBe(true);
    if (!s2Run.ok) return;
    expect((await executeStage1RunStep(container, projectId, s2Run.value.id, 10)).ok).toBe(true);

    const s2Calls = container.screening.listLlmCallsByRun(projectId, s2Run.value.id);
    expect(s2Calls).toHaveLength(3);
    expect(s2Calls.filter((c) => c.recordId === recordIds[0])).toHaveLength(1);
    expect(s2Calls.filter((c) => c.recordId === recordIds[1])).toHaveLength(2);
    expect(s2Calls.find((c) => c.attemptNumber === 2)?.rawRequestJson).toContain('[VALIDATOR REPAIR NOTICE]');

    const s2Results = container.screening.listStageResultsByRun(projectId, s2Run.value.id);
    expect(s2Results).toHaveLength(2);
    for (const sr of s2Results) {
      expect(sr.decision).toBe('EXCLUDE');
      expect(sr.needsHuman).toBe(false);
      expect(sr.needsHumanReasons).toEqual([]);
      expect((sr.derived as { quoteLengthWarnings?: unknown[] }).quoteLengthWarnings).toEqual([
        { code: 'QUOTE_OVER_LIMIT', itemKey: 'EC5', quoteIndex: 0, wordCount: 45, maxQuoteWords: 40 },
      ]);
      expect((sr.payload as { criteria: { EC5: { quotes: Array<{ quote: string }> } } }).criteria.EC5.quotes[0]?.quote).toBe(over40Quote);
    }

    const overview = listProjectRunsOverview(container, projectId, s2Run.value.id);
    expect(overview.ok).toBe(true);
    if (overview.ok) {
      expect(overview.value.activeRunTelemetry?.repairCalls).toBe(1);
      expect(overview.value.activeRunTelemetry?.repairCallRate).toBeCloseTo(33.3, 1);
    }

    for (const rid of recordIds) {
      submitHumanStage1Decision(container, projectId, {
        stage: 'STAGE_2', recordId: rid, decision: 'INCLUDE', exclusionCodes: [], rationale: 'Confirmed Stage 2 include', protocolVersionId: protocol.id,
      });
    }
    const s3Run = await startStage1Run(container, projectId, {
      stage: 'STAGE_3', protocolVersionId: protocol.id, runKind: 'PILOT', targetScope: 'ALL_CANONICAL',
      provider: 'MOCK', modelId: 'mock-stage3-v2', thinkingLevel: 'LOW', serviceTier: 'flex',
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, skipPreRunBackup: true,
    });
    expect(s3Run.ok).toBe(true);
    if (!s3Run.ok) return;
    await executeStage1RunStep(container, projectId, s3Run.value.id, 10);
    const s3Calls = container.screening.listLlmCallsByRun(projectId, s3Run.value.id);
    expect(s3Calls).toHaveLength(2);
    expect(s3Calls.every((c) => c.attemptNumber === 1)).toBe(true);
    const s3Results = container.screening.listStageResultsByRun(projectId, s3Run.value.id);
    expect((s3Results[0]!.derived as { quoteLengthWarnings?: unknown[] }).quoteLengthWarnings).toEqual([
      { code: 'QUOTE_OVER_LIMIT', itemKey: 'QA1', quoteIndex: 0, wordCount: 45, maxQuoteWords: 40 },
    ]);

    const longS4Quote = Array.from({ length: 55 }, (_, idx) => `s4w${idx + 1}`).join(' ');
    const s4Payload = JSON.stringify({
      evidence: [{ id: 'E1', quote: longS4Quote, location: 'Section 1' }],
      fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'], confidence: 'HIGH', needs_review: false } },
    });
    const s4Protocol = { ...protocol, codebook: { version: '1.0.0', fields: [{ id: 'twin_label', type: 'single_choice', codes: [{ code: 'DT_SELF' }] }] } } as unknown as typeof protocol;
    const s4Built = validateAndBuildStageResult({
      deps: container, id: uid(), projectId, runId: 's4-check', llmCallId: 's4-c1', stage: 'STAGE_4', protocol: s4Protocol,
      record: container.identification.findRecordById(projectId, recordIds[0]!)!, rawResponseText: s4Payload, createdAt: '2026-11-28T11:00:00Z',
    });
    expect(s4Built.ok).toBe(true);
    container.close();
  });

  it('recovers only NOT_ASSESSED records with valid stored JSON, leaves empty/human/assessed untouched, and fixes call detail', async () => {
    const { container, projectId, protocol, recordIds, over40Quote } = await setupProjectWithPdfRecords(4);
    const [recAssessed, recRecoverable, recEmpty, recHumanDecided] = recordIds as [string, string, string, string];
    const runId = uid();
    const nowIso = '2026-11-28T12:00:00Z';

    container.screening.insertRunWithJobs(
      projectId,
      {
        id: runId, projectId, protocolVersionId: protocol.id, stage: 'STAGE_2', runKind: 'PRODUCTION',
        provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'MEDIUM', serviceTier: 'batch',
        temperature: 1.0, maxOutputTokens: 32768, stream: false, concurrency: 1, minDelayMs: 0,
        budgetCapUsd: 25, spentUsd: 0.2, totalJobs: 4, completedJobs: 1, failedJobs: 3, status: 'COMPLETED',
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
        createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      },
      [
        { id: 'job-a', projectId, runId, recordId: recAssessed, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
        { id: 'job-b', projectId, runId, recordId: recRecoverable, status: 'FAILED', attempts: 1, lastErrorCode: 'SCHEMA_VALIDATION_FAILED', lastError: 'criteria.EC5.quotes[0].quote exceeds maximum allowed length of 40 words (got 45).', createdAt: nowIso, updatedAt: nowIso },
        { id: 'job-c', projectId, runId, recordId: recEmpty, status: 'FAILED', attempts: 1, lastErrorCode: 'SCHEMA_VALIDATION_FAILED', lastError: 'Stage 2 LLM response is empty.', createdAt: nowIso, updatedAt: nowIso },
        { id: 'job-d', projectId, runId, recordId: recHumanDecided, status: 'FAILED', attempts: 1, lastErrorCode: 'SCHEMA_VALIDATION_FAILED', lastError: 'criteria.EC5.quotes[0].quote exceeds maximum allowed length of 40 words (got 45).', createdAt: nowIso, updatedAt: nowIso },
      ]
    );

    const callIds = { a: uid(), b: uid(), c: uid(), d: uid() };
    const insertCall = (id: string, jobId: string, recordId: string, rawResponseText: string, outTok = 500) => {
      container.screening.insertLlmCall(projectId, {
        id, projectId, runId, jobId, recordId, attemptNumber: 1, provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'MEDIUM',
        status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'batch',
        temperature: 1.0, maxOutputTokens: 32768, inputMethod: 'files', pdfSha256: 'sha', fileUri: null,
        requestHash: `req-${recordId}`, rawResponseText, rawRequestJson: null, inputTokens: 10000, outputTokens: outTok,
        thinkingTokens: outTok > 0 ? 500 : 0, cachedTokens: 0, usageJson: '{"totalTokenCount":11000}', costUsd: 0.05, durationMs: 0, sdkVersion: '2.30.0', createdAt: nowIso,
      });
    };
    insertCall(callIds.a, 'job-a', recAssessed, makeStage2Json('latency 12 ms', 'VIOLATED'));
    insertCall(callIds.b, 'job-b', recRecoverable, makeStage2Json(over40Quote, 'VIOLATED'));
    insertCall(callIds.c, 'job-c', recEmpty, '', 0);
    insertCall(callIds.d, 'job-d', recHumanDecided, makeStage2Json(over40Quote, 'VIOLATED'));

    container.screening.insertStageResult(projectId, {
      id: uid(), projectId, runId, llmCallId: callIds.a, recordId: recAssessed, stage: 'STAGE_2',
      payload: JSON.parse(makeStage2Json('latency 12 ms', 'VIOLATED')),
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], qaTotal: null, qaBand: null,
      needsHuman: false, needsHumanReasons: [], quoteChecks: [], outcomeStatus: 'ASSESSED', errorCode: null, createdAt: nowIso,
    });

    const insertNotAssessed = (callId: string, recordId: string, detail: string) => {
      container.screening.insertStageResult(projectId, {
        id: uid(), projectId, runId, llmCallId: callId, recordId, stage: 'STAGE_2',
        payload: { absent: true, outcome: 'NOT_ASSESSED', reason: 'SCHEMA_VALIDATION_FAILED', errorCode: 'SCHEMA_VALIDATION_FAILED', detail },
        derived: { decision: null, primaryCode: null, allCodes: [], needsHuman: true, needsHumanReasons: ['SCHEMA_VALIDATION_FAILED'], quoteChecks: [] },
        decision: null, primaryCode: null, allCodes: [], qaTotal: null, qaBand: null,
        needsHuman: true, needsHumanReasons: ['SCHEMA_VALIDATION_FAILED'], quoteChecks: [],
        outcomeStatus: 'NOT_ASSESSED', errorCode: 'SCHEMA_VALIDATION_FAILED', createdAt: nowIso,
      });
    };
    insertNotAssessed(callIds.b, recRecoverable, 'criteria.EC5.quotes[0].quote exceeds maximum allowed length of 40 words (got 45).');
    insertNotAssessed(callIds.c, recEmpty, 'Stage 2 LLM response is empty.');
    insertNotAssessed(callIds.d, recHumanDecided, 'criteria.EC5.quotes[0].quote exceeds maximum allowed length of 40 words (got 45).');
    submitHumanStage1Decision(container, projectId, {
      stage: 'STAGE_2', recordId: recHumanDecided, decision: 'INCLUDE', exclusionCodes: [], rationale: 'Already decided by human', protocolVersionId: protocol.id,
    });

    const detailBefore = getRunCallDetail(container, projectId, runId, callIds.b);
    expect(detailBefore.ok).toBe(true);
    if (detailBefore.ok) {
      expect(detailBefore.value.outcomeStatus).toBe('NOT_ASSESSED');
      expect(detailBefore.value.errorMessage).toContain('exceeds maximum allowed length of 40 words (got 45)');
      expect(detailBefore.value.isValidJson).toBe(true);
    }

    const recRes = recoverNotAssessedFromStoredResponses(container, projectId, runId);
    expect(recRes.ok).toBe(true);
    if (!recRes.ok) return;
    expect(recRes.value).toMatchObject({ checkedCount: 2, recoveredCount: 1, stillNotAssessedCount: 1, skippedHumanDecidedCount: 1, reconciledCompletedJobs: 2, reconciledFailedJobs: 2 });

    const allSr = container.screening.listStageResultsByRun(projectId, runId);
    expect(allSr.filter((r) => r.recordId === recAssessed)).toHaveLength(1);
    const recBResults = allSr.filter((r) => r.recordId === recRecoverable);
    expect(recBResults).toHaveLength(2);
    expect(recBResults[1]!.outcomeStatus).toBe('ASSESSED');
    expect(recBResults[1]!.needsHuman).toBe(false);
    expect((recBResults[1]!.derived as { quoteLengthWarnings?: unknown[] }).quoteLengthWarnings).toHaveLength(1);
    expect(container.screening.findRunById(projectId, runId)!.completedJobs).toBe(2);
    expect(container.auditEvents.listByProject(projectId).find((e) => e.eventType === 'RUN_NOT_ASSESSED_RECOVERED')).toBeDefined();

    const detailAfter = getRunCallDetail(container, projectId, runId, callIds.b);
    expect(detailAfter.ok).toBe(true);
    if (detailAfter.ok) {
      expect(detailAfter.value.outcomeStatus).toBe('ASSESSED');
      expect(detailAfter.value.decision).toBe('EXCLUDE');
      expect(detailAfter.value.quoteLengthWarnings).toEqual([{ code: 'QUOTE_OVER_LIMIT', itemKey: 'EC5', quoteIndex: 0, wordCount: 45, maxQuoteWords: 40 }]);
    }
    container.close();
  });
});
