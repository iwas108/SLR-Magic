import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import { computeStage3PilotAgreement } from '../use-cases/stage3-agreement-use-cases';
import {
  getStage1ReviewWorkbench,
  submitHumanStage3Decision,
} from '../use-cases/review-use-cases';
import { getValidationWorkbench } from '../use-cases/validation-use-cases';
import { setupFrozenProtocol, setupRecordsWithFiles } from './m5-3-stage2-setup';

describe('M5.14 Stage 3 Pilot Agreement and Blind Appraisal Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m514-agree-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('calculates Stage 3 pilot agreement, handles blind decisions and workbench reporting', () => {
    const projRes = createProject(container, { name: 'M5.14 Agreement Logic' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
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
        createdAt: '2026-01-02T00:00:00Z',
      });
    }

    // Agreement fails before pilot created
    expect(computeStage3PilotAgreement(container, projectId).ok).toBe(false);

    createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: ids });

    container.screening.insertRunWithJobs(
      projectId,
      {
        id: 'run-1',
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
        sampleId: null,
        sampleSeed: null,
        primaryRunId: null,
        sourceRunId: null,
        totalJobs: 2,
        completedJobs: 2,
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
      [
        {
          id: 'job-1',
          projectId,
          runId: 'run-1',
          recordId: ids[0]!,
          status: 'SUCCEEDED',
          attempts: 1,
          lastError: null,
          claimedBy: null,
          claimedAt: null,
          createdAt: '2026-01-03T00:00:00Z',
          updatedAt: '2026-01-03T00:00:00Z',
        },
        {
          id: 'job-2',
          projectId,
          runId: 'run-1',
          recordId: ids[1]!,
          status: 'SUCCEEDED',
          attempts: 1,
          lastError: null,
          claimedBy: null,
          claimedAt: null,
          createdAt: '2026-01-03T00:00:00Z',
          updatedAt: '2026-01-03T00:00:00Z',
        },
      ]
    );

    const makeCall = (id: string, jobId: string, recordId: string) => ({
      id, projectId, runId: 'run-1', jobId, recordId, attemptNumber: 1,
      provider: 'MOCK' as const, modelId: 'mock-model', thinkingLevel: 'LOW' as const,
      status: 'completed' as const, errorCode: null, errorMessage: null,
      interactionId: null, serviceTier: null, temperature: null, maxOutputTokens: null,
      inputMethod: 'text_only' as const, pdfSha256: null, fileUri: null,
      requestHash: id, rawResponseText: '{}', rawRequestJson: null,
      inputTokens: 100, outputTokens: 50, thinkingTokens: 0, cachedTokens: 0,
      usageJson: null, warning: null, costUsd: 0, durationMs: 10, sdkVersion: null,
      createdAt: '2026-01-03T00:00:00Z',
    });
    container.screening.insertLlmCall(projectId, makeCall('llm-1', 'job-1', ids[0]!));
    container.screening.insertLlmCall(projectId, makeCall('llm-2', 'job-2', ids[1]!));

    const makeItems = (val: number) => ({
      QA1: { score: val, quotes: [] }, QA2: { score: val, quotes: [] },
      QA3: { score: 0.5, quotes: [] }, QA4: { score: val, quotes: [] },
      QA5: { score: val, quotes: [] }, QA6: { score: val, quotes: [] },
      QA7: { score: 0.5, quotes: [] }, QA8: { score: val, quotes: [] },
    });

    // Model results for both
    container.screening.insertStageResult(projectId, {
      id: 'sr-1', projectId, runId: 'run-1', llmCallId: 'llm-1', recordId: ids[0]!,
      stage: 'STAGE_3', decision: 'INCLUDE', qaTotal: 7.0, qaBand: 'HIGH',
      primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [],
      quoteChecks: [], derived: {}, payload: { items: makeItems(1.0) },
      createdAt: '2026-01-03T00:00:00Z',
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-2', projectId, runId: 'run-1', llmCallId: 'llm-2', recordId: ids[1]!,
      stage: 'STAGE_3', decision: 'INCLUDE', qaTotal: 4.0, qaBand: 'MODERATE',
      primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [],
      quoteChecks: [], derived: {}, payload: { items: makeItems(0.5) },
      createdAt: '2026-01-03T00:00:00Z',
    });

    const s3Scores1 = {
      QA1: 1.0, QA2: 1.0, QA3: 0.5, QA4: 1.0,
      QA5: 1.0, QA6: 1.0, QA7: 0.5, QA8: 1.0,
    };
    const s3Scores2 = {
      QA1: 0.5, QA2: 0.5, QA3: 0.5, QA4: 0.5,
      QA5: 0.5, QA6: 0.5, QA7: 0.5, QA8: 0.5,
    };

    const dec1 = submitHumanStage3Decision(container, projectId, {
      recordId: ids[0]!,
      protocolVersionId: pvId,
      qaScores: s3Scores1,
      blind: true,
    });
    expect(dec1.ok).toBe(true);

    const dec2 = submitHumanStage3Decision(container, projectId, {
      recordId: ids[1]!,
      protocolVersionId: pvId,
      qaScores: s3Scores2,
      blind: true,
    });
    expect(dec2.ok).toBe(true);

    // Verify audit log recorded blind: true
    const auditRows = container.auditEvents.listByProject(projectId);
    const blindAudit = auditRows.find(
      (a) => a.eventType === 'HUMAN_QA_DECISION_RECORDED' && a.payloadJson?.includes('"blind":true')
    );
    expect(blindAudit).toBeDefined();

    const agreeRes = computeStage3PilotAgreement(container, projectId, pvId);
    expect(agreeRes.ok).toBe(true);
    if (!agreeRes.ok) return;

    expect(agreeRes.value.items).toHaveLength(8);
    const qa1Item = agreeRes.value.items.find((i) => i.item === 'QA1');
    expect(qa1Item?.percentAgreement).toBe(100);
    expect(agreeRes.value.bandItem.percentAgreement).toBe(100);
    expect(agreeRes.value.csv).toContain('item,n,percent_agreement,weighted_kappa');
    expect(agreeRes.value.csv).toContain('QA1,2,100');

    // Review workbench pilotRecordIds
    const wbRes = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_3' });
    expect(wbRes.ok).toBe(true);
    if (wbRes.ok) {
      expect(wbRes.value.pilotRecordIds).toEqual(ids);
    }

    // Validation workbench contains stage3PilotAgreement & stage3_4PilotInfo
    const valWbRes = getValidationWorkbench(container, projectId);
    expect(valWbRes.ok).toBe(true);
    if (valWbRes.ok) {
      expect(valWbRes.value.stage3PilotAgreement).not.toBeNull();
      expect(valWbRes.value.stage3_4PilotInfo).not.toBeNull();
    }
  });
});
