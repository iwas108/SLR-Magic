import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createContainer } from '../container';
import { queryMethodsLogEntries } from '../repositories/reporting-queries';
import { modelPricesTable, runsTable } from '../db/schema-screening';
import { projectsTable } from '../db/schema-core';
import { generateMethodsLogJson } from '../../domain/reporting/methods-log-generator';
import { generateUlid } from '../../domain/shared/ulid';
import { freezeProtocol, seedProtocolFromDocs } from '../../application/use-cases/protocol-use-cases';
import { initProjectStageSettings } from '../../application/use-cases/stage-settings-use-cases';

function testUlid(): string {
  return generateUlid(Date.now(), crypto.randomBytes(10));
}

describe('M4.1 Infrastructure - LLM Providers & Reporting Exclusions', () => {
  it('queryMethodsLogEntries selects active effective_from <= run start date, ignores future-dated price rows, and emits distinct stage priceListDate values', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const db = container.dbHandle;
    const projectId = testUlid();

    await db.db.insert(projectsTable).values({
      id: projectId,
      name: 'Price List Date Test Project',
      description: 'Testing effectiveFrom <= runDate filtering',
      createdAt: '2026-10-20T00:00:00Z',
      updatedAt: '2026-10-20T00:00:00Z',
    });

    initProjectStageSettings(container, projectId);
    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    const protocolVersionId = freezeRes.value.id;

    const modelId = 'test-scheduled-model';
    await db.db.insert(modelPricesTable).values([
      {
        modelId,
        tier: 'flex',
        effectiveFrom: '2026-10-21',
        inputUsdPerMtok: 0.375,
        outputUsdPerMtok: 1.875,
        cachedInputUsdPerMtok: 0.0375,
        sourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
        retrievedAt: '2026-10-21',
      },
      {
        modelId,
        tier: 'flex',
        effectiveFrom: '2026-12-01',
        inputUsdPerMtok: 0.5,
        outputUsdPerMtok: 2.5,
        cachedInputUsdPerMtok: 0.05,
        sourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
        retrievedAt: '2026-10-22',
      },
      {
        modelId,
        tier: 'flex',
        effectiveFrom: '2027-01-01',
        inputUsdPerMtok: 0.75,
        outputUsdPerMtok: 3.75,
        cachedInputUsdPerMtok: 0.075,
        sourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
        retrievedAt: '2026-10-22',
      },
    ]);

    const s1RunId = testUlid();
    const s3NovRunId = testUlid();
    const s3DecRunId = testUlid();
    await db.db.insert(runsTable).values([
      {
        id: s1RunId,
        projectId,
        protocolVersionId,
        stage: 'STAGE_1',
        runKind: 'PRODUCTION',
        provider: 'GEMINI',
        modelId,
        serviceTier: 'flex',
        thinkingLevel: 'HIGH',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 10,
        spentUsd: 1.25,
        status: 'COMPLETED',
        totalJobs: 10,
        completedJobs: 10,
        failedJobs: 0,
        promptSha256: 'a'.repeat(64),
        schemaSha256: 'b'.repeat(64),
        startedAt: '2026-11-15T10:00:00Z',
        finishedAt: '2026-11-15T10:05:00Z',
        createdAt: '2026-11-15T10:00:00Z',
      },
      {
        id: s3NovRunId,
        projectId,
        protocolVersionId,
        stage: 'STAGE_3',
        runKind: 'PRODUCTION',
        provider: 'GEMINI',
        modelId,
        serviceTier: 'flex',
        thinkingLevel: 'HIGH',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 10,
        spentUsd: 0.5,
        status: 'COMPLETED',
        totalJobs: 4,
        completedJobs: 4,
        failedJobs: 0,
        promptSha256: 'a'.repeat(64),
        schemaSha256: 'b'.repeat(64),
        startedAt: '2026-11-20T10:00:00Z',
        finishedAt: '2026-11-20T10:05:00Z',
        createdAt: '2026-11-20T10:00:00Z',
      },
      {
        id: s3DecRunId,
        projectId,
        protocolVersionId,
        stage: 'STAGE_3',
        runKind: 'PRODUCTION',
        provider: 'GEMINI',
        modelId,
        serviceTier: 'flex',
        thinkingLevel: 'HIGH',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 10,
        spentUsd: 0.25,
        status: 'COMPLETED',
        totalJobs: 1,
        completedJobs: 1,
        failedJobs: 0,
        promptSha256: 'a'.repeat(64),
        schemaSha256: 'b'.repeat(64),
        startedAt: '2026-12-02T10:00:00Z',
        finishedAt: '2026-12-02T10:05:00Z',
        createdAt: '2026-12-02T10:00:00Z',
      },
    ]);

    const entries = queryMethodsLogEntries(db.db, projectId);
    expect(entries).toHaveLength(3);
    expect(entries.some((e) => e.priceListDate === '2027-01-01')).toBe(false);
    expect(entries.find((e) => e.runId === s1RunId)?.priceListDate).toBe('2026-10-21');
    expect(entries.find((e) => e.runId === s3NovRunId)?.priceListDate).toBe('2026-10-21');
    expect(entries.find((e) => e.runId === s3DecRunId)?.priceListDate).toBe('2026-12-01');

    const log = JSON.parse(generateMethodsLogJson(entries)) as {
      stages: Array<{
        stage: string;
        priceListDate: string | string[];
        numberOfCalls: number;
        totalCostUsd: number;
      }>;
    };
    const s1 = log.stages.find((s) => s.stage === 'STAGE_1');
    expect(s1?.priceListDate).toBe('2026-10-21');
    expect(s1?.numberOfCalls).toBe(10);
    expect(s1?.totalCostUsd).toBe(1.25);

    const s3 = log.stages.find((s) => s.stage === 'STAGE_3');
    expect(s3?.priceListDate).toEqual(['2026-10-21', '2026-12-01']);
    expect(s3?.numberOfCalls).toBe(5);
    expect(s3?.totalCostUsd).toBe(0.75);

    container.close();
  });

});
