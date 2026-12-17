import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '@/application/use-cases/project-use-cases';
import {
  freezeProtocol,
  seedProtocolFromDocs,
} from '@/application/use-cases/protocol-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import {
  deleteModelProfile,
  listModelProfiles,
  upsertModelProfile,
} from '@/application/use-cases/model-profiles-use-cases';
import { updateProjectStageSettings } from '@/application/use-cases/stage-settings-use-cases';
import { previewStage1Run, startStage1Run } from '@/application/use-cases/run-use-cases';
import { getSystemStatus } from '@/application/use-cases/system-use-cases';
import { saveVaultSecret, setVaultPassword } from '@/application/use-cases/vault-use-cases';
import { WorkerRunProcessor } from '@/worker/run-processor';

describe('M1 — Multi-Vendor & Local-First Model Hub End-to-End', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const validStage1Json = JSON.stringify({
      criteria: {
        EC1: { reasoning: 'Peer-reviewed study.', status: 'NOT_VIOLATED', quote: '' },
        EC2: { reasoning: 'Full paper available.', status: 'NOT_VIOLATED', quote: '' },
        EC3: { reasoning: 'Covers digital twins.', status: 'NOT_VIOLATED', quote: '' },
      },
      twin_label: 'DT_SELF',
      abstract_missing: false,
      confidence: 'HIGH',
    });

    server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            models: [{ name: 'qwen3:8b', size: 5_000_000_000 }],
          })
        );
        return;
      }
      if (req.method === 'GET' && req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [{ id: 'llama-3.1-8b-local', owned_by: 'llama-server' }],
          })
        );
        return;
      }
      if (req.method === 'POST' && req.url === '/api/chat') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          const parsed = JSON.parse(body) as { format?: unknown; stream?: boolean };
          const text = parsed.format
            ? `<think>Checking criteria step by step</think>\n${validStage1Json}`
            : '<think>Warming up</think>\nReady for systematic literature review screening.';
          if (parsed.stream === false) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                message: { role: 'assistant', content: text },
                done: true,
                done_reason: 'stop',
                prompt_eval_count: 120,
                eval_count: 45,
              })
            );
            return;
          }
          const ndjson =
            JSON.stringify({
              message: { role: 'assistant', content: text },
              done: false,
            }) +
            '\n' +
            JSON.stringify({
              message: { role: 'assistant', content: '' },
              done: true,
              done_reason: 'stop',
              prompt_eval_count: 120,
              eval_count: 45,
            }) +
            '\n';
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
          res.end(ndjson);
        });
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/chat/completions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: validStage1Json,
                  reasoning_content: 'Evaluated EC1-EC3.',
                },
              },
            ],
            usage: { prompt_tokens: 110, completion_tokens: 40 },
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('discovers, pings, assigns, and runs a local Ollama model with zero Gemini key', async () => {
    const container = await createContainer({ dbPath: ':memory:', isWorker: true });
    const deps = { ...container, allowMockProvider: false };

    const ollamaSave = upsertModelProfile(deps, {
      label: 'Local Ollama Qwen',
      provider: 'OLLAMA',
      localFlavor: 'ollama',
      baseUrl,
      modelId: 'qwen3:8b',
      contextWindowTokens: 16384,
      maxOutputTokens: 4096,
      temperature: 0,
    });
    expect(ollamaSave.ok).toBe(true);
    if (!ollamaSave.ok) return;

    const openaiSave = upsertModelProfile(deps, {
      label: 'Local llama-server',
      provider: 'LOCAL_OPENAI',
      localFlavor: 'llama_server',
      baseUrl,
      modelId: 'llama-3.1-8b-local',
    });
    expect(openaiSave.ok).toBe(true);
    expect(listModelProfiles(deps)).toHaveLength(2);

    const discoveredOllama = await container.modelRouter.discoverModels({
      provider: 'OLLAMA',
      baseUrl,
    });
    expect(discoveredOllama.ok).toBe(true);
    if (discoveredOllama.ok) {
      expect(discoveredOllama.value[0]?.modelId).toBe('qwen3:8b');
    }

    const discoveredOpenAi = await container.modelRouter.discoverModels({
      provider: 'LOCAL_OPENAI',
      baseUrl,
    });
    expect(discoveredOpenAi.ok).toBe(true);
    if (discoveredOpenAi.ok) {
      expect(discoveredOpenAi.value[0]?.modelId).toBe('llama-3.1-8b-local');
    }

    const pingRes = await container.modelRouter.testModelProfile({
      profile: ollamaSave.value,
      samplePrompt: 'Confirm readiness.',
    });
    expect(pingRes.ok).toBe(true);
    expect(pingRes.costUsd).toBe(0);
    expect(pingRes.isLocal).toBe(true);
    expect(pingRes.strippedReasoningChars).toBeGreaterThan(0);
    expect(pingRes.responseText).toContain('Ready for systematic literature review');

    const proj = createProject(deps, { name: 'Local Model Review' });
    if (!proj.ok) throw new Error('project create failed');
    const projectId = proj.value.id;

    const seed = seedProtocolFromDocs(deps, projectId);
    if (!seed.ok) throw new Error('seed failed');
    const freeze = freezeProtocol(deps, projectId, seed.value.id);
    if (!freeze.ok) throw new Error('freeze failed');

    const rec = createManualRecord(deps, projectId, {
      title: 'Local Digital Twin Evaluation',
      abstract: 'Empirical study of an operational digital twin.',
    });
    if (!rec.ok) throw new Error('record failed');

    const stageRes = updateProjectStageSettings(deps, projectId, 'STAGE_1', {
      modelId: 'qwen3:8b',
      serviceTier: 'standard',
      thinkingLevel: 'LOW',
      maxOutputTokens: 4096,
      provider: 'OLLAMA',
      modelProfileId: ollamaSave.value.id,
    });
    expect(stageRes.ok).toBe(true);

    const preview = previewStage1Run(deps, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: freeze.value.id,
      provider: 'OLLAMA',
      modelId: 'qwen3:8b',
      modelProfileId: ollamaSave.value.id,
      thinkingLevel: 'LOW',
      targetScope: 'ALL_UNSCREENED',
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.value.estimatedCostUsd).toBe(0);

    const runStart = await startStage1Run(deps, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: freeze.value.id,
      runKind: 'PILOT',
      provider: 'OLLAMA',
      modelId: 'qwen3:8b',
      modelProfileId: ollamaSave.value.id,
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(runStart.ok).toBe(true);
    if (!runStart.ok) return;

    const processor = new WorkerRunProcessor();
    await processor.processActiveRunsStep(container);
    await new Promise((r) => setTimeout(r, 150));

    const completedRun = container.screening.findRunById(projectId, runStart.value.id);
    const failedJobs = container.screening.listJobsByRun(projectId, runStart.value.id);
    expect(failedJobs[0]?.lastError).toBeNull();
    expect(completedRun?.status).toBe('COMPLETED');
    expect(completedRun?.spentUsd).toBe(0);
    expect(completedRun?.completedJobs).toBe(1);

    const calls = container.screening.listLlmCallsByRun(projectId, runStart.value.id);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.provider).toBe('OLLAMA');
    expect(calls[0]?.costUsd).toBe(0);

    const results = container.screening.listStageResultsByRun(projectId, runStart.value.id);
    expect(results).toHaveLength(1);
    expect(results[0]?.decision).toBe('INCLUDE');

    // Multi-vendor vault unlocks and persists non-Gemini keys cleanly
    setVaultPassword(deps, { newPassword: 'researcher-password' });
    saveVaultSecret(deps, { key: 'OPENAI_API_KEY', value: 'sk-test-openai-1234' });
    const sys = getSystemStatus(deps);
    expect(sys.vault.unlocked).toBe(true);
    expect(sys.vault.secrets.OPENAI_API_KEY?.configured).toBe(true);
    expect(sys.vault.secrets.GEMINI_API_KEY.configured).toBe(false);

    if (openaiSave.ok) {
      const del = deleteModelProfile(deps, openaiSave.value.id);
      expect(del.ok).toBe(true);
      expect(listModelProfiles(deps)).toHaveLength(1);
    }

    container.close();
  });
});
