import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import {
  isStage3PilotBlindPending,
  submitHumanStage3Decision,
} from '../use-cases/review-use-cases';
import { computeStage3PilotAgreement } from '../use-cases/stage3-agreement-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import { executeStage4Run } from '../use-cases/coding-use-cases';
import { CodingAgreementUseCases } from '../use-cases/coding-agreement-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { buildCodingCheckReport } from '../use-cases/validation-use-cases';
import { setupFrozenProtocol, setupRecordsWithFiles } from './m5-3-stage2-setup';

describe('M5.25 Pilot Blind Save Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m525-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('saves blind human Stage 3 scores before AI runs and computes agreement when AI runs later', () => {
    const projRes = createProject(container, { name: 'M5.25 Stage 3 Blind Save' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;
    const pvId = setupFrozenProtocol(container, projectId);
    const records = setupRecordsWithFiles(container, projectId, 10);
    const ids = records.map((r) => r.id);

    // Human Stage 2 INCLUDE for all records so pilot sample can be drawn
    for (let i = 0; i < ids.length; i++) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd-s2-${i}`, projectId, recordId: ids[i]!, stage: 'STAGE_2', mode: 'STANDARD',
        sampleId: null, decision: 'INCLUDE', primaryCode: null, allCodes: [],
        qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'Stage 2 Include',
        createdAt: `2026-01-01T00:00:0${i}Z`,
      });
    }

    // Draw pilot sample with 10 records
    const pilotRes = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: ids,
    });
    expect(pilotRes.ok).toBe(true);
    if (!pilotRes.ok) return;

    // Prior to human scoring, pilotBlindPending is true for record 0
    const allStage3HumanBefore = container.screening.listHumanDecisions(projectId, 'STAGE_3');
    expect(isStage3PilotBlindPending(pilotRes.value, ids[0]!, allStage3HumanBefore, pvId)).toBe(true);

    // Human scores record 0 FIRST (no AI Stage 3 result exists yet!)
    const humanSaveRes = submitHumanStage3Decision(container, projectId, {
      recordId: ids[0]!,
      protocolVersionId: pvId,
      mode: 'STANDARD',
      qaScores: { QA1: 1.0, QA2: 1.0, QA3: 1.0, QA4: 0.5, QA5: 0.5, QA6: 1.0, QA7: 0.5, QA8: 1.0 },
      rationale: 'Blind pilot appraisal',
    });

    expect(humanSaveRes.ok).toBe(true);
    if (!humanSaveRes.ok) return;
    expect(humanSaveRes.value.humanDecision.protocolVersionId).toBe(pvId);
    expect(humanSaveRes.value.humanDecision.qaTotal).toBe(6.5);
    expect(humanSaveRes.value.humanDecision.qaBand).toBe('HIGH');

    // After human saves, pilotBlindPending becomes false
    const allStage3HumanAfter = container.screening.listHumanDecisions(projectId, 'STAGE_3');
    expect(isStage3PilotBlindPending(pilotRes.value, ids[0]!, allStage3HumanAfter, pvId)).toBe(false);

    // Now AI Stage 3 runs LATER for record 0
    const runId = 'run-stage3-later';
    container.screening.insertRunWithJobs(
      projectId,
      {
        id: runId, projectId, protocolVersionId: pvId, stage: 'STAGE_3', runKind: 'PILOT',
        provider: 'MOCK', modelId: 'mock-gemini-pro', thinkingLevel: 'HIGH', temperature: null,
        serviceTier: null, maxOutputTokens: null, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10,
        spentUsd: 0, status: 'COMPLETED', totalJobs: 1, completedJobs: 1, failedJobs: 0,
        promptSha256: 'p1', schemaSha256: 's1', modelDataSha256: null, pdfTokensPerPage: null,
        sampleId: pilotRes.value.sample.id, startedAt: '2026-01-02T12:00:00Z',
        finishedAt: '2026-01-02T12:01:00Z', createdAt: '2026-01-02T12:00:00Z',
      },
      [{
        id: `job-${runId}-${ids[0]!}`, projectId, runId, recordId: ids[0]!, status: 'SUCCEEDED',
        attempts: 1, lastError: null, claimedBy: null, claimedAt: null,
        createdAt: '2026-01-02T12:00:00Z', updatedAt: '2026-01-02T12:01:00Z',
      }]
    );

    const callId = 'call-stage3-0';
    container.screening.insertLlmCall(projectId, {
      id: callId, projectId, runId, jobId: `job-${runId}-${ids[0]!}`, recordId: ids[0]!,
      provider: 'MOCK', attemptNumber: 1, modelId: 'mock-gemini-pro', thinkingLevel: 'HIGH',
      status: 'completed', errorCode: null, errorMessage: null, interactionId: null,
      serviceTier: null, temperature: null, maxOutputTokens: null, inputMethod: 'text_only',
      pdfSha256: null, fileUri: null, requestHash: 'h', rawResponseText: '{}', rawRequestJson: '{}',
      inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: '{}',
      costUsd: 0, warning: null, durationMs: 10, sdkVersion: null, createdAt: '2026-01-02T12:00:30Z',
    });

    container.screening.insertStageResult(projectId, {
      id: 'sr-stage3-0', projectId, recordId: ids[0]!, runId, llmCallId: callId,
      stage: 'STAGE_3', decision: null, primaryCode: null, allCodes: [], qaTotal: 6.5, qaBand: 'HIGH',
      needsHuman: false, needsHumanReasons: [],
      payload: {
        items: {
          QA1: { score: 1.0 }, QA2: { score: 1.0 }, QA3: { score: 1.0 }, QA4: { score: 0.5 },
          QA5: { score: 0.5 }, QA6: { score: 1.0 }, QA7: { score: 0.5 }, QA8: { score: 1.0 },
        },
      },
      derived: {}, quoteChecks: [], createdAt: '2026-01-02T12:01:00Z',
    });

    // Compute Stage 3 pilot agreement: human score (older) and AI result (newer) are paired
    const agreeRes = computeStage3PilotAgreement(container, projectId, pvId);
    expect(agreeRes.ok).toBe(true);
    if (!agreeRes.ok) return;

    expect(agreeRes.value.bandItem.percentAgreement).toBe(100);
    const qa1Item = agreeRes.value.items.find((it) => it.item === 'QA1');
    expect(qa1Item?.percentAgreement).toBe(100);
    expect(agreeRes.value.recordDetails.some((d) => d.recordId === ids[0]!)).toBe(true);
  });

  it('saves blind human Stage 4 coding before AI runs and preserves human record when AI runs later', async () => {
    const projRes = createProject(container, { name: 'M5.25 Stage 4 Blind Save' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;

    // Seed protocol with codebook v2 (contains accuracy_reporting in models)
    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const cbV2Path = path.resolve(process.cwd(), 'docs/codebook_v2_draft.json');
    const cbV2 = JSON.parse(fs.readFileSync(cbV2Path, 'utf8'));
    const draft = container.protocols.findById(projectId, seedRes.value.id)!;
    container.protocols.updateDraft(projectId, { ...draft, codebook: cbV2 });
    const frzRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!frzRes.ok) throw new Error('Failed to freeze protocol');
    const pvId = frzRes.value.id;

    const records = setupRecordsWithFiles(container, projectId, 2);
    const recordId = records[0]!.id;

    // Stage 2 confirmed human inclusion so record is eligible for Stage 4
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-s2-1', projectId, recordId, stage: 'STAGE_2', mode: 'STANDARD',
      sampleId: null, decision: 'INCLUDE', primaryCode: null, allCodes: [],
      qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'Stage 2 Include',
      createdAt: '2026-01-01T00:00:00Z',
    });

    // Draw pilot sample for recordId
    createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: [recordId],
    });

    // Verify no current coding record exists
    expect(container.coding.getCurrentByRecordId(projectId, recordId)).toBeNull();

    const completeFields: Record<string, unknown> = {};
    const cbFields = (frzRes.value.codebook as unknown as {
      fields: ReadonlyArray<{
        id: string;
        type: string;
        codes?: ReadonlyArray<{ code: string }>;
        item_fields?: Record<string, { type: string; codes?: ReadonlyArray<{ code: string }> }>;
      }>;
    }).fields;
    for (const f of cbFields) {
      if (f.type === 'item_list') completeFields[f.id] = { status: 'NR', items: [] };
      else if (f.type === 'measurement' || f.id === 'trial_duration') completeFields[f.id] = { value: null, status: 'NR', unit: null, raw: null, evidence_ids: [] };
      else completeFields[f.id] = { codes: [f.codes?.some((c) => c.code === 'NR') ? 'NR' : (f.codes?.[0]?.code ?? 'NR')], evidence_ids: ['ev-1'] };
    }
    const modelsDef = cbFields.find((f) => f.id === 'models');
    const modelDefaults: Record<string, string> = {};
    for (const [k, def] of Object.entries(modelsDef?.item_fields ?? {})) {
      if (def.type === 'single_choice') {
        modelDefaults[k] = def.codes?.some((c) => c.code === 'NR') ? 'NR' : (def.codes?.[0]?.code ?? 'NR');
      }
    }

    // Human codes record FIRST before any AI Stage 4 run, setting accuracy_reporting
    const humanReviewed = reviewCodingRecord(container, {
      projectId,
      recordId,
      reviewerId: 'researcher',
      protocolVersionId: pvId,
      payload: {
        evidence: [{ id: 'ev-1', quote: 'RMSE 1.2 on target', location: 'page 1', quote_verified: 'EXACT' }],
        fields: {
          ...(completeFields as Record<string, never>),
          twin_label: { codes: ['DT_SELF'], evidence_ids: ['ev-1'] },
          models: {
            status: 'CODED',
            items: [{
              ...modelDefaults,
              name_verbatim: 'Model A', role: 'DEPLOYED', device_ref: 'NR', family: 'NN_CNN',
              function: 'FORECAST', model_update: 'STATIC', accuracy_reporting: 'ON_TARGET',
              accuracy_metric_verbatim: 'RMSE 1.2', evidence_ids: ['ev-1'],
            }],
          },
        },
      },
    });

    expect(humanReviewed.coderType).toBe('HUMAN');
    expect(humanReviewed.supersededBy).toBeNull();
    expect(humanReviewed.protocolVersionId).toBe(pvId);

    // Current record in DB is the human record
    const curBeforeAi = container.coding.getCurrentByRecordId(projectId, recordId);
    expect(curBeforeAi?.id).toBe(humanReviewed.id);
    expect(curBeforeAi?.coderType).toBe('HUMAN');

    // Run Stage 4 AI run later with explicit modelId
    const runRes = await executeStage4Run(container, {
      projectId,
      protocolVersionId: pvId,
      modelId: 'mock-stage4-v2',
      thinkingLevel: 'HIGH',
      provider: 'MOCK',
      recordIds: [recordId],
    });
    expect(runRes.processedCount).toBe(1);

    // Human record must NOT be superseded by the AI run and human values are unchanged
    const curAfterAi = container.coding.getCurrentByRecordId(projectId, recordId);
    expect(curAfterAi?.id).toBe(humanReviewed.id);
    expect(curAfterAi?.coderType).toBe('HUMAN');
    expect(curAfterAi?.supersededBy).toBeNull();
    expect(curAfterAi?.payload.fields['models']).toEqual(humanReviewed.payload.fields['models']);

    // The AI record is current (NOT born superseded!)
    const allRecords = container.coding.listAll(projectId);
    const aiRecord = allRecords.find((r) => r.recordId === recordId && r.coderType === 'AI');
    expect(aiRecord).toBeDefined();
    expect(aiRecord?.supersededBy).toBeNull();

    // Both records stay current in listAllCurrent
    const currentRecords = container.coding.listAllCurrent(projectId);
    expect(currentRecords.some((r) => r.id === humanReviewed.id)).toBe(true);
    expect(currentRecords.some((r) => r.id === aiRecord?.id)).toBe(true);

    // Coding Check report in Validation shows the pair including models / accuracy_reporting
    const samples = container.validation.listSamples(projectId);
    const checkReport = buildCodingCheckReport(container, projectId, samples);
    expect(checkReport).not.toBeNull();
    expect(checkReport?.totalPapers).toBe(1);
    expect(checkReport?.items.some((it) => it.fieldId === 'models')).toBe(true);

    // Coding agreement includes accuracy_on_edge_level
    const agreementUseCases = new CodingAgreementUseCases(container);
    const agreementCsv = agreementUseCases.computeCodingAgreement(projectId);
    expect(agreementCsv).toContain('accuracy_on_edge_level');

    // Refuses start when modelId is empty
    await expect(
      executeStage4Run(container, {
        projectId,
        protocolVersionId: pvId,
        modelId: '',
        thinkingLevel: 'HIGH',
        provider: 'MOCK',
      })
    ).rejects.toThrow('Stage 4 start requires an explicit modelId.');
  });
});
