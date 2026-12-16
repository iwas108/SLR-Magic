import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import {
  drawStage2Pilot,
  getStage2PilotEligibility,
} from '../use-cases/stage2-pilot-helper';
import {
  classifyV1Disagreement,
  getValidationWorkbench,
} from '../use-cases/validation-use-cases';
import {
  setupFrozenProtocol,
  setupRecordsWithFiles,
  setupStage2ReferenceDecisions,
} from './m5-3-stage2-setup';

describe('M5.3.1 Stage 2 Pilot Drawing & Preview Protection Tests (A2 & B5)', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m53-pilot-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('preview and run NEVER draw or write samples/audit rows without an existing pilot', async () => {
    const proj = createProject(container, { name: 'Pilot Protection Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    const pvId = setupFrozenProtocol(container, project.id);

    setupRecordsWithFiles(container, project.id, 10);

    const prevRes = previewStage1Run(container, project.id, {
      protocolVersionId: pvId,
      stage: 'STAGE_2',
      targetScope: 'STAGE2_PILOT_82',
      provider: 'MOCK',
      modelId: 'mock-model',
    });

    expect(prevRes.ok).toBe(false);
    if (!prevRes.ok) {
      expect(prevRes.error).toContain('No Stage 2 pilot sample drawn yet');
    }

    // Verify ZERO samples and ZERO audit events were written
    const samples = container.validation.listSamples(project.id);
    expect(samples.length).toBe(0);

    const auditEvents = container.auditEvents.listByProject(project.id);
    const sampleAuditEvents = auditEvents.filter((ev) => ev.eventType === 'SAMPLE_DRAWN');
    expect(sampleAuditEvents.length).toBe(0);

    const startRes = await startStage1Run(container, project.id, {
      protocolVersionId: pvId,
      stage: 'STAGE_2',
      runKind: 'PILOT',
      targetScope: 'STAGE2_PILOT_82',
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'HIGH',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    expect(startRes.ok).toBe(false);
    if (!startRes.ok) {
      expect(startRes.error).toContain('No Stage 2 pilot sample drawn yet');
    }
  });

  it('drawStage2Pilot checks 42 includes and strata, refusing without override if <42', async () => {
    const proj = createProject(container, { name: 'Pilot Draw Rules Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    seedProtocolFromDocs(container, project.id);

    // Setup 60 records with files: 20 includes (fewer than 42) and 40 exclusions
    const records = setupRecordsWithFiles(container, project.id, 60);
    setupStage2ReferenceDecisions(container, project.id, records, 20);

    const elBefore = getStage2PilotEligibility(container, project.id);
    expect(elBefore.isDrawn).toBe(false);
    expect(elBefore.includedWithPdfCount).toBe(20);
    expect(elBefore.canDrawWithoutOverride).toBe(false);
    expect(elBefore.exclusionStrata.length).toBeGreaterThan(0);

    // Attempt draw without override reason -> must be refused
    const drawFail = drawStage2Pilot(container, project.id, { seed: 'test-seed' });
    expect(drawFail.ok).toBe(false);
    if (!drawFail.ok) {
      expect(drawFail.error).toContain('only 20/42 reference includes have an eligible PDF');
      expect(drawFail.error).toContain('typed override reason is required');
    }

    // Attempt draw with override reason -> succeeds
    const drawWithOverride = drawStage2Pilot(container, project.id, {
      seed: 'test-seed-1',
      overrideReason: 'Testing pilot with available 20 includes',
    });
    expect(drawWithOverride.ok).toBe(true);
    if (!drawWithOverride.ok) return;

    expect(drawWithOverride.value.sample.targetSize).toBe(20 + 40); // 20 includes + 40 exclusions
    expect(drawWithOverride.value.strata.some((s) => s.arm === 'INCLUDE')).toBe(true);

    const elAfter = getStage2PilotEligibility(container, project.id);
    expect(elAfter.isDrawn).toBe(true);
    expect(elAfter.overrideReason).toBe('Testing pilot with available 20 includes');
    expect(elAfter.strata).toBeDefined();

    // Verify workbench returns stage2PilotEligibility
    const wb = getValidationWorkbench(container, project.id);
    expect(wb.ok).toBe(true);
    if (wb.ok) {
      expect(wb.value.stage2PilotEligibility?.isDrawn).toBe(true);
      expect(wb.value.stage2PilotEligibility?.targetSize).toBe(60);
    }
  });

  it('draws full 82 records when 42 includes and >=40 exclusions exist, without override', async () => {
    const proj = createProject(container, { name: 'Full 82 Draw Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    const pvId = setupFrozenProtocol(container, project.id);

    const records = setupRecordsWithFiles(container, project.id, 90);
    setupStage2ReferenceDecisions(container, project.id, records, 42);

    const el = getStage2PilotEligibility(container, project.id);
    expect(el.canDrawWithoutOverride).toBe(true);
    expect(el.includedWithPdfCount).toBe(42);

    const drawRes = drawStage2Pilot(container, project.id, { seed: 'pilot-seed-82' });
    expect(drawRes.ok).toBe(true);
    if (!drawRes.ok) return;

    expect(drawRes.value.recordIds.length).toBe(82);
    expect(drawRes.value.sample.targetSize).toBe(82);

    // Now previewStage1Run with STAGE2_PILOT_82 succeeds
    const prevRes = previewStage1Run(container, project.id, {
      protocolVersionId: pvId,
      stage: 'STAGE_2',
      targetScope: 'STAGE2_PILOT_82',
      provider: 'MOCK',
      modelId: 'mock-model',
    });
    expect(prevRes.ok).toBe(true);
    if (prevRes.ok) {
      expect(prevRes.value.targetRecordCount).toBe(82);
    }

    // Ensure sample count in DB is still exactly 1 (preview did not add any sample)
    const samples = container.validation.listSamples(project.id);
    expect(samples.length).toBe(1);
  });

  it('computes Stage 2 pilot comparison with 82 records, Wilson 95% CI and disagreement labels (B5)', async () => {
    const proj = createProject(container, { name: 'Pilot Comparison B5 Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    const pvId = setupFrozenProtocol(container, project.id);

    const records = setupRecordsWithFiles(container, project.id, 82);
    const nowIso = container.clock.nowIso();
    const refDecs = setupStage2ReferenceDecisions(container, project.id, records, 42);

    const pastRunId = 'run-pilot-b5';
    container.screening.insertRunWithJobs(
      project.id,
      {
        id: pastRunId, projectId: project.id, protocolVersionId: pvId,
        stage: 'STAGE_2', runKind: 'PILOT', provider: 'MOCK',
        modelId: 'mock-model', thinkingLevel: 'HIGH', temperature: 0.2,
        serviceTier: 'flex', maxOutputTokens: 4096, concurrency: 1, minDelayMs: 0,
        budgetCapUsd: 10, spentUsd: 0.1, status: 'COMPLETED', totalJobs: 82, completedJobs: 82,
        failedJobs: 0, promptSha256: 'a'.repeat(64), schemaSha256: 'b'.repeat(64),
        modelDataSha256: 'c'.repeat(64), pdfTokensPerPage: 560,
        createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      },
      records.map((r) => ({
        id: `job-${r.id}`, projectId: project.id, runId: pastRunId, recordId: r.id,
        status: 'SUCCEEDED' as const, attempts: 1, lastError: null,
        createdAt: nowIso, updatedAt: nowIso,
      }))
    );

    // Insert v2 model stage results for all 82 records (70 agreements and 12 disagreements)
    for (let i = 0; i < 82; i++) {
      const rec = records[i]!;
      const isDisagreement = i >= 35 && i < 47;
      const ref = refDecs[i]!;
      const v2Decision = isDisagreement ? (ref.decision === 'INCLUDE' ? 'EXCLUDE' : 'INCLUDE') : ref.decision;
      const v2Code = v2Decision === 'EXCLUDE' ? 'EC-4' : null;
      const callId = `call-${rec.id}`;

      container.screening.insertLlmCall(project.id, {
        id: callId, projectId: project.id, runId: pastRunId, jobId: `job-${rec.id}`,
        recordId: rec.id, provider: 'MOCK', attemptNumber: 1, modelId: 'mock-model',
        thinkingLevel: 'HIGH', status: 'completed', errorCode: null, errorMessage: null,
        interactionId: `int-${i}`, serviceTier: 'flex', temperature: 0.2, maxOutputTokens: 4096,
        inputMethod: 'inline', pdfSha256: `sha-${rec.id}`, fileUri: null, requestHash: `hash-${i}`,
        rawResponseText: '{}', rawRequestJson: '{}', inputTokens: 5000, outputTokens: 300,
        thinkingTokens: 1000, cachedTokens: 0, usageJson: '{}', costUsd: 0.005, warning: null,
        durationMs: 1000, sdkVersion: '2.30.0', createdAt: nowIso,
      });

      container.screening.insertStageResult(project.id, {
        id: `sr-${rec.id}`, projectId: project.id, recordId: rec.id, stage: 'STAGE_2',
        decision: v2Decision, primaryCode: v2Code,
        allCodes: v2Code ? [v2Code] : [], llmCallId: callId, runId: pastRunId,
        derived: {
          decision: v2Decision, primaryCode: v2Code ?? 'NONE', allCodes: v2Code ? [v2Code] : [],
          needsHuman: false, needsHumanReasons: [], quoteChecks: [],
        },
        payload: {
          absent: true,
          reason: 'OUTPUT_TOKEN_CUTOFF',
        },
        qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [],
        createdAt: nowIso,
      });
    }

    // Classify two of the disagreements using M5.1 labels
    const recDis1 = records[35]!;
    const recDis2 = records[36]!;

    const cl1 = classifyV1Disagreement(container, {
      projectId: project.id,
      recordId: recDis1.id,
      stage: 'STAGE_2',
      disagreementLabel: 'PROMPT_ERROR',
      notes: 'Prompt failed on domain edge case',
    });
    expect(cl1.ok).toBe(true);

    const cl2 = classifyV1Disagreement(container, {
      projectId: project.id,
      recordId: recDis2.id,
      stage: 'STAGE_2',
      disagreementLabel: 'INTENDED_D1_D5',
      notes: 'v2 intentionally includes this category per D2',
    });
    expect(cl2.ok).toBe(true);

    const wbRes = getValidationWorkbench(container, project.id);
    expect(wbRes.ok).toBe(true);
    if (!wbRes.ok) return;

    const s2Report = wbRes.value.v1ComparisonStage2;
    expect(s2Report.stage).toBe('STAGE_2');
    expect(s2Report.items.length).toBe(82);

    // 70 agreements out of 82 = 85.36%
    expect(s2Report.agreement.percentAgreement).toBeCloseTo(70 / 82, 3);
    // Wilson 95% CI is computed and valid
    expect(s2Report.agreement.percentAgreementCi95.lower).toBeGreaterThan(0.7);
    expect(s2Report.agreement.percentAgreementCi95.upper).toBeLessThan(0.95);
    expect(s2Report.agreement.percentAgreementCi95.lower).toBeLessThan(s2Report.agreement.percentAgreement);
    expect(s2Report.agreement.percentAgreement).toBeLessThan(s2Report.agreement.percentAgreementCi95.upper);

    // Verify disagreement classification counts
    expect(s2Report.disagreementCounts.PROMPT_ERROR).toBe(1);
    expect(s2Report.disagreementCounts.INTENDED_D1_D5).toBe(1);
    expect(s2Report.disagreementCounts.UNCLASSIFIED).toBe(10);
  });
});
