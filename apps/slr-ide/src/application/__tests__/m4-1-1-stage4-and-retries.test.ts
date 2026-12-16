import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { executeStage4Run } from '../use-cases/coding-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { generateUlid } from '@/domain/shared/ulid';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { initProjectStageSettings } from '../use-cases/stage-settings-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import type { LlmGenerateResponse, LlmProviderPort } from '../ports';

function testUlid(): string {
  return generateUlid(Date.now(), new Uint8Array(10));
}

describe('M4.1.1 Stage 4 & Retry Timing Verification', () => {
  it('Fix 1: Stage 4 allows Gemini provider and requires valid PDF (no fake fallback)', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const project = {
      id: testUlid(),
      name: 'Stage 4 Safety Project',
      description: 'Testing Stage 4 safety guards',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    container.projects.insert(project);
    initProjectStageSettings(container, project.id);
    const seeded = seedProtocolFromDocs(container, project.id);
    if (!seeded.ok) throw new Error('Failed to seed protocol');
    const frozen = freezeProtocol(container, project.id, seeded.value.id);
    if (!frozen.ok) throw new Error('Failed to freeze protocol');

    // Stage 4 allows Gemini provider (no stage-level refusal)
    const emptyGeminiRun = await executeStage4Run(container, {
      projectId: project.id,
      protocolVersionId: frozen.value.id,
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH',
      provider: 'GEMINI',
    });
    expect(emptyGeminiRun.processedCount).toBe(0);

    // Add a record WITHOUT any attached PDF
    const recRes = createManualRecord(container, project.id, {
      title: 'Study Without PDF',
      authors: 'Author Test',
      year: '2024',
      venue: 'Journal',
      doi: undefined,
      abstract: 'Abstract without PDF',
    });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to insert record');
    const recId = recRes.value.recordId;

    // Record without usable PDF is NOT sent to provider
    const runRes = await executeStage4Run(container, {
      projectId: project.id,
      protocolVersionId: frozen.value.id,
      modelId: 'mock-stage4-v2',
      thinkingLevel: 'HIGH',
      provider: 'MOCK',
      recordIds: [recId],
    });
    expect(runRes.errorCount).toBe(1);
    expect(runRes.validCount).toBe(0);

    const auditEvents = container.auditEvents.listByProject(project.id);
    const needsPdfAudit = auditEvents.find((e) => e.eventType === 'STAGE4_NEEDS_PDF');
    expect(needsPdfAudit).toBeDefined();
    expect(needsPdfAudit?.payloadJson).toContain('needs PDF');

    container.close();
  });

  it('Fix 1: Stage 4 JSON parse failure repairs once, then flags for human queue', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const project = {
      id: testUlid(),
      name: 'Stage 4 Repair Project',
      description: 'Testing Stage 4 repair behavior',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    container.projects.insert(project);
    initProjectStageSettings(container, project.id);
    const seeded = seedProtocolFromDocs(container, project.id);
    if (!seeded.ok) throw new Error('Failed to seed protocol');
    const frozen = freezeProtocol(container, project.id, seeded.value.id);
    if (!frozen.ok) throw new Error('Failed to freeze protocol');

    const recRes = createManualRecord(container, project.id, {
      title: 'Study With Corrupt Output',
      authors: 'Author Test',
      year: '2024',
      venue: 'Journal',
      doi: undefined,
      abstract: 'Abstract text',
    });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to insert record');
    const recId = recRes.value.recordId;

    await attachManualFullText(container, project.id, {
      recordId: recId,
      fileName: 'study.pdf',
      rawContent: await createSimpleTestPdf(
        'Study With Corrupt Output',
        'Full paper content here.'
      ),
    });

    let attempts = 0;
    const malformedProvider: LlmProviderPort = {
      async generate(): Promise<LlmGenerateResponse> {
        attempts++;
        return {
          status: 'completed',
          rawResponseText: 'This is not JSON! 500 error body.',
          inputTokens: 100,
          outputTokens: 20,
          thinkingTokens: 0,
          durationMs: 10,
        };
      },
    };

    const containerWithBadProvider = { ...container, llmProvider: malformedProvider };
    const res = await executeStage4Run(containerWithBadProvider, {
      projectId: project.id,
      protocolVersionId: frozen.value.id,
      modelId: 'mock-stage4-v2',
      thinkingLevel: 'HIGH',
      provider: 'MOCK',
      recordIds: [recId],
    });

    expect(attempts).toBe(2);
    expect(res.errorCount).toBe(1);
    expect(res.flaggedCount).toBe(1);
    expect(res.validCount).toBe(0);

    const auditEvents = container.auditEvents.listByProject(project.id);
    expect(auditEvents.some((e) => e.eventType === 'STAGE4_PARSE_FAILED')).toBe(true);

    container.close();
  });

  it('Fix 2: Retries actually wait delayMs (30s and 60s for Flex) verified via fake clock', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const project = {
      id: testUlid(),
      name: 'Retry Wait Test',
      description: 'Testing retry sleep pauses',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    container.projects.insert(project);
    initProjectStageSettings(container, project.id);
    const seeded = seedProtocolFromDocs(container, project.id);
    if (!seeded.ok) throw new Error('Failed to seed protocol');
    const frozen = freezeProtocol(container, project.id, seeded.value.id);
    if (!frozen.ok) throw new Error('Failed to freeze protocol');

    const recRes = createManualRecord(container, project.id, {
      title: 'Retry Test Study',
      authors: 'Author Test',
      year: '2024',
      venue: 'Journal',
      doi: undefined,
      abstract: 'Abstract text',
    });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to insert record');

    const runRes = await startStage1Run(container, project.id, {
      protocolVersionId: frozen.value.id,
      stage: 'STAGE_1',
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      targetScope: 'ALL_CANONICAL',
      serviceTier: 'flex',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    if (!runRes.ok) throw new Error('Failed to start run');
    const run = runRes.value;

    const recordedWaits: number[] = [];
    const fakeSleeper = async (ms: number) => {
      recordedWaits.push(ms);
    };

    let attempts = 0;
    const failing503Provider: LlmProviderPort = {
      async generate(): Promise<LlmGenerateResponse> {
        attempts++;
        return {
          status: 'error',
          rawResponseText: '',
          errorCode: '503',
          errorMessage: '503 Service Unavailable: capacity exhausted',
          inputTokens: 0,
          outputTokens: 0,
          thinkingTokens: 0,
          durationMs: 5,
        };
      },
    };

    const execDeps = {
      ...container,
      llmProvider: failing503Provider,
      sleep: fakeSleeper,
    };

    await executeStage1RunStep(execDeps, project.id, run.id, 10);

    // 3 attempts made, waiting 30,000 ms after attempt 1 and 60,000 ms after attempt 2
    expect(attempts).toBe(3);
    expect(recordedWaits).toEqual([30_000, 60_000]);

    // Final job status is FAILED with Flex capacity message
    const jobs = container.screening.listJobsByRun(project.id, run.id);
    expect(jobs[0]?.status).toBe('FAILED');
    expect(jobs[0]?.lastError).toContain('Flex capacity unavailable');

    container.close();
  });
});
