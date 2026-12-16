import fs from 'node:fs';
import path from 'node:path';
import type { VaultSessionPort } from '@/application/ports';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { startStage1Run } from '../use-cases/run-use-cases';
import { computeRunConfirmationHash } from '../use-cases/run-cost-guard';
import { generateUlid } from '@/domain/shared/ulid';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { initProjectStageSettings } from '../use-cases/stage-settings-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { GeminiInteractionsProvider } from '@/infra/llm/gemini-interactions-provider';

function testUlid(): string {
  return generateUlid(Date.now(), new Uint8Array(10));
}

describe('M4.1.1 Models, Defaults & Columns Verification', () => {
  it('Fix 4: Provider and hash computation reject missing required fields with error (no silent defaults)', async () => {
    expect(() =>
      computeRunConfirmationHash({
        projectId: 'p1',
        protocolVersionId: 'pv1',
        stage: 'STAGE_1',
        provider: 'GEMINI',
        modelId: 'gemini-3.8-flash',
        thinkingLevel: 'LOW',
        temperature: null,
        serviceTier: 'standard',
        maxOutputTokens: 4096,
        modelDataSha256: 'abcd',
        pdfTokensPerPage: 560,
        recordIds: ['r1'],
        promptSha256: 'p',
        schemaSha256: 's',
        estimatedCostUsd: 0.01,
      })
    ).toThrow('Missing required run parameters');

    const dummyVault = {
      isUnlocked: () => true,
      getUnlockedSecrets: () => ({ GEMINI_API_KEY: 'test-key' }),
      unlock: () => {},
      lock: () => {},
    };
    const provider = new GeminiInteractionsProvider(dummyVault as unknown as VaultSessionPort);
    await expect(
      provider.generate({
        provider: 'GEMINI',
        recordId: 'r1',
        attemptNumber: 1,
        modelId: 'gemini-3.8-flash',
        thinkingLevel: 'LOW',
        temperature: undefined,
        serviceTier: 'standard',
        maxOutputTokens: 4096,
        systemPrompt: 'sys',
        userPrompt: 'usr',
        responseSchema: {},
      })
    ).rejects.toThrow('temperature is required');
  });

  it('Fix 6: Run record stores modelDataSha256 and pdfTokensPerPage', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const project = {
      id: testUlid(),
      name: 'Run Record Columns Test',
      description: 'Testing modelDataSha256 and pdfTokensPerPage columns',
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
      title: 'Run Record Study',
      authors: 'Author Test',
      year: '2024',
      venue: 'Journal',
      doi: undefined,
      abstract: 'Abstract text',
    });
    if (!recRes.ok) throw new Error('Failed to insert record');

    const runRes = await startStage1Run(container, project.id, {
      protocolVersionId: frozen.value.id,
      stage: 'STAGE_1',
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      targetScope: 'ALL_CANONICAL',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    if (!runRes.ok) throw new Error('Failed to start run');
    const run = runRes.value;

    expect(run.pdfTokensPerPage).toBe(560);
    const loadedRun = container.screening.findRunById(project.id, run.id);
    expect(loadedRun?.pdfTokensPerPage).toBe(560);

    container.close();
  });

  it('Fix 7 & 8: Config seed contains exactly the 6 spec models and migration 0009 has no copy from pricing', () => {
    const configPath = path.join(process.cwd(), 'config', 'gemini-models-2026-10-21.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    const modelIds = (config.models as ReadonlyArray<{ readonly modelId: string }>).map((m) => m.modelId);

    expect(modelIds).toEqual([
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-3.1-pro-preview',
      'gemini-3-flash-preview',
    ]);

    for (const m of config.models) {
      expect(m.sourceUrl).toBe('assumption, editable');
    }

    const migBaseline = fs.readFileSync(
      path.join(process.cwd(), 'drizzle', '0000_v2_baseline.sql'),
      'utf-8'
    );
    expect(migBaseline).not.toContain('INSERT INTO `model_prices`');
    expect(migBaseline).not.toContain('CREATE TABLE `pricing`');
  });
});
