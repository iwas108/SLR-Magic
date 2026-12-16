import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { refreshModelsFromApi } from '../use-cases/refresh-models-use-cases';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { buildInteractionsRequest } from '@/domain/screening/interactions-request-builder';

describe('M4.1.4 - Refresh Models & Model Availability', () => {
  it('refreshes models via fake fetch with pagination, headers, and supportedGenerationMethods', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    container.vaultSession.setUnlocked('pass', { GEMINI_API_KEY: 'test-key-xyz' });

    const capturedUrls: string[] = [];
    const capturedHeaders: Record<string, string>[] = [];

    const fakeFetch: typeof fetch = async (input, init) => {
      const urlStr = String(input);
      capturedUrls.push(urlStr);
      capturedHeaders.push((init?.headers ?? {}) as Record<string, string>);

      if (!urlStr.includes('pageToken=')) {
        // Page 1
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-3.8-flash',
                displayName: 'Gemini 3.8 Flash',
                supportedGenerationMethods: ['generateContent', 'countTokens', 'createCachedContent'],
                inputTokenLimit: 1048576,
                outputTokenLimit: 65536,
              },
            ],
            nextPageToken: 'page-2-token',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      } else {
        // Page 2
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-experimental-unconfigured',
                displayName: 'Gemini Experimental',
                supportedGenerationMethods: ['generateContent'],
                inputTokenLimit: 524288,
                outputTokenLimit: 8192,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    };

    const res = await refreshModelsFromApi(container, fakeFetch);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(capturedUrls).toHaveLength(2);
    expect(capturedUrls[0]).toContain('pageSize=50');
    expect(capturedUrls[1]).toContain('pageToken=page-2-token');
    expect(capturedHeaders[0]!['x-goog-api-key']).toBe('test-key-xyz');

    // Verify stored snapshot in api_models
    const latest = container.screening.listLatestApiModels();
    expect(latest).toHaveLength(2);
    expect(latest[0]!.supportedGenerationMethods).toContain('generateContent');

    // Check availability statuses:
    // 1. gemini-3.8-flash is listed and configured -> READY
    expect(container.screening.getModelAvailability('gemini-3.8-flash')).toBe('READY');

    // 2. gemini-experimental-unconfigured is listed but has no researcher prices/spec -> NEEDS_DATA
    expect(container.screening.getModelAvailability('gemini-experimental-unconfigured')).toBe(
      'NEEDS_DATA'
    );

    // 3. gemini-3.6-flash was in initial seed, but was NOT returned by this API refresh -> UNLISTED
    expect(container.screening.getModelAvailability('gemini-3.6-flash')).toBe('UNLISTED');

    container.close();
  });

  it('blocks preview and start for UNLISTED or NEEDS_DATA models', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    container.vaultSession.setUnlocked('pass', { GEMINI_API_KEY: 'test-key-xyz' });

    const projRes = createProject(container, {
      name: 'Availability Project',
      description: 'Testing blocked models',
    });
    if (!projRes.ok) throw new Error('Project failed');
    const projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Protocol failed');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Freeze failed');
    const protocolVersionId = freezeRes.value.id;

    createManualRecord(container, projectId, {
      title: 'Paper title',
      authors: 'Author',
      year: '2026',
      abstract: 'Abstract',
    });

    // Take an API snapshot that only lists gemini-3.8-flash
    container.screening.insertApiModelsSnapshot([
      {
        modelId: 'gemini-3.8-flash',
        name: 'models/gemini-3.8-flash',
        displayName: 'Gemini 3.8 Flash',
        description: 'Test',
        supportedGenerationMethods: ['generateContent'],
        inputTokenLimit: 1048576,
        outputTokenLimit: 65536,
      },
    ]);

    // gemini-3.6-flash is now UNLISTED
    const previewUnlisted = previewStage1Run(container, projectId, {
      protocolVersionId,
      provider: 'GEMINI',
      modelId: 'gemini-3.6-flash',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(previewUnlisted.ok).toBe(false);
    if (!previewUnlisted.ok) {
      expect(previewUnlisted.error).toContain('is no longer listed in the Gemini API');
    }

    const startUnlisted = await startStage1Run(container, projectId, {
      protocolVersionId,
      runKind: 'PILOT',
      provider: 'GEMINI',
      modelId: 'gemini-3.6-flash',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 1.0,
      targetScope: 'ALL_UNSCREENED',
      confirmedEstimate: {
        estimatedCostUsd: 0.05,
        confirmationHash: 'fake-hash',
      },
    });
    expect(startUnlisted.ok).toBe(false);
    if (!startUnlisted.ok) {
      expect(startUnlisted.error).toContain('is no longer listed in the Gemini API');
    }

    container.close();
  });

  it('buildInteractionsRequest omits thinking_level when thinkingMode is "none"', () => {
    const builtNone = buildInteractionsRequest({
      modelId: 'gemini-1.5-flash-test',
      thinkingMode: 'none',
      systemPrompt: 'System',
      userPrompt: 'User',
      temperature: 1.0,
      maxOutputTokens: 1024,
      serviceTier: 'standard',
      responseSchema: { type: 'object' },
    });

    expect(
      (builtNone.wirePayload.generation_config as Record<string, unknown>).thinking_level
    ).toBeUndefined();
    expect(
      (builtNone.wirePayload.generation_config as Record<string, unknown>).thinking_summaries
    ).toBeUndefined();

    const builtLevels = buildInteractionsRequest({
      modelId: 'gemini-3.8-flash',
      thinkingMode: 'levels',
      thinkingLevel: 'LOW',
      systemPrompt: 'System',
      userPrompt: 'User',
      temperature: 1.0,
      maxOutputTokens: 1024,
      serviceTier: 'standard',
      responseSchema: { type: 'object' },
    });

    expect(builtLevels.wirePayload.generation_config.thinking_level).toBe('low');
    expect(builtLevels.wirePayload.generation_config.thinking_summaries).toBe('none');
  });
});
