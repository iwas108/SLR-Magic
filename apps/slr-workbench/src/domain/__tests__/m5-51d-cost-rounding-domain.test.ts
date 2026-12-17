import { describe, expect, it } from 'vitest';
import { generateMethodsLogJson } from '@/domain/reporting/methods-log-generator';

describe('M5.51d domain — cost rounding & 0-call runs', () => {
  it('defers 4-decimal cost rounding to JSON output, preserves runKind, and ignores 0-call runs for firstCallDate/lastCallDate', () => {
    const json = generateMethodsLogJson([
      {
        stage: 'STAGE_1',
        runId: 'r-zero-tiers',
        runKind: 'PRODUCTION',
        protocolVersion: '1.1.0',
        protocolSha256: 'sha-110',
        promptHash: 'ph',
        modelId: 'gemini-3.8-flash',
        tier: 'batch',
        callCount: 0,
        tiersUsed: [],
        thinkingLevel: 'HIGH',
        startedAt: '2026-11-27T13:26:03.964Z',
        completedAt: '2026-11-28T11:23:25.860Z',
        recordsProcessed: 0,
        totalCostUsd: 0,
        promptTokensTotal: 0,
        candidateTokensTotal: 0,
      },
      {
        stage: 'STAGE_1',
        runId: 'r-zero-fallback',
        runKind: 'PILOT',
        protocolVersion: '1.1.0',
        protocolSha256: 'sha-110',
        promptHash: 'ph',
        modelId: 'gemini-3.8-flash',
        tier: 'batch',
        callCount: 0,
        thinkingLevel: 'HIGH',
        startedAt: '2026-11-27T13:00:00.000Z',
        completedAt: '2026-11-28T12:00:00.000Z',
        recordsProcessed: 0,
        totalCostUsd: 0,
        promptTokensTotal: 0,
        candidateTokensTotal: 0,
      },
      {
        stage: 'STAGE_1',
        runId: 'r-batch-empty-dates',
        runKind: 'PRODUCTION',
        protocolVersion: '1.1.0',
        protocolSha256: 'sha-110',
        promptHash: 'ph',
        modelId: 'gemini-3.8-flash',
        tier: 'batch',
        thinkingLevel: 'HIGH',
        startedAt: '2026-11-27T13:40:00.000Z',
        completedAt: '2026-11-27T13:41:00.000Z',
        recordsProcessed: 1,
        totalCostUsd: 0,
        promptTokensTotal: 0,
        candidateTokensTotal: 0,
        tiersUsed: [
          {
            tier: 'Batch',
            numberOfCalls: 1,
            firstCallDate: '',
            lastCallDate: '',
            inputTokens: 10,
            outputTokens: 5,
            thinkingTokens: 0,
            totalCostUsd: 0,
          },
        ],
      },
      {
        stage: 'STAGE_1',
        runId: 'r-batch-1',
        runKind: 'PRODUCTION',
        protocolVersion: '1.1.0',
        protocolSha256: 'sha-110',
        promptHash: 'ph',
        modelId: 'gemini-3.8-flash',
        tier: 'batch',
        thinkingLevel: 'HIGH',
        startedAt: '2026-11-27T13:37:24.851Z',
        completedAt: '2026-11-27T13:43:30.671Z',
        recordsProcessed: 1318,
        totalCostUsd: 9.521946,
        promptTokensTotal: 1000,
        candidateTokensTotal: 500,
        tiersUsed: [
          {
            tier: 'Batch',
            numberOfCalls: 1318,
            firstCallDate: '2026-11-27T13:43:23.622Z',
            lastCallDate: '2026-11-27T13:43:28.926Z',
            inputTokens: 1000,
            outputTokens: 500,
            thinkingTokens: 100,
            totalCostUsd: 9.521946,
          },
        ],
      },
      {
        stage: 'STAGE_1',
        runId: 'r-batch-2',
        runKind: 'REPEAT_SAMPLE',
        protocolVersion: '1.1.0',
        protocolSha256: 'sha-110',
        promptHash: 'ph',
        modelId: 'gemini-3.8-flash',
        tier: 'batch',
        thinkingLevel: 'HIGH',
        startedAt: '2026-11-29T14:15:55.425Z',
        completedAt: '2026-11-29T14:21:44.760Z',
        recordsProcessed: 14,
        totalCostUsd: 0.186217,
        promptTokensTotal: 200,
        candidateTokensTotal: 100,
        tiersUsed: [
          {
            tier: 'Batch',
            numberOfCalls: 14,
            firstCallDate: '2026-11-29T14:21:43.419Z',
            lastCallDate: '2026-11-29T14:21:43.472Z',
            inputTokens: 200,
            outputTokens: 100,
            thinkingTokens: 20,
            totalCostUsd: 0.186217,
          },
        ],
      },
      {
        stage: 'STAGE_1',
        runId: 'r-batch-empty-after',
        runKind: 'PRODUCTION',
        protocolVersion: '1.1.0',
        protocolSha256: 'sha-110',
        promptHash: 'ph',
        modelId: 'gemini-3.8-flash',
        tier: 'batch',
        thinkingLevel: 'HIGH',
        startedAt: '2026-11-29T15:00:00.000Z',
        completedAt: '2026-11-29T15:01:00.000Z',
        recordsProcessed: 0,
        totalCostUsd: 0,
        promptTokensTotal: 0,
        candidateTokensTotal: 0,
        tiersUsed: [
          {
            tier: 'Batch',
            numberOfCalls: 0,
            firstCallDate: '',
            lastCallDate: '',
            inputTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            totalCostUsd: 0,
          },
        ],
      },
    ]);

    const parsed = JSON.parse(json) as {
      stages: Array<{
        stage: string;
        firstCallDate: string;
        lastCallDate: string;
        numberOfCalls: number;
        totalCostUsd: number;
        tiers: Array<{ tier: string; totalCostUsd: number; firstCallDate: string; lastCallDate: string }>;
        protocolVersions: Array<{ version: string; totalCostUsd: number; firstCallDate: string; lastCallDate: string }>;
      }>;
      methodsLog: Array<{
        runId: string;
        runKind?: string;
        totalCostUsd: number;
        tiersUsed?: Array<{ totalCostUsd: number }>;
      }>;
    };

    const s1 = parsed.stages.find((s) => s.stage === 'STAGE_1')!;
    expect(s1.numberOfCalls).toBe(1333);
    // 9.521946 + 0.186217 = 9.708163 -> rounds to 9.7082 (not 9.5219 + 0.1862 = 9.7081)
    expect(s1.totalCostUsd).toBe(9.7082);
    expect(s1.tiers[0]?.totalCostUsd).toBe(9.7082);
    expect(s1.protocolVersions[0]?.totalCostUsd).toBe(9.7082);
    // 0-call runs must not pull firstCallDate earlier or lastCallDate later
    expect(s1.firstCallDate).toBe('2026-11-27T13:43:23.622Z');
    expect(s1.lastCallDate).toBe('2026-11-29T14:21:43.472Z');
    expect(s1.tiers[0]?.firstCallDate).toBe('2026-11-27T13:43:23.622Z');
    expect(s1.tiers[0]?.lastCallDate).toBe('2026-11-29T14:21:43.472Z');
    expect(s1.protocolVersions[0]?.firstCallDate).toBe('2026-11-27T13:43:23.622Z');
    expect(s1.protocolVersions[0]?.lastCallDate).toBe('2026-11-29T14:21:43.472Z');

    expect(parsed.methodsLog.find((r) => r.runId === 'r-batch-1')?.totalCostUsd).toBe(9.5219);
    expect(parsed.methodsLog.find((r) => r.runId === 'r-batch-1')?.tiersUsed?.[0]?.totalCostUsd).toBe(9.5219);
    expect(parsed.methodsLog.find((r) => r.runId === 'r-batch-2')?.runKind).toBe('REPEAT_SAMPLE');
    expect(parsed.methodsLog.find((r) => r.runId === 'r-batch-2')?.totalCostUsd).toBe(0.1862);
  });
});
