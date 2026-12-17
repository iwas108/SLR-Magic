import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createContainer } from '../container';
import { queryMethodsLogEntries } from '../repositories/reporting-queries';
import { countMethodsLogEntries } from '../repositories/reporting-export-counts-query';
import { runsTable } from '../db/schema-screening';
import { projectsTable } from '../db/schema-core';
import { generateMethodsLogJson } from '../../domain/reporting/methods-log-generator';
import { generateUlid } from '../../domain/shared/ulid';
import { freezeProtocol, seedProtocolFromDocs } from '../../application/use-cases/protocol-use-cases';
import { initProjectStageSettings } from '../../application/use-cases/stage-settings-use-cases';

function testUlid(): string {
  return generateUlid(Date.now(), crypto.randomBytes(10));
}

describe('M4.1 Infrastructure - LLM Providers & Reporting Exclusions', () => {
  it('includes REPEAT_SAMPLE and REPEAT runs in queryMethodsLogEntries and countMethodsLogEntries, defers rounding, and guards 0-call dates', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const db = container.dbHandle;
    const projectId = testUlid();

    await db.db.insert(projectsTable).values({
      id: projectId,
      name: 'Repeat & Rounding Test Project',
      description: 'Testing REPEAT_SAMPLE inclusion, rounding, and 0-call dates',
      createdAt: '2026-11-20T00:00:00Z',
      updatedAt: '2026-11-20T00:00:00Z',
    });

    initProjectStageSettings(container, projectId);
    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    const protocolVersionId = freezeRes.value.id;

    db.sqlite.prepare(
      `INSERT INTO records (id, project_id, title, title_norm, created_at, updated_at) VALUES ('rec-1', ?, 'Paper 1', 'paper1', '2026-11-20T00:00:00Z', '2026-11-20T00:00:00Z')`
    ).run(projectId);

    const runProd1 = testUlid();
    const runRepeat = testUlid();
    const runCancelledZero = testUlid();
    const runConnTest = testUlid();

    await db.db.insert(runsTable).values([
      {
        id: runProd1,
        projectId,
        protocolVersionId,
        stage: 'STAGE_1',
        runKind: 'PRODUCTION',
        provider: 'GEMINI',
        modelId: 'gemini-3.8-flash',
        serviceTier: 'batch',
        thinkingLevel: 'HIGH',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 20,
        spentUsd: 9.521946,
        status: 'COMPLETED',
        totalJobs: 1,
        completedJobs: 1,
        failedJobs: 0,
        promptSha256: 'a'.repeat(64),
        schemaSha256: 'b'.repeat(64),
        startedAt: '2026-11-27T13:37:24.851Z',
        finishedAt: '2026-11-27T13:43:30.671Z',
        createdAt: '2026-11-27T13:37:24.851Z',
      },
      {
        id: runRepeat,
        projectId,
        protocolVersionId,
        stage: 'STAGE_1',
        runKind: 'REPEAT_SAMPLE',
        provider: 'GEMINI',
        modelId: 'gemini-3.8-flash',
        serviceTier: 'batch',
        thinkingLevel: 'HIGH',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 20,
        spentUsd: 0.186217,
        status: 'COMPLETED',
        totalJobs: 1,
        completedJobs: 1,
        failedJobs: 0,
        promptSha256: 'a'.repeat(64),
        schemaSha256: 'b'.repeat(64),
        startedAt: '2026-11-29T14:15:55.425Z',
        finishedAt: '2026-11-29T14:21:44.760Z',
        createdAt: '2026-11-29T14:15:55.425Z',
      },
      {
        id: runCancelledZero,
        projectId,
        protocolVersionId,
        stage: 'STAGE_1',
        runKind: 'PRODUCTION',
        provider: 'GEMINI',
        modelId: 'gemini-3.8-flash',
        serviceTier: 'batch',
        thinkingLevel: 'HIGH',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 20,
        spentUsd: 0,
        status: 'CANCELLED',
        totalJobs: 10,
        completedJobs: 0,
        failedJobs: 0,
        promptSha256: 'a'.repeat(64),
        schemaSha256: 'b'.repeat(64),
        startedAt: '2026-11-27T13:26:03.964Z',
        finishedAt: '2026-11-28T11:23:25.860Z',
        createdAt: '2026-11-27T13:26:03.964Z',
      },
      {
        id: runConnTest,
        projectId,
        protocolVersionId,
        stage: 'STAGE_1',
        runKind: 'CONNECTION_TEST',
        provider: 'GEMINI',
        modelId: 'gemini-3.8-flash',
        serviceTier: 'flex',
        thinkingLevel: 'LOW',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 1,
        spentUsd: 0.001,
        status: 'COMPLETED',
        totalJobs: 1,
        completedJobs: 1,
        failedJobs: 0,
        promptSha256: 'a'.repeat(64),
        schemaSha256: 'b'.repeat(64),
        createdAt: '2026-11-26T00:00:00Z',
      },
    ]);

    db.sqlite.prepare(
      `INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES
       ('j-p1', ?, ?, 'rec-1', 'SUCCEEDED', '2026-11-27T13:37:24.851Z', '2026-11-27T13:43:30.671Z'),
       ('j-rep', ?, ?, 'rec-1', 'SUCCEEDED', '2026-11-29T14:15:55.425Z', '2026-11-29T14:21:44.760Z')`
    ).run(projectId, runProd1, projectId, runRepeat);

    db.sqlite.prepare(
      `INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, service_tier, request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cost_usd, duration_ms, created_at) VALUES
       ('c-p1', ?, ?, 'j-p1', 'rec-1', 1, 'GEMINI', 'gemini-3.8-flash', 'HIGH', 'batch', 'h1', '{}', 1000, 200, 300, 9.521946, 100, '2026-11-27T13:43:23.622Z'),
       ('c-rep', ?, ?, 'j-rep', 'rec-1', 1, 'GEMINI', 'gemini-3.8-flash', 'HIGH', 'batch', 'h2', '{}', 100, 20, 30, 0.186217, 100, '2026-11-29T14:21:43.472Z')`
    ).run(projectId, runProd1, projectId, runRepeat);

    const entries = queryMethodsLogEntries(db.db, projectId);
    expect(entries).toHaveLength(3);
    expect(entries.some((e) => e.runId === runConnTest)).toBe(false);
    expect(entries.find((e) => e.runId === runProd1)?.runKind).toBe('PRODUCTION');
    expect(entries.find((e) => e.runId === runRepeat)?.runKind).toBe('REPEAT_SAMPLE');
    expect(entries.find((e) => e.runId === runCancelledZero)?.tiersUsed).toEqual([]);

    expect(countMethodsLogEntries(db.db, projectId, db.sqlite)).toBe(3);
    expect(countMethodsLogEntries(db.db, projectId)).toBe(3);

    const parsed = JSON.parse(generateMethodsLogJson(entries)) as {
      stages: Array<{
        stage: string;
        numberOfCalls: number;
        totalCostUsd: number;
        firstCallDate: string;
        lastCallDate: string;
        tiers: Array<{ totalCostUsd: number; firstCallDate: string; lastCallDate: string }>;
        protocolVersions: Array<{ totalCostUsd: number; firstCallDate: string; lastCallDate: string }>;
      }>;
    };
    const s1 = parsed.stages.find((s) => s.stage === 'STAGE_1')!;
    expect(s1.numberOfCalls).toBe(2);
    expect(s1.totalCostUsd).toBe(9.7082);
    expect(s1.tiers[0]?.totalCostUsd).toBe(9.7082);
    expect(s1.protocolVersions[0]?.totalCostUsd).toBe(9.7082);
    expect(s1.firstCallDate).toBe('2026-11-27T13:43:23.622Z');
    expect(s1.lastCallDate).toBe('2026-11-29T14:21:43.472Z');

    container.close();
  });
});
