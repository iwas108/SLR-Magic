import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handlePostValidationAction } from '@/api/validation-handlers';
import { createContainer, type AppContainer } from '@/infra/container';
import { ValidationD38ReadinessPanel } from '@/ui/screens/validation/ValidationD38ReadinessPanel';
import { ValidationIndependentCoreSetup } from '@/ui/screens/validation/ValidationIndependentCoreSetup';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { resolveStageSourceVersion } from '../use-cases/protocol-lineage-use-cases';
import { supersedeIndependentCoreSample } from '../use-cases/independent-core-supersession';
import { drawIndependentCoreSample, exportIndependentCoreAgreementCsv, loadIndependentCoreCheckState } from '../use-cases/independent-core-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { buildReplicationBundleArchive } from '../use-cases/replication-bundle-builder';
import { exportMethodsLog, exportValidationResults } from '../use-cases/reporting-use-cases';
import { insertIncludedPaper, makeStage4Coding, seedFrozenV2Protocol } from './fixtures/m5-45a-fixtures';
import { extractRenderedText } from './fixtures/rendered-labels-fixtures';

function addRecordWithArm(container: AppContainer, projectId: string, title: string, searchArm: 'S1' | 'BACKWARD_CITATION' | 'MANUAL'): string {
  const res = createManualRecord(container, projectId, { title, authors: 'Author, A.', year: '2026', searchArm });
  if (!res.ok || !res.value.recordId) throw new Error(`Failed create ${title}`);
  return res.value.recordId;
}

describe('M5.45b D38 snowball draw, readiness panel, replacement scoping, and exports', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m545b-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      textsDbPath: path.join(tempDir, 'texts.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('computes D38 readiness, gates incomplete pools unless confirmed, draws n=5 from OTHER_METHODS_ONLY, locks all 5 until done, scopes replacements, and populates exports', async () => {
    const p = createProject(container, { name: 'M5.45b D38 Draw', description: 'Snowball D38' });
    if (!p.ok) throw new Error('project failed');
    const projectId = p.value.id;
    const { protocolId, codebookVersion } = seedFrozenV2Protocol(container, projectId);
    const nowIso = container.clock.nowIso();
    const preCutoffIso = new Date(2026, 10, 26, 12, 0, 0, 0).toISOString();
    const postCutoffIso = new Date(2026, 10, 27, 12, 0, 0, 0).toISOString();

    const dbOld = insertIncludedPaper(container, projectId, 'DB Old Sample', 'S1');
    const dbEligibleOnlyInLegacy = insertIncludedPaper(container, projectId, 'DB Later Paper', 'S1');
    const sbEligible = [
      insertIncludedPaper(container, projectId, 'Snowball Eligible 1', 'BACKWARD_CITATION'),
      insertIncludedPaper(container, projectId, 'Snowball Eligible 2', 'FORWARD_CITATION'),
      insertIncludedPaper(container, projectId, 'Snowball Eligible 3', 'GS1'),
      insertIncludedPaper(container, projectId, 'Snowball Eligible 4', 'GS2'),
      insertIncludedPaper(container, projectId, 'Snowball Eligible 5', 'BACKWARD_CITATION'),
      insertIncludedPaper(container, projectId, 'Snowball Eligible 6', 'FORWARD_CITATION'),
    ];
    const sbExposed = insertIncludedPaper(container, projectId, 'Snowball PreCutoff AI', 'GS1');
    const sbManual = insertIncludedPaper(container, projectId, 'Manual NonArm', 'MANUAL');

    const sbAwaitingS1 = addRecordWithArm(container, projectId, 'Snowball Awaiting S1', 'BACKWARD_CITATION');
    const sbAwaitingRet = addRecordWithArm(container, projectId, 'Snowball Awaiting Ret', 'BACKWARD_CITATION');
    container.screening.insertHumanDecision(projectId, {
      id: 'dec-s1-ret', projectId, recordId: sbAwaitingRet, stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'inc', protocolVersionId: null, createdAt: nowIso,
    });
    const sbNotAssessedS2 = addRecordWithArm(container, projectId, 'Snowball S2 NotAssessed', 'BACKWARD_CITATION');
    container.screening.insertHumanDecision(projectId, {
      id: 'dec-s1-na', projectId, recordId: sbNotAssessedS2, stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'inc', protocolVersionId: null, createdAt: nowIso,
    });
    const s2SourceId = resolveStageSourceVersion(container.protocols, projectId, protocolId, 'STAGE_2').sourceVersionId;
    container.screening.insertRunWithJobs(
      projectId,
      {
        id: 'run-na', projectId, protocolVersionId: s2SourceId, stage: 'STAGE_2', runKind: 'PRODUCTION',
        provider: 'MOCK', modelId: 'gemini-test', thinkingLevel: 'MEDIUM', temperature: 1, serviceTier: 'batch',
        maxOutputTokens: 8192, stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
        totalJobs: 1, completedJobs: 0, failedJobs: 1, status: 'COMPLETED', promptSha256: 'p', schemaSha256: 's',
        modelDataSha256: null, pdfTokensPerPage: null, createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      },
      [{ id: 'job-na', projectId, runId: 'run-na', recordId: sbNotAssessedS2, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso }]
    );
    container.screening.insertLlmCall(projectId, {
      id: 'call-na', projectId, runId: 'run-na', jobId: 'job-na', recordId: sbNotAssessedS2, attemptNumber: 1,
      provider: 'MOCK', modelId: 'gemini-test', thinkingLevel: 'MEDIUM', status: 'error',
      errorCode: 'LLM_TIMEOUT', errorMessage: 'timeout', interactionId: null, serviceTier: 'batch', temperature: 1,
      maxOutputTokens: 8192, inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: 'req-na',
      rawResponseText: '', rawRequestJson: null, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cachedTokens: 0,
      usageJson: null, costUsd: 0, durationMs: 100, sdkVersion: '2.30.0', createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-s2-na', projectId, runId: 'run-na', llmCallId: 'call-na', recordId: sbNotAssessedS2, stage: 'STAGE_2',
      payload: {}, derived: {}, decision: null, outcomeStatus: 'NOT_ASSESSED', errorCode: 'LLM_TIMEOUT',
      primaryCode: 'NONE', allCodes: [], qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: nowIso,
    });

    for (const [i, id] of [dbOld, dbEligibleOnlyInLegacy, sbEligible[0]!, sbEligible[1]!, sbEligible[2]!, sbEligible[3]!, sbEligible[4]!].entries()) {
      container.coding.insertCodingRecord(projectId, makeStage4Coding({
        id: `ai-${i}`, projectId, recordId: id, protocolVersionId: protocolId, codebookVersion,
        coderType: 'AI', status: 'VALID', latencyR: true, quoteText: `Q_${i}`, createdAt: postCutoffIso,
      }));
    }
    container.coding.insertCodingRecord(projectId, makeStage4Coding({
      id: 'ai-exp', projectId, recordId: sbExposed, protocolVersionId: protocolId, codebookVersion,
      coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'Q_EXP', createdAt: preCutoffIso,
    }));

    drawIndependentCoreSample(container, { projectId, seed: 'stage4-independent-core', targetSize: 1, excludedRecordIds: [dbEligibleOnlyInLegacy, ...sbEligible, sbExposed, sbManual] });
    supersedeIndependentCoreSample(container, { projectId, decisionId: 'D38', reason: 'Contaminated D37 audit', enablePreDrawLock: true });

    const preDrawState = loadIndependentCoreCheckState(container, projectId);
    expect(preDrawState.defaultSeed).toBe('stage4-independent-core-snowball');
    expect(preDrawState.poolScope).toBe('OTHER_METHODS_ONLY');
    expect(preDrawState.readiness).toMatchObject({
      eligiblePoolCount: 6,
      awaitingStage1Count: 1,
      awaitingRetrievalCount: 1,
      notAssessedStage2Count: 1,
      includesWithoutAiStage4Count: 1,
      excludedExposedBeforeCutoffCount: 1,
      hasAwaitingWork: true,
      isReadyToFreeze: false,
    });

    const unconfirmed = await handlePostValidationAction(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/validation`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'draw_independent_core_sample', poolScope: 'OTHER_METHODS_ONLY', targetSize: 5 }),
    }), container);
    expect(unconfirmed.status).toBe(409);

    const drawRes = await handlePostValidationAction(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/validation`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'draw_independent_core_sample',
        poolScope: 'OTHER_METHODS_ONLY',
        confirmIncompletePool: true,
        targetSize: 5,
        excludedQueries: ['4HCEGGZ7'],
      }),
    }), container);
    expect(drawRes.status).toBe(201);
    const drawn = (await drawRes.json()) as { sample: { id: string; seed: string; poolScope: string; poolFrozenAt: string; populationSize: number }; members: Array<{ recordId: string }> };
    expect(drawn.sample.seed).toBe('stage4-independent-core-snowball');
    expect(drawn.sample.poolScope).toBe('OTHER_METHODS_ONLY');
    expect(drawn.sample.populationSize).toBe(6);
    expect(drawn.sample.poolFrozenAt).toBeTruthy();
    expect(drawn.members).toHaveLength(5);
    for (const m of drawn.members) {
      expect(sbEligible).toContain(m.recordId);
      expect(m.recordId).not.toBe(sbExposed);
      expect(m.recordId).not.toBe(sbManual);
      expect(m.recordId).not.toBe(sbAwaitingS1);
    }

    const drawnEv = container.auditEvents.listByProject(projectId).find((e) => e.eventType === 'SAMPLE_DRAWN' && e.entityId === drawn.sample.id);
    const drawnPayload = JSON.parse(drawnEv!.payloadJson) as { poolScope: string; poolFrozenAt: string; populationSha256: string; populationRecordIds: string[] };
    expect(drawnPayload.poolScope).toBe('OTHER_METHODS_ONLY');
    expect(drawnPayload.poolFrozenAt).toBe(drawn.sample.poolFrozenAt);
    expect(drawnPayload.populationSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(drawnPayload.populationRecordIds).toEqual([...sbEligible].sort());

    const activeState = loadIndependentCoreCheckState(container, projectId);
    expect(activeState.isBlindComplete).toBe(false);

    const valLocked = exportValidationResults(container, projectId);
    expect(valLocked.ok && valLocked.value.csv).toContain('Blind Lock Pending');
    expect(valLocked.ok && valLocked.value.csv).toContain('Superseded sample (D38)');
    const mLogLocked = exportMethodsLog(container, projectId);
    expect(mLogLocked.ok && JSON.parse(mLogLocked.value.json).independentCoreCheckAudit.activeSample.blindLocked).toBe(true);

    const lockedDetailCsv = exportIndependentCoreAgreementCsv(container, projectId, 'detail');
    expect(lockedDetailCsv.ok && lockedDetailCsv.value).toContain('pool_frozen_at');
    expect(lockedDetailCsv.ok && lockedDetailCsv.value).toContain(drawn.sample.poolFrozenAt);

    const laterIso = new Date(container.clock.nowMs() + 60_000).toISOString();
    const remainingSb = sbEligible.find((id) => !drawn.members.some((m) => m.recordId === id))!;
    container.screening.insertHumanDecision(projectId, {
      id: 'dec-s2-excl-drawn0', projectId, recordId: drawn.members[0]!.recordId, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'excluded', protocolVersionId: null, createdAt: laterIso,
    });
    const repRes = await handlePostValidationAction(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/validation`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'replace_ineligible_independent_core_draws' }),
    }), container);
    expect(repRes.status).toBe(200);
    const repJson = (await repRes.json()) as { withdrawnCount: number; replacedCount: number };
    expect(repJson.withdrawnCount).toBe(1);
    expect(repJson.replacedCount).toBe(1);
    const activeIdsAfterRep = loadIndependentCoreCheckState(container, projectId).members.filter((m) => m.drawStatus === 'ACTIVE').map((m) => m.recordId);
    expect(activeIdsAfterRep).toContain(remainingSb);
    expect(activeIdsAfterRep).not.toContain(dbEligibleOnlyInLegacy);

    for (const mId of activeIdsAfterRep) {
      reviewCodingRecord(container, {
        projectId, recordId: mId, reviewerId: 'researcher', protocolVersionId: protocolId, codingRole: 'BLIND_CORE_CHECK',
        payload: makeStage4Coding({ id: `bh-${mId}`, projectId, recordId: mId, protocolVersionId: protocolId, codebookVersion, coderType: 'HUMAN', status: 'INCOMPLETE', latencyR: true, quoteText: '', createdAt: nowIso }).payload,
      });
    }

    const finalState = loadIndependentCoreCheckState(container, projectId);
    expect(finalState.isBlindComplete).toBe(true);
    const valFinal = exportValidationResults(container, projectId);
    expect(valFinal.ok && valFinal.value.csv).toContain('Independent Core-Field Check');
    expect(valFinal.ok && valFinal.value.csv).toContain(drawnPayload.populationSha256);
    const bundle = await buildReplicationBundleArchive({ ...container, renderPrismaSvgToPdf: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46]) }, projectId);
    expect(bundle.ok).toBe(true);
    if (bundle.ok) {
      const mLogBundle = JSON.parse(bundle.value.bundleFiles['methods_log.json']!);
      expect(mLogBundle.independentCoreCheckAudit.activeSample.seed).toBe('stage4-independent-core-snowball');
      expect(mLogBundle.independentCoreCheckAudit.supersededSamples).toHaveLength(1);
    }

    const html = renderToString(
      React.createElement(ValidationD38ReadinessPanel, { readiness: preDrawState.readiness })
    ) + renderToString(
      React.createElement(ValidationIndependentCoreSetup, {
        check: preDrawState, seed: 'stage4-independent-core-snowball', targetSize: 5, exclusionsText: '',
        isRedraw: false, busy: false, hasOnDrawSample: true,
        onSeedChange: () => {}, onTargetSizeChange: () => {}, onExclusionsTextChange: () => {},
        onCancelRedraw: () => {}, onConfirmDraw: () => {},
      })
    );
    expect(html).toContain('d38-readiness-panel');
    expect(html).toContain('d38-confirm-incomplete-pool-checkbox');
    expect(extractRenderedText(html)).not.toMatch(/[a-z0-9]+_[a-z0-9_]+/i);
  });
});
