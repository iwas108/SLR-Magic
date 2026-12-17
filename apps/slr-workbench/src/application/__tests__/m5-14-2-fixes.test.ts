import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import { computeStage3PilotAgreement } from '../use-cases/stage3-agreement-use-cases';
import { getStage1ReviewWorkbench, submitHumanStage3Decision } from '../use-cases/review-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-use-cases';
import { setupFrozenProtocol, setupRecordsWithFiles } from './m5-3-stage2-setup';

describe('M5.14.2 Stage 3 Agreement and Pilot Fixes', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5142-'));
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
    const projRes = createProject(container, { name: 'M5.14.2 Project' });
    if (!projRes.ok) throw new Error('Project creation failed');
    const projectId = projRes.value.id;
    const pvId = setupFrozenProtocol(container, projectId);

    const records = setupRecordsWithFiles(container, projectId, 2);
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
        createdAt: '2026-01-01T00:00:00Z',
      });
    }

    return { projectId, pvId, ids };
  }

  it('Fix 1: No fallback when blindDecisionIds.size === 0 -> agreement is empty', () => {
    const { projectId, pvId, ids } = setupPilotEnvironment();

    const pilotRes = createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: ids });
    expect(pilotRes.ok).toBe(true);
    if (!pilotRes.ok) return;

    // Pilot run
    container.screening.insertRunWithJobs(
      projectId,
      {
        id: 'run-p1', projectId, stage: 'STAGE_3', provider: 'MOCK', modelId: 'mock-model',
        thinkingLevel: 'LOW', serviceTier: 'standard', status: 'RUNNING', runKind: 'PILOT',
        protocolVersionId: pvId, promptSha256: 'p-1', schemaSha256: 's-1',
        modelDataSha256: null, pdfTokensPerPage: null, sampleId: pilotRes.value.sample.id,
        sampleSeed: null, primaryRunId: null, sourceRunId: null, totalJobs: 2, completedJobs: 2,
        failedJobs: 0, spentUsd: 0, budgetCapUsd: 10, concurrency: 1, minDelayMs: 0,
        temperature: null, maxOutputTokens: null, startedAt: '2026-01-03T00:00:00Z',
        finishedAt: null, createdAt: '2026-01-03T00:00:00Z',
      },
      ids.map((id, idx) => ({
        id: `job-${idx + 1}`, projectId, runId: 'run-p1', recordId: id, status: 'SUCCEEDED',
        attempts: 1, lastError: null, claimedBy: null, claimedAt: null,
        createdAt: '2026-01-03T00:00:00Z', updatedAt: '2026-01-03T00:00:00Z',
      }))
    );

    const makeCall = (callId: string, jobId: string, recordId: string) => ({
      id: callId, projectId, runId: 'run-p1', jobId, recordId, attemptNumber: 1,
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
    container.screening.insertStageResult(projectId, {
      id: 'sr-1', projectId, runId: 'run-p1', llmCallId: 'llm-1', recordId: ids[0]!,
      stage: 'STAGE_3', decision: 'INCLUDE', qaTotal: 8.0, qaBand: 'HIGH',
      primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [],
      quoteChecks: [], derived: {},
      payload: { items: { QA1: { score: 1.0 }, QA2: { score: 1.0 } } },
      createdAt: '2026-01-03T01:00:00Z',
    });

    // Directly insert a human decision with BLIND_AUDIT mode but NO audit event with blind: true
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-legacy-blind-mode', projectId, recordId: ids[0]!, stage: 'STAGE_3',
      mode: 'BLIND_AUDIT', sampleId: pilotRes.value.sample.id, decision: null,
      primaryCode: null, allCodes: [],
      qaScoresJson: JSON.stringify({ QA1: 1.0, QA2: 1.0 }),
      qaTotal: 2.0, qaBand: 'LOW', rationale: 'Legacy non-audit-tracked score',
      protocolVersionId: pvId, createdAt: '2026-01-03T02:00:00Z',
    });

    // Agreement without audit-verified blind: true must NOT fall back, returning empty agreement
    const agreeRes = computeStage3PilotAgreement(container, projectId, pvId);
    expect(agreeRes.ok).toBe(true);
    if (!agreeRes.ok) return;

    expect(agreeRes.value.items).toHaveLength(0);
    expect(agreeRes.value.unblindedRecordsCount).toBe(2);
  });

  it('Fix 2: Decisions counted within pilot only (pre-pilot or older protocol decisions do not disqualify)', () => {
    const { projectId, pvId, ids } = setupPilotEnvironment();

    // 1. Insert an earlier human Stage 3 decision on an older protocol version before pilot existed
    container.sqlite
      .prepare(
        "INSERT OR IGNORE INTO protocol_versions (id, project_id, version_number, semver, status, criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json, content_sha256, created_at) VALUES ('pv-old-v110', ?, 99, '1.1.0', 'FROZEN', '{}', '{}', '{}', '{}', '{}', 'old', '2026-01-01T00:00:00Z')"
      )
      .run(projectId);
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-s3-old-v11', projectId, recordId: ids[0]!, stage: 'STAGE_3',
      mode: 'STANDARD', sampleId: null, decision: null, primaryCode: null, allCodes: [],
      qaScoresJson: JSON.stringify({ QA1: 0.5, QA2: 0.5 }),
      qaTotal: 1.0, qaBand: 'LOW', rationale: 'Old v1.1.0 pre-pilot decision',
      protocolVersionId: 'pv-old-v110', createdAt: '2026-01-02T00:00:00Z',
    });

    // 2. Create the Stage 3/4 pilot sample at 2026-01-03
    const pilotRes = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: ids,
      seed: 'pilot-test-seed',
    });
    expect(pilotRes.ok).toBe(true);

    // Setup Stage 3 run for the pilot on pvId (v1.3.0 / active protocol)
    container.screening.insertRunWithJobs(
      projectId,
      {
        id: 'run-pilot-v13', projectId, stage: 'STAGE_3', provider: 'MOCK', modelId: 'mock-model',
        thinkingLevel: 'LOW', serviceTier: 'standard', status: 'RUNNING', runKind: 'PILOT',
        protocolVersionId: pvId, promptSha256: 'p-1', schemaSha256: 's-1',
        modelDataSha256: null, pdfTokensPerPage: null, sampleId: pilotRes.ok ? pilotRes.value.sample.id : null,
        sampleSeed: null, primaryRunId: null, sourceRunId: null, totalJobs: 2, completedJobs: 2,
        failedJobs: 0, spentUsd: 0, budgetCapUsd: 10, concurrency: 1, minDelayMs: 0,
        temperature: null, maxOutputTokens: null, startedAt: '2026-01-03T10:00:00Z',
        finishedAt: null, createdAt: '2026-01-03T10:00:00Z',
      },
      ids.map((id, idx) => ({
        id: `job-${idx + 1}`, projectId, runId: 'run-pilot-v13', recordId: id, status: 'SUCCEEDED',
        attempts: 1, lastError: null, claimedBy: null, claimedAt: null,
        createdAt: '2026-01-03T10:00:00Z', updatedAt: '2026-01-03T10:00:00Z',
      }))
    );

    const makeCall = (callId: string, jobId: string, recordId: string) => ({
      id: callId, projectId, runId: 'run-pilot-v13', jobId, recordId, attemptNumber: 1,
      provider: 'MOCK' as const, modelId: 'mock-model', thinkingLevel: 'LOW' as const,
      status: 'completed' as const, errorCode: null, errorMessage: null,
      interactionId: null, serviceTier: null, temperature: null, maxOutputTokens: null,
      inputMethod: 'text_only' as const, pdfSha256: null, fileUri: null,
      requestHash: callId, rawResponseText: '{}', rawRequestJson: null,
      inputTokens: 100, outputTokens: 50, thinkingTokens: 0, cachedTokens: 0,
      usageJson: null, warning: null, costUsd: 0, durationMs: 10, sdkVersion: null,
      createdAt: '2026-01-03T10:00:00Z',
    });
    container.screening.insertLlmCall(projectId, makeCall('llm-v13-1', 'job-1', ids[0]!));
    container.screening.insertStageResult(projectId, {
      id: 'sr-pilot-v13-1', projectId, runId: 'run-pilot-v13', llmCallId: 'llm-v13-1', recordId: ids[0]!,
      stage: 'STAGE_3', decision: 'INCLUDE', qaTotal: 8.0, qaBand: 'HIGH',
      primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [],
      quoteChecks: [], derived: {},
      payload: { items: { QA1: { score: 1.0 }, QA2: { score: 1.0 } } },
      createdAt: '2026-01-03T11:00:00Z',
    });

    const scores = { QA1: 1.0, QA2: 1.0, QA3: 1.0, QA4: 1.0, QA5: 1.0, QA6: 1.0, QA7: 1.0, QA8: 1.0 };

    // 3. Before pilot score: getStage1ReviewWorkbench returns pilotBlindPending = true even with older v1.1.0 decision
    const wbBefore = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_3', protocolVersionId: pvId });
    expect(wbBefore.ok).toBe(true);
    if (wbBefore.ok) {
      const item0 = wbBefore.value.items.find((it) => it.record.id === ids[0]) as { pilotBlindPending?: boolean } | undefined;
      expect(item0?.pilotBlindPending).toBe(true);
    }

    // 4. First pilot decision for record 0 under pvId -> MUST be blind = true!
    const res1 = submitHumanStage3Decision(container, projectId, {
      recordId: ids[0]!,
      protocolVersionId: pvId,
      qaScores: scores,
    });
    expect(res1.ok).toBe(true);

    // After first pilot score: getStage1ReviewWorkbench returns pilotBlindPending = false
    const wbAfter = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_3', protocolVersionId: pvId });
    expect(wbAfter.ok).toBe(true);
    if (wbAfter.ok) {
      const item0After = wbAfter.value.items.find((it) => it.record.id === ids[0]) as { pilotBlindPending?: boolean } | undefined;
      expect(item0After?.pilotBlindPending).toBe(false);
    }

    const auditEvents = container.auditEvents.listByProject(projectId).filter(
      (e) => e.eventType === 'HUMAN_QA_DECISION_RECORDED' && e.entityId === ids[0]!
    );
    expect(auditEvents).toHaveLength(1);
    expect(JSON.parse(auditEvents[0]!.payloadJson).blind).toBe(true);

    // 5. Second decision (revision) within pilot on pvId -> MUST be blind = false
    const res2 = submitHumanStage3Decision(container, projectId, {
      recordId: ids[0]!,
      protocolVersionId: pvId,
      qaScores: { ...scores, QA1: 0.5 },
      rationale: 'Score revision after unblinding',
      blind: true, // Should be ignored by server!
    });
    expect(res2.ok).toBe(true);

    const updatedEvents = container.auditEvents.listByProject(projectId).filter(
      (e) => e.eventType === 'HUMAN_QA_DECISION_RECORDED' && e.entityId === ids[0]!
    );
    expect(updatedEvents).toHaveLength(2);
    // Newest is index 0
    expect(JSON.parse(updatedEvents[0]!.payloadJson).blind).toBe(false);
    expect(JSON.parse(updatedEvents[1]!.payloadJson).blind).toBe(true);
  });

  it('M5.14.3: Stage 4 pilot blind scope ignores pre-pilot / older protocol human coding records', () => {
    const { projectId, pvId, ids } = setupPilotEnvironment();

    // Insert an older v1.1.0 HUMAN coding record before the pilot sample exists, superseded by a pilot AI coding record
    container.coding.insertCodingRecord(projectId, {
      id: 'cr-old-v110', projectId, recordId: ids[0]!, protocolVersionId: 'pv-old-v110',
      coderType: 'HUMAN', coderId: 'rev-1', codebookVersion: '1.0.0', codebookSha256: 'sha',
      promptTemplateId: 'stage4_v1', promptHash: 'h', llmAuditLogId: null,
      payload: { evidence: [], fields: {} },
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {} as never, status: 'VALID', supersededBy: null,
      createdAt: '2026-01-02T00:00:00Z',
    });

    const pilotRes = createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: ids });
    expect(pilotRes.ok).toBe(true);
    if (!pilotRes.ok) return;

    container.coding.supersedeRecord(projectId, 'cr-old-v110', {
      id: 'cr-ai-pilot', projectId, recordId: ids[0]!, protocolVersionId: pvId,
      coderType: 'AI', coderId: 'mock-model', codebookVersion: '1.0.0', codebookSha256: 'sha',
      promptTemplateId: 'stage4_v1', promptHash: 'h', llmAuditLogId: null,
      payload: { evidence: [], fields: {} },
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {} as never, status: 'VALID', supersededBy: null,
      createdAt: '2026-01-03T10:00:00Z',
    });

    const allBefore = container.coding.listAll(projectId);
    const pendingBefore = !allBefore.some(
      (c) => c.recordId === ids[0]! && c.coderType === 'HUMAN' &&
        c.createdAt >= pilotRes.value.sample.createdAt && c.protocolVersionId === pvId
    );
    expect(pendingBefore).toBe(true);

    // Save a pilot human coding review on the active protocol version pvId
    reviewCodingRecord(container, {
      projectId, recordId: ids[0]!, payload: { evidence: [], fields: {} },
      reviewerId: 'rev-1', notes: { F1: 'Pilot coding review' },
    });

    const allAfter = container.coding.listAll(projectId);
    const pendingAfter = !allAfter.some(
      (c) => c.recordId === ids[0]! && c.coderType === 'HUMAN' &&
        c.createdAt >= pilotRes.value.sample.createdAt && c.protocolVersionId === pvId
    );
    expect(pendingAfter).toBe(false);
  });
});
