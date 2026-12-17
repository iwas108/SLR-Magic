import { describe, expect, it, vi } from 'vitest';
import type { ModelProfile } from '@slr-magic/contracts';
import { createProtocolFromStarterTemplate } from '@/application/use-cases/custom-protocol-use-cases';
import { createGroundTruthDataset, syncGroundTruthFromHumanDecisions } from '@/application/use-cases/ground-truth-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { upsertModelProfile } from '@/application/use-cases/model-profiles-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { evaluatePromptLabCandidate, runPromptLabCriticLoop } from '@/application/use-cases/prompt-lab-critic-use-cases';
import { createPromptLabExperiment, promotePromptLabCandidateToProtocol } from '@/application/use-cases/prompt-lab-use-cases';
import { freezeProtocol } from '@/application/use-cases/protocol-use-cases';
import { createContainer } from '@/infra/container';
import { ModelProviderRouter } from '@/infra/llm/model-provider-router';

function makeMockOllamaProfile(id: string): ModelProfile {
  return {
    id, label: 'Mock Local', provider: 'OLLAMA', localFlavor: 'ollama', baseUrl: 'http://127.0.0.1:11434',
    modelId: 'qwen3:8b', peerClass: 'ollama:qwen3', contextWindowTokens: 8192, maxOutputTokens: 1024,
    temperature: 0, supportsVision: false, inputUsdPerMtok: 0, outputUsdPerMtok: 0,
  };
}

describe('Stage 3 Models, Providers, Ground Truth & Prompt Lab Hardening', () => {
  it('never leaks CUSTOM_OPENAI_API_KEY to unauthenticated LOCAL_OPENAI endpoints and forwards responseSchema in testModelProfile', async () => {
    const seenHeaders: Array<HeadersInit | undefined> = [];
    const seenBodies: string[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      seenHeaders.push(init?.headers);
      if (typeof init?.body === 'string') seenBodies.push(init.body);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"decision":"INCLUDE","confidence":0.9,"rationale":"OK"}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 12 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const vaultSession = {
      isUnlocked: () => true,
      getUnlockedSecrets: () => ({ CUSTOM_OPENAI_API_KEY: 'secret-should-not-leak' }),
      getSessionPassword: () => null,
      setUnlocked: () => undefined,
      clear: () => undefined,
      unlock: async () => true,
      lock: () => undefined,
      getStatus: () => ({ unlocked: true, configuredKeys: ['CUSTOM_OPENAI_API_KEY' as const] }),
    };
    const router = new ModelProviderRouter(vaultSession, undefined, mockFetch);
    const localProfile: ModelProfile = {
      id: 'local-1',
      label: 'Local llama-server',
      provider: 'LOCAL_OPENAI',
      localFlavor: 'llama_server',
      baseUrl: 'http://127.0.0.1:8080/v1',
      modelId: 'qwen3-8b',
      peerClass: 'local:qwen3',
      contextWindowTokens: 8192,
      maxOutputTokens: 1024,
      temperature: 0,
      supportsVision: false,
      inputUsdPerMtok: 0,
      outputUsdPerMtok: 0,
    };

    await router.discoverModels({ provider: 'LOCAL_OPENAI', baseUrl: 'http://127.0.0.1:8080/v1' });
    const headerRecord = seenHeaders[0] as Record<string, string> | undefined;
    expect(headerRecord?.Authorization).toBeUndefined();

    const testRes = await router.testModelProfile({
      profile: localProfile,
      samplePrompt: 'Return JSON',
      responseSchema: { type: 'object', properties: { decision: { type: 'string' } }, required: ['decision'] },
    });
    expect(testRes.ok).toBe(true);
    expect(seenBodies[0]).toContain('json_schema');
  });

  it('preserves {{codebook_rendered}} in Stage 4 Prompt Lab candidates, expands it at eval time, and promotes cleanly', async () => {
    const c = await createContainer({ dbPath: ':memory:' });
    const pRes = createProject(c, { name: 'Stage 4 Prompt Lab', description: 'Clinical AI' });
    expect(pRes).toMatchObject({ ok: true });
    if (!pRes.ok) return;
    const projectId = pRes.value.id;

    const pvRes = createProtocolFromStarterTemplate(c, projectId, { templateId: 'pico_clinical' });
    expect(pvRes.ok).toBe(true);
    if (!pvRes.ok) return;
    const fzRes = freezeProtocol(c, projectId, pvRes.value.id);
    expect(fzRes.ok).toBe(true);

    const dsRes = createGroundTruthDataset(c, projectId, {
      name: 'S4 GT',
      stage: 'STAGE_4',
      items: [{ id: 'gt-1', title: 'Paper 1', abstract: 'Clinical study', expectedDecision: 'INCLUDE' }],
    });
    expect(dsRes.ok).toBe(true);
    if (!dsRes.ok) return;

    const expRes = createPromptLabExperiment(c, projectId, {
      name: 'S4 Exp',
      stage: 'STAGE_4',
      groundTruthDatasetId: dsRes.value.id,
    });
    expect(expRes.ok).toBe(true);
    if (!expRes.ok) return;
    const baseCand = expRes.value.candidates[0]!;
    expect(baseCand.systemPrompt).toContain('{{codebook_rendered}}');

    const mpRes = upsertModelProfile(c, makeMockOllamaProfile('mp-1'));
    expect(mpRes.ok).toBe(true);
    if (!mpRes.ok) return;

    const capturedSystemPrompts: string[] = [];
    const mockRunner = {
      generateWithProfile: vi.fn(async (req: { systemPrompt: string }) => {
        capturedSystemPrompts.push(req.systemPrompt);
        return {
          ok: true,
          status: 'completed' as const,
          provider: 'OLLAMA' as const,
          modelId: 'qwen3:8b',
          responseText: JSON.stringify({ extracted_fields: { study: 'RCT' }, rationale: 'OK' }),
          reasoningTrace: null,
          strippedReasoningChars: 0,
          durationMs: 12,
          inputTokens: 10,
          outputTokens: 10,
          thinkingTokens: 0,
          tokensPerSecond: 100,
          costUsd: 0,
          isLocal: true,
          errorCode: null,
          errorMessage: null,
        };
      }),
    };

    const evalRes = await evaluatePromptLabCandidate(
      { ...c, modelRunner: mockRunner },
      projectId,
      expRes.value.id,
      { candidateId: baseCand.versionId, modelProfileId: mpRes.value.id, splitMode: 'ALL' }
    );
    expect(evalRes.ok).toBe(true);
    expect(capturedSystemPrompts[0]).not.toContain('{{codebook_rendered}}');

    const promoteRes = promotePromptLabCandidateToProtocol(c, projectId, expRes.value.id, {
      candidateId: baseCand.versionId,
      bumpKind: 'minor',
    });
    expect(promoteRes.ok).toBe(true);
  });

  it('propagates Critic model errors on iteration 1 and prioritizes hd_consensus_* in GT sync', async () => {
    const c = await createContainer({ dbPath: ':memory:' });
    const pRes = createProject(c, { name: 'GT Priority', description: 'Medicine' });
    expect(pRes.ok).toBe(true);
    if (!pRes.ok) return;
    const projectId = pRes.value.id;

    const pvRes = createProtocolFromStarterTemplate(c, projectId, { templateId: 'pico_clinical' });
    expect(pvRes.ok).toBe(true);
    if (!pvRes.ok) return;
    const fzRes = freezeProtocol(c, projectId, pvRes.value.id);
    expect(fzRes.ok).toBe(true);

    const recRes = createManualRecord(c, projectId, {
      title: 'Consensus Paper',
      abstract: 'Test abstract',
      authors: 'Doe',
      year: '2025',
      doi: '10.1000/test',
    });
    expect(recRes.ok && Boolean(recRes.value.recordId)).toBe(true);
    if (!recRes.ok || !recRes.value.recordId) return;
    const recId = recRes.value.recordId;

    c.hitlDecisions.upsertDecision(projectId, {
      id: 'hd_rater_1',
      projectId,
      paperId: recId,
      protocolVersionId: pvRes.value.id,
      stage: 1,
      track: 'TRACK_A_BLIND',
      reviewerId: 'reviewer-a',
      decision: 'EXCLUDE',
      rationale: 'Individual guess',
      extracted: {},
      quality: {},
      verifiedQuotes: [],
      provenanceBadge: 'HUMAN_VERIFIED',
      signedAt: c.clock.nowIso(),
    });
    c.hitlDecisions.upsertDecision(projectId, {
      id: 'hd_consensus_1',
      projectId,
      paperId: recId,
      protocolVersionId: pvRes.value.id,
      stage: 1,
      track: 'TRACK_A_BLIND',
      reviewerId: 'hd_consensus_mod',
      decision: 'INCLUDE',
      rationale: 'Consensus winner',
      extracted: {},
      quality: {},
      verifiedQuotes: [],
      provenanceBadge: 'HUMAN_VERIFIED',
      signedAt: c.clock.nowIso(),
    });

    const syncRes = syncGroundTruthFromHumanDecisions(c, projectId, { stage: 'STAGE_1' });
    expect(syncRes.ok).toBe(true);
    if (!syncRes.ok) return;
    expect(syncRes.value.dataset.items[0]?.expectedDecision).toBe('INCLUDE');
    expect(syncRes.value.dataset.items[0]?.rationale).toBe('Consensus winner');

    const expRes = createPromptLabExperiment(c, projectId, {
      name: 'Critic Error Exp',
      stage: 'STAGE_1',
      groundTruthDatasetId: syncRes.value.dataset.id,
    });
    expect(expRes.ok).toBe(true);
    if (!expRes.ok) return;

    const mpRes = upsertModelProfile(c, makeMockOllamaProfile('mp-err'));
    expect(mpRes.ok).toBe(true);
    if (!mpRes.ok) return;

    let calls = 0;
    const failingCriticRunner = {
      generateWithProfile: vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return {
            ok: true,
            status: 'completed' as const,
            provider: 'OLLAMA' as const,
            modelId: 'qwen3:8b',
            responseText: JSON.stringify({ decision: 'EXCLUDE', rationale: 'Wrong' }),
            reasoningTrace: null,
            strippedReasoningChars: 0,
            durationMs: 10,
            inputTokens: 10,
            outputTokens: 10,
            thinkingTokens: 0,
            tokensPerSecond: 100,
            costUsd: 0,
            isLocal: true,
            errorCode: null,
            errorMessage: null,
          };
        }
        return {
          ok: false,
          status: 'error' as const,
          provider: 'OLLAMA' as const,
          modelId: 'qwen3:8b',
          responseText: '',
          reasoningTrace: null,
          strippedReasoningChars: 0,
          durationMs: 10,
          inputTokens: 0,
          outputTokens: 0,
          thinkingTokens: 0,
          tokensPerSecond: 0,
          costUsd: 0,
          isLocal: true,
          errorCode: 'NETWORK_ERROR',
          errorMessage: 'Critic connection refused',
        };
      }),
    };

    const criticRes = await runPromptLabCriticLoop(
      { ...c, modelRunner: failingCriticRunner },
      projectId,
      expRes.value.id,
      {
        baseCandidateId: expRes.value.candidates[0]!.versionId,
        evaluatorProfileId: mpRes.value.id,
      }
    );
    expect(criticRes.ok).toBe(false);
    if (!criticRes.ok) expect(criticRes.error).toContain('Critic connection refused');
  });
});
