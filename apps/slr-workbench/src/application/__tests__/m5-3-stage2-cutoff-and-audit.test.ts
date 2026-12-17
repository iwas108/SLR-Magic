import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { SimulatedUnpaywallClient } from '@/test-support/retrieval/simulated-unpaywall-client';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  previewStage1Run,
  startStage1Run,
} from '../use-cases/run-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import {
  drawAuditSample,
  promoteAuditIncludeToHumanOverride,
  submitSampleBlindDecision,
} from '../use-cases/validation-use-cases';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import type { Stage2Payload } from '@/domain/screening/types';
import { setupFrozenProtocol, setupRecordsWithFiles } from './m5-3-stage2-setup';

describe('M5.3 Stage 2 Cutoff, Audit & Cost Estimation Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m53-audit-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('4. MAX_TOKENS cutoff routes to human queue with OUTPUT_TOKEN_CUTOFF without retry and is absent from exclusions', async () => {
    const proj = createProject(container, { name: 'Cutoff Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    const pvId = setupFrozenProtocol(container, project.id);

    const recs = setupRecordsWithFiles(container, project.id, 1);
    container.identification.updateRecord(project.id, {
      ...recs[0]!,
      title: 'Study 1 [SIMULATE_MAX_TOKENS] on Edge Digital Twins',
      titleNorm: 'study 1 [simulate_max_tokens] on edge digital twins',
    });

    const runRes = await startStage1Run(container, project.id, {
      protocolVersionId: pvId, stage: 'STAGE_2', runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED', provider: 'MOCK', modelId: 'mock-model',
      thinkingLevel: 'HIGH', concurrency: 1, minDelayMs: 0, budgetCapUsd: 100,
    });
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;

    const stepRes = await executeStage1RunStep(container, project.id, runRes.value.id, 1);
    expect(stepRes.ok).toBe(true);

    const jobs = container.screening.listJobsByRun(project.id, runRes.value.id);
    expect(jobs[0]?.status).toBe('SUCCEEDED');
    expect(jobs[0]?.attempts).toBe(1);

    const sResults = container.screening.listStageResultsByRun(project.id, runRes.value.id);
    expect(sResults.length).toBe(1);
    expect(sResults[0]?.decision).toBeNull();
    expect(sResults[0]?.primaryCode).toBeNull();
    expect(sResults[0]?.allCodes).toEqual([]);
    expect((sResults[0]?.payload as { absent?: boolean })?.absent).toBe(true);
    expect(sResults[0]?.needsHuman).toBe(true);
    expect(sResults[0]?.needsHumanReasons).toEqual(['OUTPUT_TOKEN_CUTOFF']);

    // Stored raw response stays in llm_calls with status incomplete
    const calls = container.screening.listLlmCallsByRun(project.id, runRes.value.id);
    expect(calls.length).toBe(1);
    expect(calls[0]?.status).toBe('incomplete');
    expect(calls[0]?.rawResponseText).toContain('output token limit reached');

    // Run telemetry: absent from exclusion counts
    const telemetry = container.screening.getRunOutcomeCounts!(project.id, runRes.value.id);
    expect(telemetry.excludeCount).toBe(0);
    expect(telemetry.includeCount).toBe(0);
    expect(telemetry.needsHumanCount).toBe(1);
    expect(telemetry.codeCounts).toEqual({});
    expect(telemetry.anyCodeCounts).toEqual({});

    // Exclusion audit population: absent from STAGE2_EXCLUSION_AUDIT
    const auditRes = drawAuditSample(container, {
      projectId: project.id, sampleType: 'STAGE2_EXCLUSION_AUDIT',
      targetSize: 10, seed: 'audit-cutoff',
    });
    expect(auditRes.ok).toBe(false);

    const effStatus = computeEffectiveScreeningStatus({
      recordId: 'rec-s2-001', stageResults: sResults, humanDecisions: [],
    });
    expect(effStatus.needsHuman).toBe(true);
    expect(effStatus.effectiveDecision).toBeNull();
    expect(effStatus.effectivePrimaryCode).toBeNull();
  });

  it('5. Cost preview switches from rough default to pilot measured usage', async () => {
    const proj = createProject(container, { name: 'Cost Preview Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    const proto = seedProtocolFromDocs(container, project.id);
    const pvId = proto.ok ? proto.value.id : '';

    setupRecordsWithFiles(container, project.id, 25);

    const prevBefore = previewStage1Run(container, project.id, {
      protocolVersionId: pvId, stage: 'STAGE_2', targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK', modelId: 'mock-stage2-model',
    });
    expect(prevBefore.ok && prevBefore.value.estimateSourceLabel).toContain('rough default (~560 tokens/page)');

    const nowIso = container.clock.nowIso();
    const pastRunId = 'pilot-run-1';
    const pastJobId = 'job-pilot-1';
    container.screening.insertRunWithJobs(project.id, {
      id: pastRunId, projectId: project.id, protocolVersionId: pvId,
      stage: 'STAGE_2', runKind: 'PILOT', provider: 'MOCK',
      modelId: 'mock-stage2-model', thinkingLevel: 'HIGH', temperature: 0.2,
      serviceTier: 'flex', maxOutputTokens: 4096, concurrency: 1, minDelayMs: 0,
      budgetCapUsd: 5.0, spentUsd: 0.05, status: 'COMPLETED', totalJobs: 20, completedJobs: 20,
      failedJobs: 0, promptSha256: 'a'.repeat(64), schemaSha256: 'b'.repeat(64),
      modelDataSha256: 'c'.repeat(64), pdfTokensPerPage: 560,
      createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
    }, [{
      id: pastJobId, projectId: project.id, runId: pastRunId, recordId: 'rec-s2-001',
      status: 'SUCCEEDED', attempts: 1, lastError: null,
      createdAt: nowIso, updatedAt: nowIso,
    }]);

    for (let i = 1; i <= 20; i++) {
      container.screening.insertLlmCall(project.id, {
        id: `call-pilot-${i}`, projectId: project.id, runId: pastRunId,
        jobId: pastJobId, recordId: `rec-s2-${String(i).padStart(3, '0')}`,
        provider: 'MOCK', attemptNumber: 1, modelId: 'mock-stage2-model',
        thinkingLevel: 'HIGH', status: 'completed', errorCode: null, errorMessage: null,
        interactionId: `int-${i}`, serviceTier: 'flex', temperature: 0.2, maxOutputTokens: 4096,
        inputMethod: 'inline', pdfSha256: 'sha-pdf', fileUri: null, requestHash: `hash-${i}`,
        rawResponseText: '{}', rawRequestJson: '{}', inputTokens: 5200, outputTokens: 350,
        thinkingTokens: 1200, cachedTokens: 0, usageJson: '{"total_input_tokens": 5200}',
        costUsd: 0.005, warning: null, durationMs: 1200, sdkVersion: '2.30.0', createdAt: nowIso,
      });
    }

    const prevAfter = previewStage1Run(container, project.id, {
      protocolVersionId: pvId, stage: 'STAGE_2', targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK', modelId: 'mock-stage2-model', serviceTier: 'flex', thinkingLevel: 'HIGH',
    });
    expect(prevAfter.ok).toBe(true);
    if (prevAfter.ok) {
      expect(prevAfter.value.estimateSource).toBe('PAST_USAGE');
      expect(prevAfter.value.estimateSourceLabel).toContain('from pilot measured usage (20 calls)');
      // B4: 20 calls * 5200 in-tokens = 104000; 20 calls * 10 pages = 200 pages -> 520 tokens/page
      expect(prevAfter.value.assumedPdfTokensPerPage).toBe(520);
      expect(prevAfter.value.outputAllowanceTokens).toBe(350);
      expect(prevAfter.value.thinkingAllowanceTokens).toBe(1200);
      expect(prevAfter.value.estimatedInputTokens).toBe(25 * 10 * 520);
      expect(prevAfter.value.estimatedOutputTokens).toBe(25 * (350 + 1200));
    }
  });

  it('6. 30-record blind exclusion audit, EC-1 human exclusion, and false-negative promotion', async () => {
    const proj = createProject(container, { name: 'Stage 2 Audit Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    const protoRes = seedProtocolFromDocs(container, project.id);
    const pvId = protoRes.ok ? protoRes.value.id : '';

    const records = setupRecordsWithFiles(container, project.id, 35);
    const nowIso = container.clock.nowIso();
    const runId = 'run-s2-audit';

    container.screening.insertRunWithJobs(project.id, {
      id: runId, projectId: project.id, protocolVersionId: pvId,
      stage: 'STAGE_2', runKind: 'PILOT', provider: 'MOCK',
      modelId: 'mock-stage2-model', thinkingLevel: 'HIGH', temperature: 0.2,
      serviceTier: 'flex', maxOutputTokens: 4096, concurrency: 1, minDelayMs: 0,
      budgetCapUsd: 5.0, spentUsd: 0.05, status: 'COMPLETED', totalJobs: 35, completedJobs: 35,
      failedJobs: 0, promptSha256: 'a'.repeat(64), schemaSha256: 'b'.repeat(64),
      modelDataSha256: 'c'.repeat(64), pdfTokensPerPage: 560,
      createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
    }, records.map((r, i) => ({
      id: `job-audit-${i}`, projectId: project.id, runId, recordId: r.id,
      status: 'SUCCEEDED', attempts: 1, lastError: null,
      createdAt: nowIso, updatedAt: nowIso,
    })));

    const dummyPayload: Stage2Payload = {
      criteria: {
        EC1: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC4: { reasoning: 'Excluded by EC4', status: 'VIOLATED', quotes: [], needs_human: false },
        EC5: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC6: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC7: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC8: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC9: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
      },
      twin_label: 'NO_TWIN',
      hil: false,
    };

    for (let i = 0; i < records.length; i++) {
      const r = records[i]!;
      const callId = `call-${r.id}`;
      container.screening.insertLlmCall(project.id, {
        id: callId, projectId: project.id, runId, jobId: `job-audit-${i}`,
        recordId: r.id, provider: 'MOCK', attemptNumber: 1, modelId: 'mock-stage2-model',
        thinkingLevel: 'HIGH', status: 'completed', errorCode: null, errorMessage: null,
        interactionId: `int-${i}`, serviceTier: 'flex', temperature: 0.2, maxOutputTokens: 4096,
        inputMethod: 'inline', pdfSha256: 'sha-pdf', fileUri: null, requestHash: `hash-${i}`,
        rawResponseText: '{}', rawRequestJson: '{}', inputTokens: 5200, outputTokens: 350,
        thinkingTokens: 1200, cachedTokens: 0, usageJson: '{"total_input_tokens": 5200}',
        costUsd: 0.005, warning: null, durationMs: 1200, sdkVersion: '2.30.0', createdAt: nowIso,
      });
      container.screening.insertStageResult(project.id, {
        id: `sr-${r.id}`, projectId: project.id, stage: 'STAGE_2', runId,
        llmCallId: callId, recordId: r.id, decision: 'EXCLUDE', primaryCode: 'EC-4',
        allCodes: ['EC-4'], derived: { decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
        qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [],
        payload: dummyPayload, createdAt: nowIso,
      });
    }

    const sampleRes = drawAuditSample(container, {
      projectId: project.id, sampleType: 'STAGE2_EXCLUSION_AUDIT',
      targetSize: 30, seed: 'audit-seed-30',
    });
    expect(sampleRes.ok).toBe(true);
    if (!sampleRes.ok) return;
    expect(sampleRes.value.sample.stage).toBe('STAGE_2');
    expect(sampleRes.value.members.length).toBe(30);

    const firstRecId = sampleRes.value.members[0]!.recordId;
    const blindRes = submitSampleBlindDecision(container, {
      projectId: project.id, sampleId: sampleRes.value.sample.id,
      recordId: firstRecId, decision: 'EXCLUDE', exclusionCodes: ['EC-1'],
      rationale: 'Review identified at full-text examination',
    });
    expect(blindRes.ok).toBe(true);

    const promoteRes = promoteAuditIncludeToHumanOverride(container, {
      projectId: project.id, recordId: firstRecId, stage: 'STAGE_2',
      rationale: 'Stage 2 false negative discovered during audit',
    });
    expect(promoteRes.ok).toBe(true);
    if (promoteRes.ok) {
      expect(promoteRes.value.stage).toBe('STAGE_2');
      expect(promoteRes.value.decision).toBe('INCLUDE');
    }
  });

  it('7. Container injects SimulatedUnpaywallClient when SLR_E2E=1', async () => {
    const prevVal = process.env.SLR_E2E;
    try {
      process.env.SLR_E2E = '1';
      const pwContainer = await createContainer({
        dbPath: path.join(tempDir, 'pw.db'),
        backupDir: path.join(tempDir, 'pw-backups'),
      });
      try {
        expect(pwContainer.unpaywallClient).toBeInstanceOf(SimulatedUnpaywallClient);
      } finally {
        pwContainer.close();
      }
    } finally {
      if (prevVal === undefined) delete process.env.SLR_E2E;
      else process.env.SLR_E2E = prevVal;
    }
  });
});
