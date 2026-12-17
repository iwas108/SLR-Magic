import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { listProjectRunsOverview } from '../use-cases/run-lifecycle-use-cases';
import type { JobRecord, RunRecord, Stage1Payload } from '@/domain/screening/types';

describe('M5.3.x-monitor Run Monitor Fixes: Feed Stream and Keyset Paging', () => {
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
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-monitor-stream-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projRes = createProject(container, { name: 'Monitor Stream Project', description: 'Testing stream filters' });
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

  it('Point 3: feed filters query server and return records older than latest 50 with keyset paging', () => {
    const runId = 'run_monitor_002';
    const recIds: string[] = [];
    const jobs: JobRecord[] = [];
    for (let i = 1; i <= 60; i++) {
      const pad = String(i).padStart(3, '0');
      const createdAt = `2026-10-28T10:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`;

      const recRes = createManualRecord(container, projectId, {
        title: `Paper ${pad}`,
        abstract: `Abstract for paper ${pad}`,
        year: String(2020 + (i % 5)),
      });
      if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create paper');
      const rId = recRes.value.recordId;
      recIds.push(rId);

      jobs.push({
        id: `job-older-${pad}`, projectId, runId, recordId: rId, status: 'SUCCEEDED', attempts: 1,
        lastError: null, claimedAt: null, createdAt, updatedAt: createdAt,
      });
    }

    container.screening.insertRunWithJobs(projectId, makeRun(runId, 60), jobs);

    for (let i = 1; i <= 60; i++) {
      const pad = String(i).padStart(3, '0');
      const needsHuman = i <= 10;
      const createdAt = `2026-10-28T10:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`;
      const rId = recIds[i - 1]!;

      container.screening.insertLlmCall(projectId, {
        id: `call-older-${pad}`, projectId, runId, jobId: `job-older-${pad}`, recordId: rId, attemptNumber: 1,
        provider: 'MOCK', modelId: 'mock-screening', thinkingLevel: 'LOW', status: 'completed', errorCode: null,
        errorMessage: null, interactionId: null, serviceTier: null, temperature: 0.1, maxOutputTokens: 2048,
        inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: 'h', rawRequestJson: null,
        rawResponseText: `Response ${pad}`, inputTokens: 100, outputTokens: 50, thinkingTokens: 0, cachedTokens: 0,
        usageJson: null, costUsd: 0.001, durationMs: 1000, warning: null, sdkVersion: '1.0', createdAt,
      });

      container.screening.insertStageResult(projectId, {
        id: `sr-older-${pad}`, projectId, runId, llmCallId: `call-older-${pad}`, recordId: rId, stage: 'STAGE_1',
        payload: dummyStage1Payload,
        derived: {
          decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], needsHuman,
          needsHumanReasons: needsHuman ? ['LOW_CONFIDENCE_EXCLUDE'] : [], quoteChecks: [],
        },
        decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], qaTotal: null, qaBand: null,
        needsHuman, needsHumanReasons: needsHuman ? ['LOW_CONFIDENCE_EXCLUDE'] : [], quoteChecks: [], createdAt,
      });
    }

    // Default query without filter returns latest 50 records (records 11..60, none with needsHuman)
    const latest50 = container.screening.listRecentRunFeedItems!(projectId, runId, 50);
    expect(latest50.length).toBe(50);
    expect(latest50.some((item) => item.needsHuman)).toBe(false);

    // Query with filter = 'NEEDS_HUMAN' returns the 10 flagged records even though they are older than the top 50
    const flaggedRecords = container.screening.listRecentRunFeedItems!(projectId, runId, {
      filter: 'NEEDS_HUMAN',
      limit: 50,
    });
    expect(flaggedRecords.length).toBe(10);
    expect(flaggedRecords.every((item) => item.needsHuman)).toBe(true);

    // Test keyset paging with cursor: fetch first 4 flagged, then next page
    const page1 = container.screening.listRecentRunFeedItems!(projectId, runId, {
      filter: 'NEEDS_HUMAN',
      limit: 4,
    });
    expect(page1.length).toBe(4);

    const lastOfPage1 = page1[page1.length - 1]!;
    const cursorStr = Buffer.from(
      JSON.stringify({ createdAt: lastOfPage1.createdAt, recordId: lastOfPage1.recordId })
    ).toString('base64url');

    const page2 = container.screening.listRecentRunFeedItems!(projectId, runId, {
      filter: 'NEEDS_HUMAN',
      limit: 4,
      cursor: cursorStr,
    });
    expect(page2.length).toBe(4);
    const page1Ids = new Set(page1.map((p) => p.recordId));
    expect(page2.every((p) => !page1Ids.has(p.recordId))).toBe(true);

    // Test listProjectRunsOverview with feedOptions, cursor, and cursor calculation
    const overviewPage1 = listProjectRunsOverview(container, projectId, runId, {
      limit: 4,
      filter: 'NEEDS_HUMAN',
    });
    expect(overviewPage1.ok).toBe(true);
    if (!overviewPage1.ok) return;
    expect(overviewPage1.value.activeRunFeed).toHaveLength(4);
    expect(overviewPage1.value.activeRunFeedNextCursor).toBeTruthy();

    const overviewPage2 = listProjectRunsOverview(container, projectId, runId, {
      limit: 4,
      filter: 'NEEDS_HUMAN',
      cursor: overviewPage1.value.activeRunFeedNextCursor,
    });
    expect(overviewPage2.ok).toBe(true);
    if (!overviewPage2.ok) return;
    expect(overviewPage2.value.activeRunFeed).toHaveLength(4);

    const overviewAllNeedsHuman = listProjectRunsOverview(container, projectId, runId, {
      limit: 50,
      filter: 'NEEDS_HUMAN',
    });
    expect(overviewAllNeedsHuman.ok).toBe(true);
    if (!overviewAllNeedsHuman.ok) return;
    expect(overviewAllNeedsHuman.value.activeRunFeed).toHaveLength(10);
    expect(overviewAllNeedsHuman.value.activeRunFeedNextCursor).toBeNull();

    const overviewDefaultFeed = listProjectRunsOverview(container, projectId, runId);
    expect(overviewDefaultFeed.ok).toBe(true);
    if (!overviewDefaultFeed.ok) return;
    expect(overviewDefaultFeed.value.activeRunFeed).toHaveLength(50);
  });
});
