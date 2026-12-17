import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LlmGenerateResponse, LlmProviderPort } from '../ports';
import { createContainer } from '@/infra/container';
import { AnthropicAdapter } from '@/infra/llm/cloud-adapters';
import { GeminiBatchProvider } from '@/infra/llm/gemini-batch-provider';
import { LocalOpenAiAdapter } from '@/infra/llm/local-openai-adapter';
import { upsertModelProfile } from '../use-cases/model-profiles-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { reverifyRunQuotes } from '../use-cases/quote-reverification-use-cases';
import { ingestSucceededBatchJob } from '../use-cases/batch-run-ingest';
import { prepareShardedContextForRunStep } from '../use-cases/run-context-sharding-helper';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { loadRecordPdfDocument } from '../use-cases/run-pdf-loader';
import {
  controlStage1Run, previewRetryFailedJobsForRun, raiseRunBudgetCapAndResume,
  rederiveStage1Run, startStage1Run,
} from '../use-cases/run-use-cases';
import { generateUlid } from '@/domain/shared/ulid';

const uid = () => generateUlid(Date.now(), crypto.randomBytes(10));
const VALID_S1_JSON = JSON.stringify({
  criteria: {
    EC1: { reasoning: 'In scope', status: 'NOT_VIOLATED', quote: '' },
    EC2: { reasoning: 'In scope', status: 'NOT_VIOLATED', quote: '' },
    EC3: { reasoning: 'In scope', status: 'NOT_VIOLATED', quote: '' },
  },
  twin_label: 'DT_SELF', abstract_missing: false, confidence: 'HIGH',
});

async function setupStage6Project() {
  const container = await createContainer({ dbPath: ':memory:' });
  const proj = createProject(container, { name: 'Stage 6 Hardening' });
  if (!proj.ok) throw new Error(proj.error);
  const pid = proj.value.id;
  const seed = seedProtocolFromDocs(container, pid);
  if (!seed.ok) throw new Error(seed.error);
  const frozen = freezeProtocol(container, pid, seed.value.id);
  if (!frozen.ok) throw new Error(frozen.error);
  return { container, pid, pvId: frozen.value.id };
}

describe('Stage 6 Hardening: Calibration, Pricing, Batch, Worker, Adapters & Sharding', () => {
  it('breaks PAUSED_CALIBRATION infinite re-pause loop after RESUME checkpoint', async () => {
    const { container, pid, pvId } = await setupStage6Project();
    for (let i = 0; i < 12; i++) createManualRecord(container, pid, { title: `Paper ${i}`, abstract: 'Abstract text', doi: `10.1/cal-${i}` });
    const start = await startStage1Run(container, pid, {
      protocolVersionId: pvId, runKind: 'PRODUCTION', provider: 'MOCK', modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW', temperature: 1, serviceTier: 'standard', targetScope: 'ALL_UNSCREENED', concurrency: 1, minDelayMs: 0, budgetCapUsd: 50,
    });
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    const runId = start.value.id;
    const jobs = container.screening.listJobsByRun(pid, runId);
    container.screening.incrementRunCounters(pid, runId, { completedJobs: 10 });
    for (let i = 0; i < 10; i++) {
      container.screening.updateJobStatus(pid, jobs[i]!.id, { status: 'SUCCEEDED', updatedAt: '2026-01-01T00:00:00Z' });
      container.screening.insertLlmCall(pid, {
        id: uid(), projectId: pid, runId, jobId: jobs[i]!.id, recordId: jobs[i]!.recordId,
        attemptNumber: 1, provider: 'MOCK', modelId: 'mock-stage1-v2', thinkingLevel: 'LOW', status: 'completed',
        errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'standard', temperature: 1,
        maxOutputTokens: 4096, inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: `h-${i}`,
        rawResponseText: VALID_S1_JSON, rawRequestJson: null, inputTokens: 1000, outputTokens: 5000,
        thinkingTokens: 1000, cachedTokens: 0, usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: '2026-01-01T00:00:00Z',
      });
    }
    await executeStage1RunStep(container, pid, runId, 1);
    expect(container.screening.findRunById(pid, runId)?.status).toBe('PAUSED_CALIBRATION');
    expect(controlStage1Run(container, pid, runId, 'RESUME').ok).toBe(true);
    await executeStage1RunStep(container, pid, runId, 1);
    const afterResume = container.screening.findRunById(pid, runId);
    expect(afterResume?.status).toBe('RUNNING');
    expect(afterResume?.completedJobs).toBe(11);
    container.close();
  });

  it('tracks paid non-Gemini pricing, budget cap revert, and raiseRunBudgetCapAndResume', async () => {
    const { container, pid, pvId } = await setupStage6Project();
    upsertModelProfile(container, {
      id: 'prof-openai-1', label: 'OpenAI GPT', provider: 'OPENAI', modelId: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com', contextWindowTokens: 128000, maxOutputTokens: 4096,
      temperature: 0.2, inputUsdPerMtok: 10, outputUsdPerMtok: 30, supportsVision: false, isDefault: false,
    });
    createManualRecord(container, pid, { title: 'Paid OpenAI Study A', abstract: 'Telemetry study.' });
    createManualRecord(container, pid, { title: 'Paid OpenAI Study B', abstract: 'Second study.' });

    const start = await startStage1Run(container, pid, {
      protocolVersionId: pvId, runKind: 'PILOT', provider: 'OPENAI', modelId: 'gpt-4o-mini',
      modelProfileId: 'prof-openai-1', thinkingLevel: 'LOW', temperature: 0.2, maxOutputTokens: 4096,
      targetScope: 'ALL_UNSCREENED', concurrency: 1, minDelayMs: 0, budgetCapUsd: 0.05,
    });
    expect(start.ok).toBe(true);
    if (!start.ok) return;

    const openaiProvider: LlmProviderPort = {
      async generate(): Promise<LlmGenerateResponse> {
        return {
          status: 'completed', rawResponseText: VALID_S1_JSON, inputTokens: 1000, outputTokens: 2000,
          thinkingTokens: 0, durationMs: 25, usageJson: JSON.stringify({ prompt_tokens: 1000, completion_tokens: 2000 }),
        };
      },
    };
    const exec = { ...container, llmProvider: openaiProvider };
    await executeStage1RunStep(exec, pid, start.value.id, 1);
    expect(container.screening.findRunById(pid, start.value.id)!.spentUsd).toBeGreaterThan(0.05);
    await executeStage1RunStep(exec, pid, start.value.id, 1);
    expect(container.screening.findRunById(pid, start.value.id)?.status).toBe('STOPPED_BUDGET');
    expect(container.screening.listJobsByRun(pid, start.value.id).some((j) => j.status === 'QUEUED')).toBe(true);

    const raised = raiseRunBudgetCapAndResume(container, pid, start.value.id, 5.0);
    expect(raised.ok).toBe(true);
    if (raised.ok) expect(raised.value.status).toBe('RUNNING');
    controlStage1Run(container, pid, start.value.id, 'PAUSE');
    expect(previewRetryFailedJobsForRun(container, pid, start.value.id).ok).toBe(true);
    container.close();
  });

  it('isolates batch fallback claims, marks omitted batch jobs FAILED, and scopes resetStaleRunningJobs by runId', async () => {
    const { container, pid, pvId } = await setupStage6Project();
    createManualRecord(container, pid, { title: 'Batch A' });
    createManualRecord(container, pid, { title: 'Batch B' });
    const batchRun = await startStage1Run(container, pid, {
      protocolVersionId: pvId, runKind: 'PILOT', provider: 'MOCK', modelId: 'mock-stage1',
      thinkingLevel: 'LOW', serviceTier: 'batch', targetScope: 'ALL_UNSCREENED', concurrency: 1, minDelayMs: 0, budgetCapUsd: 10,
    });
    expect(batchRun.ok).toBe(true);
    if (!batchRun.ok) return;
    const jobs = container.screening.listJobsByRun(pid, batchRun.value.id);
    expect(container.screening.claimNextQueuedJob(pid, batchRun.value.id, '2026-01-01T00:00:00Z', 'worker', true)).toBeNull();

    container.screening.claimJobsForBatch?.(pid, jobs.map((j) => j.id), 'batch-1', '2026-01-01T00:00:00Z');
    container.screening.insertBatchJob?.(pid, {
      id: 'batch-1', projectId: pid, runId: batchRun.value.id, batchName: 'batches/1', stage: 'STAGE_1',
      state: 'SUCCEEDED', inputFileName: 'in.jsonl', outputFileName: 'out.jsonl', uploadedPdfFiles: [],
      requestCount: 2, succeededCount: 1, failedCount: 0, submittedAt: '2026-01-01T00:00:00Z',
      completedAt: null, lastPolledAt: null, errorMessage: null, filesDeletedAt: null,
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    });
    await ingestSucceededBatchJob(container, {
      uploadPdfFile: async () => ({ fileName: 'f', fileUri: 'u' }),
      submitBatch: async () => ({ batchName: 'b', inputFileName: 'i', state: 'JOB_STATE_PENDING' }),
      getBatchStatus: async () => ({ state: 'JOB_STATE_SUCCEEDED', outputFileName: 'out.jsonl' }),
      downloadBatchResults: async () => [{ key: jobs[0]!.id, response: { rawResponseText: VALID_S1_JSON, finishReason: 'STOP', inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: null } }],
      cancelBatch: async () => undefined, deleteFile: async () => undefined,
    }, pid, batchRun.value, container.screening.findBatchJobById!(pid, 'batch-1')!);

    const jobsAfter = container.screening.listJobsByRun(pid, batchRun.value.id);
    expect(jobsAfter.find((j) => j.id === jobs[0]!.id)?.status).toBe('SUCCEEDED');
    expect(jobsAfter.find((j) => j.id === jobs[1]!.id)?.status).toBe('FAILED');

    const flexRun = await startStage1Run(container, pid, {
      protocolVersionId: pvId, runKind: 'PILOT', provider: 'MOCK', modelId: 'mock-stage1',
      thinkingLevel: 'LOW', serviceTier: 'flex', targetScope: 'ALL_CANONICAL', concurrency: 1, minDelayMs: 0, budgetCapUsd: 10,
    });
    if (flexRun.ok) {
      container.screening.claimNextQueuedJob(pid, flexRun.value.id, '2026-01-01T00:00:00Z', 'worker');
      expect(container.screening.resetStaleRunningJobs(pid, '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z', batchRun.value.id)).toBe(0);
    }
    container.close();
  });

  it('supports Stage 3 quote reverification, Stage 4 coding rederive, adapter fixes, and 3-tier context sharding', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-s6-'));
    const prevRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tmpRoot;
    try {
      const { container, pid, pvId } = await setupStage6Project();
      const rec = createManualRecord(container, pid, { title: 'Stage 3+4 Paper', abstract: 'Abstract' });
      if (!rec.ok || !rec.value.recordId) return;
      const recId = rec.value.recordId;
      const pdfRel = 'pdfs/stage6.pdf';
      fs.mkdirSync(path.dirname(path.join(tmpRoot, pdfRel)), { recursive: true });
      fs.writeFileSync(path.join(tmpRoot, pdfRel), '%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF');
      container.fulltexts.insertFileWithTextsAndEvent(pid, {
        id: 'file-s6', projectId: pid, recordId: recId, fileName: 'stage6.pdf', relativePath: pdfRel,
        fileSha256: 'sha-s6', sizeBytes: 1024, pageCount: 3, matchedBy: 'MANUAL', createdAt: '2026-01-01T00:00:00Z', deletedAt: null,
      }, [
        { id: 'pt1', projectId: pid, fileId: 'file-s6', pageNumber: 1, textRaw: `Empirical evaluation of edge DT with 12.5 ms latency. ${'A'.repeat(1600)}`, textNorm: 'empirical evaluation of edge dt with 12.5 ms latency.', extractorVersion: 2, createdAt: '2026-01-01T00:00:00Z' },
        { id: 'pt2', projectId: pid, fileId: 'file-s6', pageNumber: 2, textRaw: `Methods and architecture details. ${'B'.repeat(1600)}`, textNorm: 'methods and architecture details.', extractorVersion: 2, createdAt: '2026-01-01T00:00:00Z' },
        { id: 'pt3', projectId: pid, fileId: 'file-s6', pageNumber: 3, textRaw: 'References\n[1] Doe et al.', textNorm: 'references 1 doe et al.', extractorVersion: 2, createdAt: '2026-01-01T00:00:00Z' },
      ], { id: 'evt-s6', projectId: pid, recordId: recId, status: 'RETRIEVED', source: 'MANUAL', notRetrievedReason: null, fileId: 'file-s6', detailJson: '{}', createdAt: '2026-01-01T00:00:00Z' });
      container.fulltexts.insertFileCheck(pid, { id: 'chk-s6', projectId: pid, fileId: 'file-s6', status: 'OK', reasonsJson: '[]', titleSimilarity: 1, matchedRule: 'DOI', settingsJson: '{}', settingsHash: 'h', checkedAt: '2026-01-01T00:00:00Z' });

      const loadedTextOnly = loadRecordPdfDocument(container, pid, recId, { textOnlyProvider: true });
      expect(loadedTextOnly.exceedsLimits).toBe(false);
      expect(loadedTextOnly.pdfDocument?.extractedText).toContain('[Page 1]');

      const runId = uid(); const callId = uid(); const s3JobId = uid(); const nowIso = '2026-01-01T00:00:00Z';
      container.screening.insertRunWithJobs(pid, {
        id: runId, projectId: pid, protocolVersionId: pvId, stage: 'STAGE_3', runKind: 'PILOT',
        provider: 'MOCK', modelId: 'mock-stage3', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'standard',
        maxOutputTokens: 4096, stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 1, spentUsd: 0,
        status: 'COMPLETED', totalJobs: 1, completedJobs: 1, failedJobs: 0, promptSha256: 'p', schemaSha256: 's',
        modelDataSha256: null, pdfTokensPerPage: 560, countedInputTokens: null, modelSpecVersion: 1,
        projectStageSettingsVersion: 1, createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      }, [{ id: s3JobId, projectId: pid, runId, recordId: recId, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso }]);
      container.screening.insertLlmCall(pid, {
        id: callId, projectId: pid, runId, jobId: s3JobId, recordId: recId, attemptNumber: 1, provider: 'MOCK', modelId: 'mock-stage3',
        thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'standard',
        temperature: 1, maxOutputTokens: 4096, inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: 'r3',
        rawResponseText: '{}', rawRequestJson: null, inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: nowIso,
      });
      container.screening.insertStageResult(pid, {
        id: uid(), projectId: pid, runId, llmCallId: callId, recordId: recId, stage: 'STAGE_3',
        payload: { items: { QA1: { score: 1, justification: 'Clear', quotes: [{ quote: 'Empirical evaluation of edge DT with 12.5 ms latency.', location: 'Page 1' }] } } } as never,
        derived: { qaTotal: 1, qaBand: 'LOW', numericScores: { QA1: 1 } as never, thresholdsUsed: { highMin: 6, moderateMin: 4 }, needsHuman: true, needsHumanReasons: [], quoteChecks: [] },
        decision: null, primaryCode: null, allCodes: [], qaTotal: 1, qaBand: 'LOW', needsHuman: true, needsHumanReasons: [], quoteChecks: [], createdAt: nowIso,
      });
      const rev = await reverifyRunQuotes(container, pid, runId, { mode: 'APPLY' });
      expect(rev.ok).toBe(true);
      if (rev.ok) expect(rev.value.processedCount).toBe(1);

      const proto = container.protocols.findById(pid, pvId)!;
      const fieldsObj: Record<string, unknown> = {};
      for (const f of proto.codebook.fields) {
        fieldsObj[f.id] = f.type === 'item_list' ? { status: 'NR', items: [] }
          : f.type === 'measurement' ? { status: 'NR', evidence_ids: ['E1'] }
          : f.type === 'multi_choice' || f.type === 'single_choice'
            ? { codes: [f.codes?.[0]?.code ?? 'NR'], evidence_ids: ['E1'], confidence: 'HIGH', needs_review: false }
            : f.type === 'numeric' ? { value: 12.5, unit: 'ms', evidence_ids: ['E1'], confidence: 'HIGH', needs_review: false }
            : f.type === 'boolean' ? { value: true, evidence_ids: ['E1'], confidence: 'HIGH', needs_review: false }
            : { value: 'Edge DT evaluation', evidence_ids: ['E1'], confidence: 'HIGH', needs_review: false };
      }
      const s4RunId = uid(); const s4CallId = uid(); const s4JobId = uid();
      container.screening.insertRunWithJobs(pid, {
        id: s4RunId, projectId: pid, protocolVersionId: pvId, stage: 'STAGE_4', runKind: 'PILOT',
        provider: 'MOCK', modelId: 'mock-s4', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'standard',
        maxOutputTokens: 4096, stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 1, spentUsd: 0,
        status: 'COMPLETED', totalJobs: 1, completedJobs: 1, failedJobs: 0, promptSha256: 'p', schemaSha256: 's',
        modelDataSha256: null, pdfTokensPerPage: 560, countedInputTokens: null, modelSpecVersion: 1,
        projectStageSettingsVersion: 1, createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      }, [{ id: s4JobId, projectId: pid, runId: s4RunId, recordId: recId, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso }]);
      container.screening.insertLlmCall(pid, {
        id: s4CallId, projectId: pid, runId: s4RunId, jobId: s4JobId, recordId: recId, attemptNumber: 1,
        provider: 'MOCK', modelId: 'mock-s4', thinkingLevel: 'LOW', status: 'completed', errorCode: null,
        errorMessage: null, interactionId: null, serviceTier: 'standard', temperature: 1, maxOutputTokens: 4096,
        inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: 'rh',
        rawResponseText: JSON.stringify({ fields: fieldsObj, evidence: [{ id: 'E1', quote: 'Empirical evaluation of edge DT with 12.5 ms latency.', location: 'Page 1' }] }),
        rawRequestJson: null, inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: nowIso,
      });
      expect(rederiveStage1Run(container, pid, s4RunId).ok).toBe(true);
      expect(container.coding.getCurrentByRecordId(pid, recId, 'AI')).not.toBeNull();

      upsertModelProfile(container, { id: 'prof-ollama', label: 'Small Ollama', provider: 'OLLAMA', modelId: 'llama3.2', baseUrl: 'http://127.0.0.1:11434', contextWindowTokens: 700, maxOutputTokens: 256, temperature: 0, inputUsdPerMtok: 0, outputUsdPerMtok: 0, supportsVision: false, isDefault: false });
      const shardRun = { id: uid(), projectId: pid, protocolVersionId: pvId, stage: 'STAGE_2' as const, runKind: 'PILOT' as const, provider: 'OLLAMA' as const, modelId: 'llama3.2', thinkingLevel: 'LOW' as const, temperature: 0, serviceTier: 'standard' as const, maxOutputTokens: 256, stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 0, spentUsd: 0, status: 'RUNNING' as const, totalJobs: 1, completedJobs: 0, failedJobs: 0, promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560, countedInputTokens: null, modelSpecVersion: 1, projectStageSettingsVersion: 1, createdAt: nowIso, startedAt: nowIso, finishedAt: null };
      const shardRes = await prepareShardedContextForRunStep({
        deps: { ...container, llmProvider: { async generate() { return { status: 'completed', rawResponseText: 'Shard note [Page 1]', inputTokens: 10, outputTokens: 5, thinkingTokens: 0, durationMs: 5 }; } } },
        projectId: pid, run: shardRun, stage: 'STAGE_2', stageCfg: { systemPrompt: 'Assess paper.', userPromptTemplate: '{{full_text}}' },
        record: container.identification.findRecordById(pid, recId)!, pdfDocument: loadedTextOnly.pdfDocument, serviceTier: 'standard',
      });
      expect(shardRes.handled).toBe(true);
      expect(shardRes.contextTier).toBe('RELEVANT_PAGE_SHARDS');
      expect(shardRes.userPrompt).toContain('Shard note [Page 1]');

      const anth = new AnthropicAdapter({ isUnlocked: () => true, getUnlockedSecrets: () => ({ ANTHROPIC_API_KEY: 'sk-ant' }) } as never, async () =>
        new Response(JSON.stringify({ content: [{ type: 'text', text: 'Prose' }, { type: 'tool_use', input: { decision: 'INCLUDE' } }], usage: { input_tokens: 5, output_tokens: 5 } }), { status: 200 }));
      expect(JSON.parse((await anth.generate({ provider: 'ANTHROPIC', modelId: 'claude-3-7', systemPrompt: 's', userPrompt: 'u', responseSchema: { type: 'object' }, thinkingLevel: 'LOW', recordId: 'r', attemptNumber: 1 })).rawResponseText)).toEqual({ decision: 'INCLUDE' });
      let seenBody: Record<string, unknown> = {};
      await new LocalOpenAiAdapter({ provider: 'OPENROUTER', isLocal: false, fetchFn: async (_u, init) => { seenBody = JSON.parse(String(init?.body ?? '{}')); return new Response(JSON.stringify({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] }), { status: 200 }); } }).generate({ provider: 'OPENROUTER', modelId: 'openai/o3-mini', systemPrompt: 's', userPrompt: 'u', responseSchema: {}, thinkingLevel: 'LOW', maxOutputTokens: 512, temperature: 0.2, recordId: 'r', attemptNumber: 1 });
      expect(seenBody.max_completion_tokens).toBe(512);
      expect(seenBody.temperature).toBeUndefined();
      expect(GeminiBatchProvider).toBeDefined();
      container.close();
    } finally {
      if (prevRoot === undefined) delete process.env.SLR_PDF_ROOT; else process.env.SLR_PDF_ROOT = prevRoot;
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
