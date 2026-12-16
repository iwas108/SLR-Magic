import { describe, expect, it } from 'vitest';
import { generateMethodsLogJson } from '@/domain/reporting/methods-log-generator';

describe('M5.51d domain — protocolVersions ordering', () => {
  it('lists protocolVersions oldest-first with call counts summing to stage total and emits lists only for differing run-level fields', () => {
    const entries = [
      {
        stage: 'STAGE_2',
        runId: 'r-s2-prod-2',
        protocolVersion: '1.2.0',
        protocolSha256: 'sha-120',
        codebookVersion: '1.2.0',
        promptHash: 'ph2',
        modelId: 'gemini-4-argon',
        tier: 'batch',
        thinkingLevel: 'HIGH',
        temperature: 1,
        maxOutputTokens: 32768,
        priceListDate: '2026-12-01',
        startedAt: '2026-11-28T11:26:23Z',
        completedAt: '2026-11-28T11:58:16Z',
        recordsProcessed: 538,
        totalCostUsd: 26.0866,
        promptTokensTotal: 15026768,
        candidateTokensTotal: 614590,
        tiersUsed: [
          {
            tier: 'Batch',
            numberOfCalls: 539,
            firstCallDate: '2026-11-28T11:45:41Z',
            lastCallDate: '2026-11-28T11:47:31Z',
            inputTokens: 15026768,
            outputTokens: 614590,
            thinkingTokens: 1644653,
            totalCostUsd: 26.0866,
          },
          {
            tier: 'CustomB',
            numberOfCalls: 0,
            firstCallDate: '2026-11-28T11:40:00Z',
            lastCallDate: '2026-11-28T11:40:00Z',
            inputTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            totalCostUsd: 0,
          },
          {
            tier: 'CustomA',
            numberOfCalls: 0,
            firstCallDate: '2026-11-28T11:50:00Z',
            lastCallDate: '2026-11-28T11:50:00Z',
            inputTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            totalCostUsd: 0,
          },
        ],
      },
      {
        stage: 'STAGE_2',
        runId: 'r-s2-repilot',
        protocolVersion: '1.2.0',
        protocolSha256: 'sha-120',
        codebookVersion: '1.2.0',
        promptHash: 'ph2',
        modelId: 'gemini-4-argon',
        tier: 'flex',
        thinkingLevel: 'HIGH',
        temperature: 1,
        maxOutputTokens: 32768,
        priceListDate: '2026-12-01',
        startedAt: '2026-11-01T19:46:48Z',
        completedAt: '2026-11-01T19:57:27Z',
        recordsProcessed: 71,
        totalCostUsd: 3.9369,
        promptTokensTotal: 1883853,
        candidateTokensTotal: 101005,
        tiersUsed: [
          {
            tier: 'Flex',
            numberOfCalls: 76,
            firstCallDate: '2026-11-01T19:47:28Z',
            lastCallDate: '2026-11-01T19:57:26Z',
            inputTokens: 1883853,
            outputTokens: 101005,
            thinkingTokens: 344554,
            totalCostUsd: 3.9369,
          },
        ],
      },
      {
        stage: 'STAGE_2',
        runId: 'r-s2-pilot-v110',
        protocolVersion: '1.1.0',
        protocolSha256: 'sha-110',
        codebookVersion: '1.1.0',
        promptHash: 'ph1',
        modelId: 'gemini-4-argon',
        tier: 'flex',
        thinkingLevel: 'HIGH',
        temperature: 1,
        maxOutputTokens: 32768,
        priceListDate: '2026-12-01',
        startedAt: '2026-10-30T16:33:12Z',
        completedAt: '2026-10-30T16:51:20Z',
        recordsProcessed: 82,
        totalCostUsd: 4.0585,
        promptTokensTotal: 2030089,
        candidateTokensTotal: 109388,
        tiersUsed: [
          {
            tier: 'Flex',
            numberOfCalls: 89,
            firstCallDate: '2026-10-30T16:33:56Z',
            lastCallDate: '2026-10-30T16:51:20Z',
            inputTokens: 2030089,
            outputTokens: 109388,
            thinkingTokens: 323745,
            totalCostUsd: 4.0585,
          },
        ],
      },
      {
        stage: 'STAGE_1',
        runId: 'r-s1-b',
        protocolVersion: '1.1.0',
        protocolSha256: 'sha-110-b',
        codebookVersion: '1.1.0',
        promptHash: 'ph1b',
        modelId: 'gemini-3.8-flash-v2',
        thinkingLevel: 'MEDIUM',
        startedAt: '2026-10-23T10:00:00Z',
        completedAt: '2026-10-23T10:10:00Z',
        recordsProcessed: 10,
        totalCostUsd: 0.1,
        promptTokensTotal: 100,
        candidateTokensTotal: 50,
      },
      {
        stage: 'STAGE_1',
        runId: 'r-s1-a',
        protocolVersion: '1.0.0',
        protocolSha256: 'sha-100-a',
        codebookVersion: '1.0.0',
        promptHash: 'ph1a',
        modelId: 'gemini-3.8-flash',
        thinkingLevel: 'HIGH',
        startedAt: '2026-10-23T10:00:00Z',
        completedAt: '2026-10-23T10:05:00Z',
        recordsProcessed: 5,
        totalCostUsd: 0.05,
        promptTokensTotal: 50,
        candidateTokensTotal: 25,
      },
      {
        stage: 'STAGE_1',
        runId: 'r-s1-a2',
        protocolVersion: '1.0.0',
        protocolSha256: 'sha-100-b',
        codebookVersion: '1.0.0',
        promptHash: 'ph1a2',
        modelId: 'gemini-3.8-flash',
        thinkingLevel: 'HIGH',
        startedAt: '2026-10-23T10:00:00Z',
        completedAt: '2026-10-23T10:06:00Z',
        recordsProcessed: 5,
        totalCostUsd: 0.05,
        promptTokensTotal: 50,
        candidateTokensTotal: 25,
      },
    ];

    const parsed = JSON.parse(generateMethodsLogJson(entries)) as {
      stages: Array<Record<string, unknown> & {
        stage: string;
        numberOfCalls: number;
        totalCostUsd: number;
        firstCallDate: string;
        lastCallDate: string;
        protocolVersions: Array<{ version: string; sha256: string; numberOfCalls: number; totalCostUsd: number; firstCallDate: string; lastCallDate: string }>;
      }>;
      methodsLog: Array<{ runId: string; protocolVersion: string }>;
    };

    const s2 = parsed.stages.find((s) => s.stage === 'STAGE_2')!;
    expect(s2.protocolVersion).toBeUndefined();
    expect(s2.protocolSha256).toBeUndefined();
    expect(s2.numberOfCalls).toBe(704);
    expect(s2.totalCostUsd).toBe(34.082);
    expect(s2.firstCallDate).toBe('2026-10-30T16:33:56Z');
    expect(s2.lastCallDate).toBe('2026-11-28T11:50:00Z');
    expect(s2.protocolVersions).toEqual([
      {
        version: '1.1.0',
        sha256: 'sha-110',
        numberOfCalls: 89,
        totalCostUsd: 4.0585,
        firstCallDate: '2026-10-30T16:33:56Z',
        lastCallDate: '2026-10-30T16:51:20Z',
      },
      {
        version: '1.2.0',
        sha256: 'sha-120',
        numberOfCalls: 615,
        totalCostUsd: 30.0235,
        firstCallDate: '2026-11-01T19:47:28Z',
        lastCallDate: '2026-11-28T11:50:00Z',
      },
    ]);
    expect(s2.protocolVersions.reduce((acc, pv) => acc + pv.numberOfCalls, 0)).toBe(s2.numberOfCalls);
    expect(s2.codebookVersion).toEqual(['1.1.0', '1.2.0']);
    expect(s2.modelId).toBe('gemini-4-argon');
    expect(s2.thinkingLevel).toBe('HIGH');
    expect(s2.temperature).toBe(1);
    expect(s2.maxOutputTokens).toBe(32768);
    expect(s2.priceListDate).toBe('2026-12-01');

    const s1 = parsed.stages.find((s) => s.stage === 'STAGE_1')!;
    expect(s1.modelId).toEqual(['gemini-3.8-flash-v2', 'gemini-3.8-flash']);
    expect(s1.thinkingLevel).toEqual(['MEDIUM', 'HIGH']);
    expect(s1.protocolVersions.map((p) => `${p.version}:${p.sha256}`)).toEqual([
      '1.0.0:sha-100-a',
      '1.0.0:sha-100-b',
      '1.1.0:sha-110-b',
    ]);
    expect(s1.protocolVersions.reduce((acc, pv) => acc + pv.numberOfCalls, 0)).toBe(s1.numberOfCalls);

    // Per-run methodsLog[] remains unchanged
    expect(parsed.methodsLog).toHaveLength(entries.length);
    expect(parsed.methodsLog.find((r) => r.runId === 'r-s2-pilot-v110')?.protocolVersion).toBe('1.1.0');
  });
});
