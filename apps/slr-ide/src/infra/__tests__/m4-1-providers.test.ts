import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createContainer } from '../container';
import {
  GeminiInteractionsProvider,
} from '../llm/llm-provider';
import { MockLlmProvider } from '../../../test-support/llm/mock-llm-provider';
import type { VaultSessionPort } from '../../application/ports';
import { queryMethodsLogEntries } from '../repositories/reporting-queries';
import { runsTable } from '../db/schema-screening';
import { projectsTable } from '../db/schema-core';
import { generateUlid } from '../../domain/shared/ulid';
import { freezeProtocol, seedProtocolFromDocs } from '../../application/use-cases/protocol-use-cases';
import { initProjectStageSettings } from '../../application/use-cases/stage-settings-use-cases';

function testUlid(): string {
  return generateUlid(Date.now(), crypto.randomBytes(10));
}

describe('M4.1 Infrastructure - LLM Providers & Reporting Exclusions', () => {
  it('MockLlmProvider requires a PDF document for Stages 2, 3, and 4', async () => {
    const mock = new MockLlmProvider();

    // Stage 1 succeeds without PDF
    const stage1Res = await mock.generate({
      provider: 'MOCK',
      recordId: 'rec1',
      attemptNumber: 1,
      stage: 'STAGE_1',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      maxOutputTokens: 4096,
      serviceTier: 'standard',
      systemPrompt: 'sys',
      userPrompt: 'user',
      responseSchema: {},
    });
    expect(stage1Res.status).toBe('completed');
    expect(stage1Res.rawResponseText).toBeDefined();

    // Stage 2 fails without PDF
    await expect(
      mock.generate({
        provider: 'MOCK',
        recordId: 'rec1',
        attemptNumber: 1,
        stage: 'STAGE_2',
        modelId: 'mock-stage2-v2',
        thinkingLevel: 'LOW',
        temperature: 1.0,
        maxOutputTokens: 4096,
        serviceTier: 'standard',
        systemPrompt: 'sys',
        userPrompt: 'user',
        responseSchema: {},
        pdfDocument: null,
      })
    ).rejects.toThrow('requires a PDF document');

    // Stage 2 succeeds with PDF
    const stage2WithPdf = await mock.generate({
      provider: 'MOCK',
      recordId: 'rec1',
      attemptNumber: 1,
      stage: 'STAGE_2',
      modelId: 'mock-stage2-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      maxOutputTokens: 4096,
      serviceTier: 'standard',
      systemPrompt: 'sys',
      userPrompt: 'user',
      responseSchema: {},
      pdfDocument: {
        mode: 'inline',
        mimeType: 'application/pdf',
        sha256Hex: 'abcd',
        sizeBytes: 1024,
        extractedText: 'Full text contains: The sample size was 42 participants.',
      },
    });
    expect(stage2WithPdf.status).toBe('completed');
  });

  it('MockLlmProvider handles simulated error and malformed response tokens', async () => {
    const mock = new MockLlmProvider();

    const errRes = await mock.generate({
      provider: 'MOCK',
      recordId: 'rec1',
      attemptNumber: 1,
      stage: 'STAGE_1',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      maxOutputTokens: 4096,
      serviceTier: 'standard',
      systemPrompt: 'sys',
      userPrompt: '[SIMULATE_LLM_503]',
      responseSchema: {},
    });
    expect(errRes.status).toBe('error');
    expect(errRes.errorCode).toBe('503');

    const malformedRes = await mock.generate({
      provider: 'MOCK',
      recordId: 'rec1',
      attemptNumber: 1,
      stage: 'STAGE_1',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      maxOutputTokens: 4096,
      serviceTier: 'standard',
      systemPrompt: 'sys',
      userPrompt: '[SIMULATE_ALWAYS_MALFORMED]',
      responseSchema: {},
    });
    expect(malformedRes.status).toBe('completed');
    expect(malformedRes.rawResponseText).toContain('invalid_schema_payload');
  });

  it('GeminiInteractionsProvider refuses real network calls during tests', async () => {
    const vaultSession = {
      isUnlocked: () => true,
      getUnlockedSecrets: () => ({ GEMINI_API_KEY: 'test-api-key' }),
      unlock: () => {},
      lock: () => {},
    };
    const provider = new GeminiInteractionsProvider(vaultSession as unknown as VaultSessionPort);

    await expect(
      provider.generate({
        provider: 'GEMINI',
        recordId: 'rec1',
        attemptNumber: 1,
        stage: 'STAGE_1',
        modelId: 'gemini-3.8-flash',
        thinkingLevel: 'LOW',
        temperature: 1.0,
        maxOutputTokens: 4096,
        serviceTier: 'standard',
        systemPrompt: 'sys',
        userPrompt: 'user',
        responseSchema: {},
      })
    ).rejects.toThrow('network disabled in tests');
  });

  it('queryMethodsLogEntries excludes runs with run_kind = CONNECTION_TEST', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const db = container.dbHandle;
    const projectId = testUlid();

    // Create a project
    await db.db.insert(projectsTable).values({
      id: projectId,
      name: 'Exclusion Test Project',
      description: 'Testing connection test run exclusion',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    initProjectStageSettings(container, projectId);
    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    const protocolVersionId = freezeRes.value.id;

    // Insert a normal run
    await db.db.insert(runsTable).values({
      id: testUlid(),
      projectId,
      protocolVersionId,
      stage: 'STAGE_1',
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      status: 'SUCCEEDED',
      totalJobs: 1,
      completedJobs: 1,
      failedJobs: 0,
      promptSha256: 'a'.repeat(64),
      schemaSha256: 'b'.repeat(64),
      createdAt: '2026-10-21T10:00:00Z',
    });

    // Insert a CONNECTION_TEST run
    await db.db.insert(runsTable).values({
      id: testUlid(),
      projectId,
      protocolVersionId,
      stage: 'STAGE_1',
      runKind: 'CONNECTION_TEST',
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0.1,
      status: 'SUCCEEDED',
      totalJobs: 1,
      completedJobs: 1,
      failedJobs: 0,
      promptSha256: 'a'.repeat(64),
      schemaSha256: 'b'.repeat(64),
      createdAt: '2026-10-21T10:05:00Z',
    });

    const entries = await queryMethodsLogEntries(db.db, projectId);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.modelId).toBe('mock-stage1-v2');

    container.close();
  });

});
