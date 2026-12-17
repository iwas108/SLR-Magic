import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { generateUlid } from '@/domain/shared/ulid';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { initProjectStageSettings } from '../use-cases/stage-settings-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { saveStage4CodingEntityIfApplicable } from '../use-cases/run-stage4-executor-helper';
import type { LlmGenerateResponse, LlmProviderPort } from '../ports/screening-ports';
import type { CodingRepositoryPort } from '../ports/coding-ports';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { ProtocolVersion } from '@/domain/protocol/protocol-version';
import type { RunRecord, StageResult } from '@/domain/screening/types';

let seq = 1;
function testUlid(): string {
  const bytes = new Uint8Array(10);
  bytes[0] = (seq >> 8) & 0xff;
  bytes[1] = seq & 0xff;
  bytes[2] = Math.floor(Math.random() * 256);
  bytes[3] = Math.floor(Math.random() * 256);
  seq++;
  return generateUlid(Date.now(), bytes);
}

describe('M5.35 Executor Overload Backoff', () => {
  async function setupTestProject() {
    const container = await createContainer({ dbPath: ':memory:' });
    const project = {
      id: testUlid(),
      name: 'Overload Backoff Project',
      description: 'Testing overload backoff and status',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    container.projects.insert(project);
    initProjectStageSettings(container, project.id);
    const seeded = seedProtocolFromDocs(container, project.id);
    if (!seeded.ok) throw new Error('Failed to seed protocol');
    const frozen = freezeProtocol(container, project.id, seeded.value.id);
    if (!frozen.ok) throw new Error('Failed to freeze protocol');

    const recRes1 = createManualRecord(container, project.id, {
      title: 'Study 1 Overload Fail',
      authors: 'Author 1',
      year: '2024',
      venue: 'Journal 1',
    });

    if (!recRes1.ok || !recRes1.value.recordId) {
      throw new Error('Failed to create manual record');
    }

    return {
      container,
      projectId: project.id,
      protocolId: frozen.value.id,
      rec1: recRes1.value.recordId,
    };
  }

  it('executor overload backoff updates job with waiting for provider capacity status', async () => {
    const { container, projectId, protocolId, rec1 } = await setupTestProject();
    const runId = testUlid();
    const nowIso = new Date().toISOString();

    container.screening.insertRunWithJobs(
      projectId,
      {
        id: runId,
        projectId,
        protocolVersionId: protocolId,
        stage: 'STAGE_1',
        runKind: 'PRODUCTION',
        provider: 'GEMINI',
        modelId: 'gemini-2.5-flash',
        serviceTier: 'standard',
        thinkingLevel: 'HIGH',
        temperature: 0.5,
        maxOutputTokens: 2048,
        stream: false,
        budgetCapUsd: 10.0,
        spentUsd: 0,
        totalJobs: 1,
        completedJobs: 0,
        failedJobs: 0,
        concurrency: 1,
        minDelayMs: 0,
        promptSha256: 'a'.repeat(64),
        schemaSha256: 'b'.repeat(64),
        modelDataSha256: null,
        pdfTokensPerPage: null,
        status: 'RUNNING',
        createdAt: nowIso,
        startedAt: nowIso,
        finishedAt: null,
      },
      [
        {
          id: testUlid(),
          projectId,
          runId,
          recordId: rec1,
          status: 'QUEUED',
          attempts: 0,
          lastError: null,
          lastErrorCode: null,
          claimedBy: null,
          claimedAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ]
    );

    let callCount = 0;
    const sleepDelays: number[] = [];

    const mockOverloadProvider: LlmProviderPort = {
      async generate(): Promise<LlmGenerateResponse> {
        callCount++;
        const isServiceUnavailableShape = callCount % 2 === 1;
        return {
          status: 'error',
          rawResponseText: '',
          inputTokens: 0,
          outputTokens: 0,
          thinkingTokens: 0,
          durationMs: 50,
          errorCode: isServiceUnavailableShape ? 'service_unavailable' : '503',
          errorMessage: 'gemini-4-argon is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
          retryable: true,
        };
      },
    };

    const testDeps = {
      ...container,
      llmProvider: mockOverloadProvider,
      sleep: async (ms: number) => {
        sleepDelays.push(ms);
        // Check that during backoff sleep, job status has been set to RUNNING with waiting for provider capacity
        const jobs = container.screening.getRunOverviewJobs!(projectId, runId, 5);
        const job = jobs[0];
        expect(job?.status).toBe('RUNNING');
        expect(job?.lastErrorCode).toBe('WAITING_FOR_CAPACITY');
        expect(job?.lastError).toBe('waiting for provider capacity');
      },
    };

    // Execute 1 step with max 1 job
    await executeStage1RunStep(testDeps, projectId, runId, 1);

    expect(callCount).toBe(4); // 4 attempts before terminal failure
    expect(sleepDelays).toHaveLength(3); // 3 retries (60s, 120s, 300s)
    expect(sleepDelays[0]).toBeGreaterThanOrEqual(60_000);
    expect(sleepDelays[1]).toBeGreaterThanOrEqual(120_000);
    expect(sleepDelays[2]).toBeGreaterThanOrEqual(300_000);

    const finalJobs = container.screening.getRunOverviewJobs!(projectId, runId, 5);
    expect(finalJobs[0]?.status).toBe('FAILED');
    expect(finalJobs[0]?.lastError).toContain('Provider capacity unavailable after retrying on error 503');

    container.close();
  });

  it('covers saveStage4CodingEntityIfApplicable branches (no coding repo, insert, supersede, validation fallback)', () => {
    const dummyRun = { id: 'run-1', modelId: 'gemini-1.5-pro' } as unknown as RunRecord;
    const dummyProto = {
      id: 'proto-1',
      codebook: { version: '2.0.0', content_sha256: 'sha-codebook' },
    } as unknown as ProtocolVersion;
    const dummyRecord = { id: 'rec-1' } as unknown as CanonicalRecord;
    const dummyResult = {
      createdAt: '2026-11-20T10:00:00Z',
      needsHuman: true,
      payload: {},
      derived: {},
    } as unknown as StageResult;

    // 1. deps without coding repo returns early
    expect(() => {
      saveStage4CodingEntityIfApplicable({
        deps: { clock: { nowMs: () => 1000, randomBytes: () => new Uint8Array(10) } } as unknown as Parameters<typeof saveStage4CodingEntityIfApplicable>[0]['deps'],
        projectId: 'p1',
        run: dummyRun,
        protocol: dummyProto,
        record: dummyRecord,
        builtStageResult: dummyResult,
        activeCallRecordId: 'call-1',
        promptSha256: 'prompt-sha',
      });
    }).not.toThrow();

    // 2. deps with coding repo, curAi is null (insert)
    let inserted: Record<string, unknown> | null = null;
    let superseded: { oldId: string; entity: unknown } | null = null;
    const mockCoding: CodingRepositoryPort = {
      getCurrentByRecordId: (_pId: string, _rId: string, _coder: string) => null,
      insertCodingRecord: (_pId: string, entity: unknown) => { inserted = entity as Record<string, unknown>; },
      supersedeRecord: (_pId: string, oldId: string, entity: unknown) => { superseded = { oldId, entity }; },
    } as unknown as CodingRepositoryPort;

    saveStage4CodingEntityIfApplicable({
      deps: {
        clock: { nowMs: () => 1000, randomBytes: () => new Uint8Array(10) },
        coding: mockCoding,
      } as unknown as Parameters<typeof saveStage4CodingEntityIfApplicable>[0]['deps'],
      projectId: 'p1',
      run: dummyRun,
      protocol: dummyProto,
      record: dummyRecord,
      builtStageResult: dummyResult,
      activeCallRecordId: 'call-1',
      promptSha256: 'prompt-sha',
    });
    expect(inserted).not.toBeNull();
    const ins = inserted as Record<string, unknown> | null;
    expect(ins?.status).toBe('VALID_WITH_FLAGS');
    expect(ins?.codebookVersion).toBe('2.0.0');

    // 3. deps with coding repo, curAi is present (supersede), with custom validation object and codebook defaults
    const mockCodingWithExisting: CodingRepositoryPort = {
      getCurrentByRecordId: (_pId: string, _rId: string, _coder: string) => ({ id: 'old-coding-1' } as unknown as ReturnType<CodingRepositoryPort['getCurrentByRecordId']>),
      insertCodingRecord: (_pId: string, entity: unknown) => { inserted = entity as Record<string, unknown>; },
      supersedeRecord: (_pId: string, oldId: string, entity: unknown) => { superseded = { oldId, entity }; },
    } as unknown as CodingRepositoryPort;

    const dummyProtoFallback = {
      id: 'proto-fallback',
      codebook: {},
    } as unknown as ProtocolVersion;
    const dummyResultValid = {
      createdAt: '2026-11-20T10:00:00Z',
      needsHuman: false,
      payload: {},
      derived: {},
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
    } as unknown as StageResult;

    saveStage4CodingEntityIfApplicable({
      deps: {
        clock: { nowMs: () => 1000, randomBytes: () => new Uint8Array(10) },
        coding: mockCodingWithExisting,
      } as unknown as Parameters<typeof saveStage4CodingEntityIfApplicable>[0]['deps'],
      projectId: 'p1',
      run: dummyRun,
      protocol: dummyProtoFallback,
      record: dummyRecord,
      builtStageResult: dummyResultValid,
      activeCallRecordId: 'call-2',
      promptSha256: 'prompt-sha',
    });
    expect(superseded).not.toBeNull();
    const sup = superseded as { oldId: string; entity: Record<string, unknown> } | null;
    expect(sup?.oldId).toBe('old-coding-1');
    expect(sup?.entity.status).toBe('VALID');
    expect(sup?.entity.codebookVersion).toBe('1.0.0');
    expect(sup?.entity.codebookSha256).toBe('');
  });
});
