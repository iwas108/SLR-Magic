import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import { computeStage3PilotAgreement } from '../use-cases/stage3-agreement-use-cases';
import { submitHumanStage3Decision } from '../use-cases/review-use-cases';
import { setupFrozenProtocol, setupRecordsWithFiles } from './m5-3-stage2-setup';

describe('M5.14.1 Stage 3 Pilot Agreement Fixes', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5141-agree-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function setupPilotEnvironment() {
    const projRes = createProject(container, { name: 'M5.14.1 Fixes Project' });
    if (!projRes.ok) throw new Error('Project creation failed');
    const projectId = projRes.value.id;
    const pvId = setupFrozenProtocol(container, projectId);

    const records = setupRecordsWithFiles(container, projectId, 3);
    const ids = records.map((r) => r.id);
    for (const id of ids) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd-s2-${id}`,
        projectId,
        recordId: id,
        stage: 'STAGE_2',
        mode: 'STANDARD',
        sampleId: null,
        decision: 'INCLUDE',
        primaryCode: null,
        allCodes: [],
        qaScoresJson: null,
        qaTotal: null,
        qaBand: null,
        rationale: 'Included',
        createdAt: '2026-01-02T00:00:00Z',
      });
    }

    const pilotRes = createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: ids });
    if (!pilotRes.ok) throw new Error('Pilot creation failed');

    // Run 1: Pilot run on pvId
    container.screening.insertRunWithJobs(
      projectId,
      {
        id: 'run-pilot-1',
        projectId,
        stage: 'STAGE_3',
        provider: 'MOCK',
        modelId: 'mock-model',
        thinkingLevel: 'LOW',
        serviceTier: 'standard',
        status: 'RUNNING',
        runKind: 'PILOT',
        protocolVersionId: pvId,
        promptSha256: 'p-abc',
        schemaSha256: 's-abc',
        modelDataSha256: null,
        pdfTokensPerPage: null,
        sampleId: pilotRes.value.sample.id,
        sampleSeed: null,
        primaryRunId: null,
        sourceRunId: null,
        totalJobs: 3,
        completedJobs: 3,
        failedJobs: 0,
        spentUsd: 0,
        budgetCapUsd: 10,
        concurrency: 1,
        minDelayMs: 0,
        temperature: null,
        maxOutputTokens: null,
        startedAt: '2026-01-03T00:00:00Z',
        finishedAt: null,
        createdAt: '2026-01-03T00:00:00Z',
      },
      ids.map((id, idx) => ({
        id: `job-${idx + 1}`,
        projectId,
        runId: 'run-pilot-1',
        recordId: id,
        status: 'SUCCEEDED',
        attempts: 1,
        lastError: null,
        claimedBy: null,
        claimedAt: null,
        createdAt: '2026-01-03T00:00:00Z',
        updatedAt: '2026-01-03T00:00:00Z',
      }))
    );

    const makeCall = (callId: string, jobId: string, recordId: string) => ({
      id: callId, projectId, runId: 'run-pilot-1', jobId, recordId, attemptNumber: 1,
      provider: 'MOCK' as const, modelId: 'mock-model', thinkingLevel: 'LOW' as const,
      status: 'completed' as const, errorCode: null, errorMessage: null,
      interactionId: null, serviceTier: null, temperature: null, maxOutputTokens: null,
      inputMethod: 'text_only' as const, pdfSha256: null, fileUri: null,
      requestHash: callId, rawResponseText: '{}', rawRequestJson: null,
      inputTokens: 100, outputTokens: 50, thinkingTokens: 0, cachedTokens: 0,
      usageJson: null, warning: null, costUsd: 0, durationMs: 10, sdkVersion: null,
      createdAt: '2026-01-03T00:00:00Z',
    });

    container.screening.insertLlmCall(projectId, makeCall('llm-1', 'job-1', ids[0]!));
    container.screening.insertLlmCall(projectId, makeCall('llm-2', 'job-2', ids[1]!));
    container.screening.insertLlmCall(projectId, makeCall('llm-pilot-1', 'job-1', ids[0]!));

    return { projectId, pvId, ids, sampleId: pilotRes.value.sample.id };
  }

  it('Fix 1 & 2: Server decides blind strictly, ignoring client flag; leaves unblinded records out of agreement and counts them', () => {
    const { projectId, pvId, ids } = setupPilotEnvironment();

    const makeItems = (val: number) => ({
      QA1: { score: val, quotes: [] }, QA2: { score: val, quotes: [] },
      QA3: { score: val, quotes: [] }, QA4: { score: val, quotes: [] },
      QA5: { score: val, quotes: [] }, QA6: { score: val, quotes: [] },
      QA7: { score: val, quotes: [] }, QA8: { score: val, quotes: [] },
    });

    container.screening.insertStageResult(projectId, {
      id: 'sr-1', projectId, runId: 'run-pilot-1', llmCallId: 'llm-1', recordId: ids[0]!,
      stage: 'STAGE_3', decision: 'INCLUDE', qaTotal: 8.0, qaBand: 'HIGH',
      primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [],
      quoteChecks: [], derived: {}, payload: { items: makeItems(1.0) },
      createdAt: '2026-01-03T01:00:00Z',
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-2', projectId, runId: 'run-pilot-1', llmCallId: 'llm-2', recordId: ids[1]!,
      stage: 'STAGE_3', decision: 'INCLUDE', qaTotal: 8.0, qaBand: 'HIGH',
      primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [],
      quoteChecks: [], derived: {}, payload: { items: makeItems(1.0) },
      createdAt: '2026-01-03T01:00:00Z',
    });

    const scores = { QA1: 1.0, QA2: 1.0, QA3: 1.0, QA4: 1.0, QA5: 1.0, QA6: 1.0, QA7: 1.0, QA8: 1.0 };

    // Record 0: First decision -> server decides blind = true
    const dec1 = submitHumanStage3Decision(container, projectId, {
      recordId: ids[0]!,
      protocolVersionId: pvId,
      qaScores: scores,
    });
    expect(dec1.ok).toBe(true);

    // Record 0 second decision (revision): client passes blind: true, but server must ignore it and set blind = false
    const dec1Rev = submitHumanStage3Decision(container, projectId, {
      recordId: ids[0]!,
      protocolVersionId: pvId,
      qaScores: { ...scores, QA1: 0.5 },
      rationale: 'Score revised after seeing model quote',
      blind: true, // Should be ignored by server!
    });
    expect(dec1Rev.ok).toBe(true);

    // Verify audit events: first was blind: true, second was blind: false
    const auditRows = container.auditEvents.listByProject(projectId).filter(
      (a) => a.eventType === 'HUMAN_QA_DECISION_RECORDED' && a.entityId === ids[0]!
    );
    expect(auditRows).toHaveLength(2);
    // listByProject returns newest first
    const newestPayload = JSON.parse(auditRows[0]!.payloadJson);
    const oldestPayload = JSON.parse(auditRows[1]!.payloadJson);
    expect(oldestPayload.blind).toBe(true);
    expect(newestPayload.blind).toBe(false);

    // Record 1 & 2 have no human decisions yet -> unblindedRecordsCount = 2
    const agreeRes = computeStage3PilotAgreement(container, projectId, pvId);
    expect(agreeRes.ok).toBe(true);
    if (!agreeRes.ok) return;

    expect(agreeRes.value.unblindedRecordsCount).toBe(2);
    // Agreement uses only the blind score for Record 0 (QA1: 1.0, not the revision 0.5)
    const rec0Qa1 = agreeRes.value.recordDetails.find((d) => d.recordId === ids[0]! && d.item === 'QA1');
    expect(rec0Qa1?.humanScore).toBe(1.0);
  });

  it('Fix 3: No invented values: leaves missing or unparseable model scores out of pairs, reporting differing n per item', () => {
    const { projectId, pvId, ids } = setupPilotEnvironment();

    // Record 0 has full model items
    container.screening.insertStageResult(projectId, {
      id: 'sr-1', projectId, runId: 'run-pilot-1', llmCallId: 'llm-1', recordId: ids[0]!,
      stage: 'STAGE_3', decision: 'INCLUDE', qaTotal: 8.0, qaBand: 'HIGH',
      primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [],
      quoteChecks: [], derived: {},
      payload: {
        items: {
          QA1: { score: 1.0 }, QA2: { score: 1.0 }, QA3: { score: 1.0 }, QA4: { score: 1.0 },
          QA5: { score: 1.0 }, QA6: { score: 1.0 }, QA7: { score: 1.0 }, QA8: { score: 1.0 },
        },
      },
      createdAt: '2026-01-03T01:00:00Z',
    });

    // Record 1 has missing QA3 and unparseable QA5, and null qaBand
    container.screening.insertStageResult(projectId, {
      id: 'sr-2', projectId, runId: 'run-pilot-1', llmCallId: 'llm-2', recordId: ids[1]!,
      stage: 'STAGE_3', decision: 'INCLUDE', qaTotal: null, qaBand: null,
      primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [],
      quoteChecks: [], derived: {},
      payload: {
        items: {
          QA1: { score: 0.5 }, QA2: { score: 0.5 }, /* QA3 missing */
          QA4: { score: 0.5 }, QA5: { score: 'INVALID_SCORE' }, QA6: { score: 0.5 },
          QA7: { score: 0.5 }, QA8: { score: 0.5 },
        },
      },
      createdAt: '2026-01-03T01:00:00Z',
    });

    const scores = { QA1: 1.0, QA2: 1.0, QA3: 1.0, QA4: 1.0, QA5: 1.0, QA6: 1.0, QA7: 1.0, QA8: 1.0 };
    submitHumanStage3Decision(container, projectId, { recordId: ids[0]!, protocolVersionId: pvId, qaScores: scores });
    submitHumanStage3Decision(container, projectId, { recordId: ids[1]!, protocolVersionId: pvId, qaScores: scores });

    const agreeRes = computeStage3PilotAgreement(container, projectId, pvId);
    expect(agreeRes.ok).toBe(true);
    if (!agreeRes.ok) return;

    // QA1 has n = 2
    const qa1 = agreeRes.value.items.find((i) => i.item === 'QA1');
    expect(qa1?.n).toBe(2);

    // QA3 has n = 1 (record 1 omitted because score was missing, not forced to 0)
    const qa3 = agreeRes.value.items.find((i) => i.item === 'QA3');
    expect(qa3?.n).toBe(1);

    // QA5 has n = 1 (record 1 omitted because score was unparseable, not forced to 0)
    const qa5 = agreeRes.value.items.find((i) => i.item === 'QA5');
    expect(qa5?.n).toBe(1);

    // QA band agreement has n = 1 (record 1 omitted because qaBand was null, not forced to LOW)
    expect(agreeRes.value.bandItem.n).toBe(1);
  });

  it('Fix 4: Scopes model result to piloted protocol version and pilot runs; includes protocol semver and run IDs in CSV header', () => {
    const { projectId, pvId, ids } = setupPilotEnvironment();

    container.screening.insertStageResult(projectId, {
      id: 'sr-pilot-1', projectId, runId: 'run-pilot-1', llmCallId: 'llm-pilot-1', recordId: ids[0]!,
      stage: 'STAGE_3', decision: 'INCLUDE', qaTotal: 8.0, qaBand: 'HIGH',
      primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [],
      quoteChecks: [], derived: {},
      payload: { items: { QA1: { score: 1.0 }, QA2: { score: 1.0 } } },
      createdAt: '2026-01-03T01:00:00Z',
    });

    const scores = { QA1: 1.0, QA2: 1.0, QA3: 1.0, QA4: 1.0, QA5: 1.0, QA6: 1.0, QA7: 1.0, QA8: 1.0 };
    submitHumanStage3Decision(container, projectId, { recordId: ids[0]!, protocolVersionId: pvId, qaScores: scores });

    const agreeRes = computeStage3PilotAgreement(container, projectId, pvId);
    expect(agreeRes.ok).toBe(true);
    if (!agreeRes.ok) return;

    expect(agreeRes.value.protocolSemver).toBe('1.0.0');
    expect(agreeRes.value.runIds).toContain('run-pilot-1');
    expect(agreeRes.value.csv).toContain('# Protocol: v1.0.0');
    expect(agreeRes.value.csv).toContain('# Run IDs: run-pilot-1');
  });
});
