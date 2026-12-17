import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createProtocolFromStarterTemplate } from '../use-cases/custom-protocol-use-cases';
import { freezeProtocol } from '../use-cases/protocol-use-cases';
import { upsertModelProfile } from '../use-cases/model-profiles-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { recordTrackBBlindCalibration } from '../use-cases/hitl-track-b-use-cases';
import {
  createGroundTruthDataset,
  deleteGroundTruthDataset,
  listGroundTruthDatasets,
  removeGroundTruthItem,
  syncGroundTruthFromHumanDecisions,
  upsertGroundTruthItem,
} from '../use-cases/ground-truth-use-cases';
import {
  addPromptLabCandidate,
  createPromptLabExperiment,
  deletePromptLabExperiment,
  listPromptLabExperiments,
  promotePromptLabCandidateToProtocol,
  type PromptLabUseCaseDeps,
} from '../use-cases/prompt-lab-use-cases';
import {
  evaluatePromptLabCandidate,
  runPromptLabCriticLoop,
} from '../use-cases/prompt-lab-critic-use-cases';
import type { PromptLabModelRunnerPort } from '../ports';

describe('M3 integration — ground truth sync, evaluation, critic auto-loop & promotion', () => {
  it('supports CSV ground truth, Track B human sync, project isolation, bounded critic loop & explicit promotion', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const p1Res = createProject(container, { name: 'M3 Clinical Review', description: 'Biomarkers' });
    const p2Res = createProject(container, { name: 'Isolated Project', description: 'Other' });
    expect(p1Res.ok && p2Res.ok).toBe(true);
    if (!p1Res.ok || !p2Res.ok) return;
    const projectId = p1Res.value.id;
    const otherProjectId = p2Res.value.id;

    const protoRes = createProtocolFromStarterTemplate(container, projectId, {
      templateId: 'pico_clinical',
      domainContext: 'Clinical Biomarkers',
    });
    expect(protoRes.ok).toBe(true);
    if (!protoRes.ok) return;
    const frozenRes = freezeProtocol(container, projectId, protoRes.value.id);
    expect(frozenRes.ok).toBe(true);
    if (!frozenRes.ok) return;

    // Seed a record + Track B calibration decision and sync to ground truth
    const recRes = createManualRecord(container, projectId, {
      title: 'Troponin Biomarker RCT',
      abstract: 'Randomized trial of troponin.',
      authors: 'Lee et al.',
      year: '2025',
    });
    expect(recRes.ok && Boolean(recRes.value.recordId)).toBe(true);
    if (!recRes.ok || !recRes.value.recordId) return;
    const calRes = recordTrackBBlindCalibration(container, {
      projectId,
      protocolVersionId: frozenRes.value.id,
      stage: 1,
      paperId: recRes.value.recordId,
      reviewerId: 'reviewer-1',
      decision: 'INCLUDE',
      rationale: 'Meets clinical PICO criteria',
    });
    expect(calRes.ok).toBe(true);
    const syncRes = syncGroundTruthFromHumanDecisions(container, projectId, { stage: 'STAGE_1' });
    expect(syncRes.ok).toBe(true);
    if (syncRes.ok) {
      expect(syncRes.value.syncedCount).toBe(1);
    }

    // Create CSV ground truth dataset (2 INCLUDE, 2 EXCLUDE) + item upsert/remove + project isolation
    const csvText = [
      'title,abstract,expected_decision,rationale',
      '"Biomarker Cohort Trial","Human prospective study",INCLUDE,"Valid clinical cohort"',
      '"Edge Case Liquid Biopsy","Circulating tumor DNA study",INCLUDE,"Meets inclusion"',
      '"Mouse Preclinical Model","Murine cardiac injury",EXCLUDE,"EC-1 Animal only"',
      '"Editorial Commentary","Opinion piece without data",EXCLUDE,"EC-2 Non-empirical"',
    ].join('\n');
    const dsRes = createGroundTruthDataset(container, projectId, {
      name: 'Stage 1 Gold Benchmark',
      stage: 'STAGE_1',
      csvText,
    });
    expect(dsRes.ok).toBe(true);
    if (!dsRes.ok) return;

    const addItemRes = upsertGroundTruthItem(container, projectId, dsRes.value.id, {
      id: 'extra-1', title: 'Extra Paper', abstract: 'Abs', expectedDecision: 'EXCLUDE',
    });
    expect(addItemRes.ok && addItemRes.value.items.length === 5).toBe(true);
    const remItemRes = removeGroundTruthItem(container, projectId, dsRes.value.id, 'extra-1');
    expect(remItemRes.ok && remItemRes.value.items.length === 4).toBe(true);

    // Project isolation check
    const isolatedList = listGroundTruthDatasets(container, otherProjectId);
    expect(isolatedList.ok && isolatedList.value.length === 0).toBe(true);

    // Configure local model profile
    const profRes = upsertModelProfile(container, {
      label: 'Local Eval 7B',
      provider: 'OLLAMA',
      modelId: 'qwen2.5:7b',
      baseUrl: 'http://127.0.0.1:11434',
    });
    expect(profRes.ok).toBe(true);
    if (!profRes.ok) return;

    // Deterministic fake runner: baseline produces 1 FN on Edge Case; improved prompt fixes it to 100%
    const runner: PromptLabModelRunnerPort = {
      async generateWithProfile(input) {
        const now = Date.now();
        if (input.systemPrompt.includes('Methodological critic') || input.userPrompt.includes('Current systemPrompt:')) {
          return {
            ok: true, status: 'completed', provider: input.profile.provider, modelId: input.profile.modelId,
            responseText: JSON.stringify({
              proposed_system_prompt: `${input.userPrompt.includes('STRICT_V2') ? '' : 'STRICT_V2: Include liquid biopsy and circulating biomarker human studies.'}`,
              proposed_user_prompt: 'Screen this record using its title and abstract:\nTitle: {{title}}\nAuthors: {{authors}}\nYear: {{year}}\nAbstract: {{abstract}}',
              change_summary: 'Clarified inclusion of liquid biopsy / circulating DNA human studies',
            }),
            reasoningTrace: null, strippedReasoningChars: 0, durationMs: 12,
            inputTokens: 50, outputTokens: 30, thinkingTokens: 0, tokensPerSecond: 100, costUsd: 0, isLocal: true,
            errorCode: null, errorMessage: null,
          };
        }
        const isImproved = input.systemPrompt.includes('STRICT_V2');
        const isInc = input.userPrompt.includes('Biomarker Cohort Trial')
          || (isImproved && input.userPrompt.includes('Edge Case Liquid Biopsy'));
        return {
          ok: true, status: 'completed', provider: input.profile.provider, modelId: input.profile.modelId,
          responseText: JSON.stringify({ decision: isInc ? 'INCLUDE' : 'EXCLUDE', rationale: 'Evaluated' }),
          reasoningTrace: null, strippedReasoningChars: 0, durationMs: Date.now() - now + 5,
          inputTokens: 40, outputTokens: 15, thinkingTokens: 0, tokensPerSecond: 100, costUsd: 0, isLocal: true,
          errorCode: null, errorMessage: null,
        };
      },
    };

    const deps: PromptLabUseCaseDeps = { ...container, modelRunner: runner };
    const expRes = createPromptLabExperiment(deps, projectId, {
      name: 'Stage 1 Critic Test',
      stage: 'STAGE_1',
      groundTruthDatasetId: dsRes.value.id,
      protocolVersionId: frozenRes.value.id,
    });
    expect(expRes.ok).toBe(true);
    if (!expRes.ok) return;
    const baseCandId = expRes.value.activeCandidateId;

    const evalBase = await evaluatePromptLabCandidate(deps, projectId, expRes.value.id, {
      candidateId: baseCandId,
      modelProfileId: profRes.value.id,
    });
    expect(evalBase.ok).toBe(true);
    if (evalBase.ok) {
      expect(evalBase.value.candidate.metrics?.recall).toBe(0.5);
      expect(evalBase.value.candidate.metrics?.fn).toBe(1);
    }

    const criticRes = await runPromptLabCriticLoop(deps, projectId, expRes.value.id, {
      baseCandidateId: baseCandId,
      evaluatorProfileId: profRes.value.id,
      config: { maxIterations: 2, targetRecall: 0.95, targetF1: 0.9, targetKappa: 0.8, allowRecallRegression: false },
    });
    expect(criticRes.ok).toBe(true);
    if (!criticRes.ok) return;
    expect(criticRes.value.stoppedReason).toBe('TARGET_THRESHOLDS_REACHED');
    expect(criticRes.value.iterationsRun).toBe(1);
    expect(criticRes.value.createdCandidateIds).toHaveLength(1);

    // HITL invariant: protocol is still FROZEN and unmutated until explicit promotion
    expect(container.protocols.listByProject(projectId)).toHaveLength(1);

    // Explicit promotion creates a DRAFT protocol version with the promoted Stage 1 prompt
    const promoRes = promotePromptLabCandidateToProtocol(deps, projectId, expRes.value.id, {
      candidateId: criticRes.value.bestCandidateId,
      changeNote: 'Promoted after 100% recall validation',
    });
    expect(promoRes.ok).toBe(true);
    if (promoRes.ok) {
      expect(promoRes.value.protocolVersion.status).toBe('DRAFT');
      expect(promoRes.value.protocolVersion.prompts.stage1.systemPrompt).toContain('STRICT_V2');
    }

    // Manual candidate add + experiment/dataset delete coverage
    const manRes = addPromptLabCandidate(deps, projectId, expRes.value.id, {
      label: 'Manual tweak', systemPrompt: 'Custom sys', userPrompt: 'Title: {{title}}',
    });
    expect(manRes.ok).toBe(true);
    expect(listPromptLabExperiments(deps, projectId).ok).toBe(true);
    expect(deletePromptLabExperiment(deps, projectId, expRes.value.id).ok).toBe(true);
    expect(deleteGroundTruthDataset(container, projectId, dsRes.value.id).ok).toBe(true);
  });
});
