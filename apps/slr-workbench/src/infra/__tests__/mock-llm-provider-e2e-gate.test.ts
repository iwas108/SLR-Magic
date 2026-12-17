import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { MockLlmProvider, isAllowedE2eDbPath } from '../../../test-support/llm/mock-llm-provider';
import type { LlmGenerateRequest } from '@/application/ports';

describe('MockLlmProvider E2E Database Isolation Gate', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...origEnv };
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  const dummyRequest: LlmGenerateRequest = {
    provider: 'MOCK',
    modelId: 'mock-stage1',
    userPrompt: 'Test record abstract',
    systemPrompt: 'Review abstract',
    recordId: 'REC-001',
    attemptNumber: 1,
    stage: 'STAGE_1',
    responseSchema: { type: 'OBJECT', properties: {} },
    thinkingLevel: 'LOW',
  };

  it('isAllowedE2eDbPath returns true only for exact e2e-test.db and e2e-realistic.db', () => {
    expect(isAllowedE2eDbPath('data/e2e-test.db')).toBe(true);
    expect(isAllowedE2eDbPath('data/e2e-realistic.db')).toBe(true);
    expect(isAllowedE2eDbPath('./data/e2e-test.db')).toBe(true);
    expect(isAllowedE2eDbPath('data/slr.db')).toBe(false);
    expect(isAllowedE2eDbPath('data/e2e-other.db')).toBe(false);
    expect(isAllowedE2eDbPath(undefined)).toBe(false);
    expect(isAllowedE2eDbPath('')).toBe(false);
  });

  it('refuses realistic mock mode when SLR_DB_PATH points to live database data/slr.db', async () => {
    process.env.MOCK_REALISTIC = '1';
    process.env.SLR_E2E = '1';
    process.env.SLR_DB_PATH = 'data/slr.db';

    const provider = new MockLlmProvider();
    await expect(provider.generate(dummyRequest)).rejects.toThrow(
      /Realistic mock mode is only permitted when SLR_E2E=1 and SLR_DB_PATH points to an isolated e2e database/
    );
  });

  it('refuses realistic mock mode when SLR_E2E is not set to 1', async () => {
    process.env.MOCK_REALISTIC = '1';
    delete process.env.SLR_E2E;
    process.env.SLR_DB_PATH = 'data/e2e-test.db';

    const provider = new MockLlmProvider();
    await expect(provider.generate(dummyRequest)).rejects.toThrow(
      /Realistic mock mode is only permitted when SLR_E2E=1/
    );
  });

  it('refuses realistic mock mode for arbitrary non-e2e database paths', async () => {
    process.env.MOCK_REALISTIC = '1';
    process.env.SLR_E2E = '1';
    process.env.SLR_DB_PATH = 'data/production.db';

    const provider = new MockLlmProvider();
    await expect(provider.generate(dummyRequest)).rejects.toThrow(
      /Realistic mock mode is only permitted/
    );
  });
});
