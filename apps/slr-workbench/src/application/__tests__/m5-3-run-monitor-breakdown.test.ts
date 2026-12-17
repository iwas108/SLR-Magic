import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { deriveStage1ScreeningResult } from '@/domain/screening/stage1-deriver';
import type { JobRecord, RunRecord, Stage1Payload } from '@/domain/screening/types';

describe('M5.3.x-monitor Run Monitor Fixes: Breakdown and Unverified Quotes', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let freezeResId: string;

  const dummyStage1Payload: Stage1Payload = {
    criteria: {
      EC1: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
      EC2: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
      EC3: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
    },
    twin_label: 'DT_SELF',
    abstract_missing: false,
    confidence: 'HIGH',
  };

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-monitor-breakdown-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projRes = createProject(container, { name: 'Monitor Fixes Project', description: 'Testing monitor fixes' });
    if (!projRes.ok) throw new Error('Failed to create test project');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    freezeResId = freezeRes.value.id;
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  });

  const makeRun = (runId: string, totalJobs: number): RunRecord => ({
    id: runId, projectId, protocolVersionId: freezeResId, stage: 'STAGE_1', runKind: 'PRODUCTION',
    provider: 'MOCK', modelId: 'mock-screening', thinkingLevel: 'LOW', temperature: 0.1, serviceTier: null,
    maxOutputTokens: 2048, concurrency: 4, minDelayMs: 0, budgetCapUsd: 5.0, spentUsd: 0, status: 'COMPLETED',
    totalJobs, completedJobs: totalJobs, failedJobs: 0, promptSha256: 'mock', schemaSha256: 'mock',
    modelDataSha256: null, pdfTokensPerPage: null, startedAt: null, finishedAt: null, createdAt: '2026-10-28T10:00:00.000Z',
  });

  it('Point 1: exclusion breakdown counts primary and any in SQL, including records citing EC-2 and EC-3', () => {
    const runId = 'run_monitor_001';
    const r1 = createManualRecord(container, projectId, { title: 'Multi paper', abstract: 'Robotics', year: '2023' });
    const r2 = createManualRecord(container, projectId, { title: 'Single paper', abstract: 'Other', year: '2022' });
    const r3 = createManualRecord(container, projectId, { title: 'Include paper', abstract: 'Inc', year: '2024' });
    if (!r1.ok || !r1.value.recordId || !r2.ok || !r2.value.recordId || !r3.ok || !r3.value.recordId) throw new Error('Record creation failed');

    const [r1Id, r2Id, r3Id] = [r1.value.recordId, r2.value.recordId, r3.value.recordId];
    const jobs: JobRecord[] = [r1Id, r2Id, r3Id].map((id) => ({
      id: `job-${id}`, projectId, runId, recordId: id, status: 'SUCCEEDED', attempts: 1,
      lastError: null, claimedAt: null, createdAt: '2026-10-28T10:00:30.000Z', updatedAt: '2026-10-28T10:01:00.000Z',
    }));
    container.screening.insertRunWithJobs(projectId, makeRun(runId, 3), jobs);

    const call1Id = 'call-001'; const call2Id = 'call-002'; const call3Id = 'call-003';
    for (const [cId, rId] of [[call1Id, r1Id], [call2Id, r2Id], [call3Id, r3Id]] as const) {
      container.screening.insertLlmCall(projectId, {
        id: cId, projectId, runId, jobId: `job-${rId}`, recordId: rId, attemptNumber: 1, provider: 'MOCK',
        modelId: 'mock-screening', thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null,
        interactionId: null, serviceTier: null, temperature: 0.1, maxOutputTokens: 2048, inputMethod: 'text_only',
        pdfSha256: null, fileUri: null, requestHash: 'h', rawRequestJson: null, rawResponseText: '{}',
        inputTokens: 100, outputTokens: 50, thinkingTokens: 0, cachedTokens: 0, usageJson: null, costUsd: 0.001,
        durationMs: 1500, warning: null, sdkVersion: '1.0', createdAt: '2026-10-28T10:01:00.000Z',
      });
    }

    container.screening.insertStageResult(projectId, {
      id: 'sr-001', projectId, runId, llmCallId: call1Id, recordId: r1Id, stage: 'STAGE_1',
      payload: dummyStage1Payload,
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-2', allCodes: ['EC-2', 'EC-3'], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-2', allCodes: ['EC-2', 'EC-3'], qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: '2026-10-28T10:01:05.000Z',
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-002', projectId, runId, llmCallId: call2Id, recordId: r2Id, stage: 'STAGE_1',
      payload: dummyStage1Payload,
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-2', allCodes: ['EC-2'], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-2', allCodes: ['EC-2'], qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: '2026-10-28T10:01:10.000Z',
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-003', projectId, runId, llmCallId: call3Id, recordId: r3Id, stage: 'STAGE_1',
      payload: dummyStage1Payload,
      derived: { decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      decision: 'INCLUDE', primaryCode: null, allCodes: [], qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: '2026-10-28T10:01:15.000Z',
    });

    const outcomes = container.screening.getRunOutcomeCounts!(projectId, runId);
    expect(outcomes.totalResults).toBe(3);
    expect(outcomes.includeCount).toBe(1);
    expect(outcomes.excludeCount).toBe(2);
    expect(outcomes.codeCounts['EC-2']).toBe(2);
    expect(outcomes.codeCounts['EC-3']).toBeUndefined();
    expect(outcomes.anyCodeCounts?.['EC-2']).toBe(2);
    expect(outcomes.anyCodeCounts?.['EC-3']).toBe(1);
    expect(outcomes.multiCriterionCount).toBe(1);
  });

  it('Point 4: unverified quote triggers needs_human = 1 (D8), and stream filter UNVERIFIED_QUOTE returns record, quote, and abstract', () => {
    const runId = 'run_monitor_003';
    const derivedWithUnverified = deriveStage1ScreeningResult({
      payload: {
        criteria: {
          EC1: { reasoning: 'not met', status: 'VIOLATED', quote: 'Missing in source text' },
          EC2: { reasoning: 'met', status: 'NOT_VIOLATED', quote: '' },
          EC3: { reasoning: 'met', status: 'NOT_VIOLATED', quote: '' },
        },
        twin_label: 'DT_SELF',
        abstract_missing: false,
        confidence: 'HIGH',
      },
      title: 'Robotic Surgery Study', abstract: 'Short abstract of paper',
    });
    expect(derivedWithUnverified.quoteChecks[0]?.quoteVerified).toBe(false);
    expect(derivedWithUnverified.needsHumanReasons).toContain('UNVERIFIED_QUOTE');
    expect(derivedWithUnverified.needsHuman).toBe(true);

    const paperAbstract = 'A comprehensive empirical study of robot assisted surgical procedures.';
    const recRes = createManualRecord(container, projectId, { title: 'Robotic Surgery Study', abstract: paperAbstract, year: '2025' });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Record creation failed');
    const rId = recRes.value.recordId;

    const jobId = 'job-unverified-001';
    container.screening.insertRunWithJobs(projectId, makeRun(runId, 1), [{
      id: jobId, projectId, runId, recordId: rId, status: 'SUCCEEDED', attempts: 1,
      lastError: null, claimedAt: null, createdAt: '2026-10-28T10:14:30.000Z', updatedAt: '2026-10-28T10:15:00.000Z',
    }]);

    const callId = 'call-unverified-001';
    container.screening.insertLlmCall(projectId, {
      id: callId, projectId, runId, jobId, recordId: rId, attemptNumber: 1, provider: 'MOCK',
      modelId: 'mock-screening', thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null,
      interactionId: null, serviceTier: null, temperature: 0.1, maxOutputTokens: 2048, inputMethod: 'text_only',
      pdfSha256: null, fileUri: null, requestHash: 'h', rawRequestJson: null, rawResponseText: '{"decision":"EXCLUDE"}',
      inputTokens: 100, outputTokens: 50, thinkingTokens: 0, cachedTokens: 0, usageJson: null, costUsd: 0.001,
      durationMs: 1200, warning: null, sdkVersion: '1.0', createdAt: '2026-10-28T10:15:00.000Z',
    });

    container.screening.insertStageResult(projectId, {
      id: 'sr-unverified-001', projectId, runId, llmCallId: callId, recordId: rId, stage: 'STAGE_1',
      payload: dummyStage1Payload,
      derived: derivedWithUnverified, decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'],
      qaTotal: null, qaBand: null, needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'],
      quoteChecks: derivedWithUnverified.quoteChecks, createdAt: '2026-10-28T10:15:05.000Z',
    });

    const unverifiedFeed = container.screening.listRecentRunFeedItems!(projectId, runId, { filter: 'UNVERIFIED_QUOTE' });
    expect(unverifiedFeed.length).toBe(1);
    const item = unverifiedFeed[0]!;
    expect(item.recordId).toBe(rId);
    expect(item.title).toBe('Robotic Surgery Study');
    expect(item.abstract).toBe(paperAbstract);
    expect(item.unverifiedQuote).toBe('Missing in source text');
    expect(item.needsHuman).toBe(true);
  });

  it('Point 5 & 6: verifies quote with LaTeX normalisation on record AHZECBXJ text with match_type = NORMALISED', async () => {
    const { verifyQuoteAgainstSource } = await import('@/domain/screening/quote-verifier');
    const ahzecbxjAbstract =
      'This paper studies insulation performance in high-voltage equipment. Operating conditions at $35\\text{kV}$ were tested under simulated thermal and electrical degradation.';
    const modelQuote = 'Operating conditions at 35kV were tested';

    const check = verifyQuoteAgainstSource({
      criterionCode: 'EC-2',
      status: 'VIOLATED',
      quote: modelQuote,
      sourceText: ahzecbxjAbstract,
    });

    expect(check.quoteVerified).toBe(true);
    expect(check.matchType).toBe('NORMALISED');
    expect(check.quote).toBe(modelQuote);

    // Nested LaTeX formatting test
    const nestedAbstract = 'Tests conducted at $\\textbf{level } 35\\mathrm{kV}$ under harsh environments.';
    const nestedQuote = 'Tests conducted at level 35kV';
    const nestedCheck = verifyQuoteAgainstSource({
      criterionCode: 'EC-2',
      status: 'VIOLATED',
      quote: nestedQuote,
      sourceText: nestedAbstract,
    });
    expect(nestedCheck.quoteVerified).toBe(true);
    expect(nestedCheck.matchType).toBe('NORMALISED');
  });
});
