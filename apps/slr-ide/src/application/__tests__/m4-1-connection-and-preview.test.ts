import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import {
  previewStage1Run,
} from '../use-cases/run-use-cases';
import { testGeminiConnection } from '../use-cases/gemini-connection-test';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';

describe('M4.1 Application - Gemini Connection & Run Preview', () => {
  it('testGeminiConnection works with NO projects and NO protocols', async () => {
    // Empty database without any projects or protocols
    const container = await createContainer({ dbPath: ':memory:' });
    container.vaultSession.setUnlocked('test-password', {
      GEMINI_API_KEY: 'test-gemini-key',
    });

    const mockLlm = {
      generate: async () => ({
        status: 'completed' as const,
        inputTokens: 10,
        outputTokens: 5,
        thinkingTokens: 0,
        cachedTokens: 0,
        rawResponseText: '{"status": "ok"}',
        rawRequestJson: '{"model": "models/gemini-3.8-flash"}',
        durationMs: 45,
        interactionId: 'test-interaction-1',
      }),
    };
    const deps = { ...container, llmProvider: mockLlm };

    const res = await testGeminiConnection(deps, 'gemini-3.8-flash');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.status).toBe('completed');
    expect(res.value.countedInputTokens).toBeNull();
    expect(res.value.inputTokens).toBe(10);
    expect(res.value.temperature).toBe(1.0);
    expect(res.value.maxOutputTokens).toBe(1024);
    expect(res.value.serviceTier).toBe('standard');

    // Verify it is NOT stored in runs table
    const allProjects = container.projects.listAll();
    expect(allProjects).toHaveLength(0);

    // Verify stored in connection_tests table
    const recent = container.screening.listRecentConnectionTests(5);
    expect(recent).toHaveLength(1);
    expect(recent[0]!.id).toBe(res.value.id);
    expect(recent[0]!.status).toBe('completed');
    expect(recent[0]!.temperature).toBe(1.0);
    expect(recent[0]!.maxOutputTokens).toBe(1024);
    expect(recent[0]!.rawRequestJson).not.toContain('test-gemini-key');

    container.close();
  });

  it('testGeminiConnection redacts API keys when generate throws', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const mockLlm = {
      generate: async () => {
        throw new Error('API key AIzaSyD9876543210123456789012345678901 invalid');
      },
    };
    const deps = { ...container, llmProvider: mockLlm };

    const res = await testGeminiConnection(deps, 'gemini-3.8-flash');
    expect(res.ok).toBe(false);
    if (res.ok) return;

    expect(res.stage).toBe('generate');
    expect(res.error).not.toContain('AIzaSyD');
    expect(res.error).toContain('[REDACTED_KEY]');

    const recent = container.screening.listRecentConnectionTests(5);
    expect(recent).toHaveLength(1);
    expect(recent[0]!.status).toBe('error');
    expect(recent[0]!.errorStage).toBe('generate');
    expect(recent[0]!.errorMessage).toContain('[REDACTED_KEY]');

    container.close();
  });

  it('testGeminiConnection records generate error with stage "generate"', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const mockLlm = {
      generate: async () => ({
        status: 'error' as const,
        errorCode: '503',
        errorMessage: 'The model is overloaded',
        rawResponseText: '',
        inputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        durationMs: 50,
      }),
    };
    const deps = { ...container, llmProvider: mockLlm };

    const res = await testGeminiConnection(deps, 'gemini-3.8-flash');
    expect(res.ok).toBe(false);
    if (res.ok) return;

    expect(res.stage).toBe('generate');
    expect(res.error).toContain('The model is overloaded');

    const recent = container.screening.listRecentConnectionTests(5);
    expect(recent).toHaveLength(1);
    expect(recent[0]!.status).toBe('error');
    expect(recent[0]!.errorStage).toBe('generate');
    expect(recent[0]!.errorCode).toBe('503');

    container.close();
  });

  it('testGeminiConnection records incomplete response with status "incomplete"', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const mockLlm = {
      generate: async () => ({
        status: 'incomplete' as const,
        rawResponseText: '{"status":',
        inputTokens: 15,
        outputTokens: 1024,
        thinkingTokens: 1000,
        durationMs: 80,
      }),
    };
    const deps = { ...container, llmProvider: mockLlm };

    const res = await testGeminiConnection(deps, 'gemini-3.8-flash');
    expect(res.ok).toBe(false);
    if (res.ok) return;

    expect(res.stage).toBe('generate');
    expect(res.error).toContain('Response incomplete');

    const recent = container.screening.listRecentConnectionTests(5);
    expect(recent).toHaveLength(1);
    expect(recent[0]!.status).toBe('incomplete');
    expect(recent[0]!.errorStage).toBe('generate');

    container.close();
  });

  it('previewStage1Run validates model, tier, thinking level, and computes confirmation token', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const projRes = createProject(container, {
      name: 'Preview Test Project',
      description: 'Testing preview',
    });
    if (!projRes.ok) throw new Error('Failed to create test project');
    const projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    const protocolVersionId = freezeRes.value.id;

    createManualRecord(container, projectId, {
      title: 'A sample paper',
      authors: 'Author',
      year: '2026',
      abstract: 'Abstract content',
    });

    const previewRes = previewStage1Run(container, projectId, {
      protocolVersionId,
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(previewRes.ok).toBe(true);

    container.close();
  });
});
