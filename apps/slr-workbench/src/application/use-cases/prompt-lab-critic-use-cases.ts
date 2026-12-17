import {
  buildCriticMetaPrompt,
  hasReachedCriticTargets,
  isCandidateImprovement,
  normalizeCriticLoopConfig,
  parseCriticProposalOutput,
  type PromptLabCandidateVersion,
  type PromptLabExperiment,
} from '@/domain/prompt-lab/critic-loop-policy';
import {
  CRITIC_RESPONSE_SCHEMA,
  type GroundTruthSplitMode,
} from '@/domain/prompt-lab/prompt-lab-evaluator';
import { err, ok, type Result } from '@/domain/shared/result';
import { getGroundTruthDataset } from './ground-truth-use-cases';
import { isLocalLlmProvider } from '@/domain/llm/model-profile-policy';
import { getModelProfileById } from './model-profiles-use-cases';
import { runEvaluationPass } from './prompt-lab-eval-runner';
import {
  addPromptLabCandidate,
  loadProjectExperiments,
  nextPromptLabId,
  saveProjectExperiments,
  type PromptLabUseCaseDeps,
} from './prompt-lab-use-cases';

export async function evaluatePromptLabCandidate(
  deps: PromptLabUseCaseDeps,
  projectId: string,
  experimentId: string,
  input: { readonly candidateId: string; readonly modelProfileId: string; readonly maxItems?: number; readonly splitMode?: GroundTruthSplitMode }
): Promise<Result<{ readonly experiment: PromptLabExperiment; readonly candidate: PromptLabCandidateVersion }>> {
  if (!deps.modelRunner) return err('CONFLICT', 'Model runner is not configured in this environment.');
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const profile = getModelProfileById(deps, input.modelProfileId);
  if (!profile) return err('NOT_FOUND', `Model profile not found (id: ${input.modelProfileId}).`);

  const list = loadProjectExperiments(deps, projectId);
  const expIdx = list.findIndex((e) => e.id === experimentId);
  if (expIdx < 0) return err('NOT_FOUND', `Prompt Lab experiment not found (id: ${experimentId}).`);
  const exp = list[expIdx]!;
  const candIdx = exp.candidates.findIndex((c) => c.versionId === input.candidateId);
  if (candIdx < 0) return err('NOT_FOUND', `Candidate version not found (id: ${input.candidateId}).`);
  const dsRes = getGroundTruthDataset(deps, projectId, exp.groundTruthDatasetId);
  if (!dsRes.ok) return dsRes;
  if (dsRes.value.items.length === 0) {
    return err('VALIDATION_ERROR', 'Ground-truth dataset has 0 items. Add or import items before evaluating.');
  }

  const protocol = deps.protocols.findById(projectId, exp.protocolVersionId) ?? deps.protocols.listByProject(projectId)[0] ?? null;
  const evaluated = await runEvaluationPass(deps, dsRes.value, exp.candidates[candIdx]!, profile, protocol, input.maxItems, input.splitMode ?? 'ALL');
  const nowIso = deps.clock.nowIso();
  const nextExp: PromptLabExperiment = {
    ...exp,
    activeCandidateId: evaluated.versionId,
    candidates: exp.candidates.map((c, i) => (i === candIdx ? evaluated : c)),
    updatedAt: nowIso,
  };
  saveProjectExperiments(deps, projectId, list.map((e, i) => (i === expIdx ? nextExp : e)));
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextPromptLabId(deps),
    eventType: 'PROMPT_LAB_CANDIDATE_EVALUATED',
    entityType: 'prompt_lab_experiment',
    entityId: exp.id,
    payloadJson: JSON.stringify({
      candidateId: evaluated.versionId,
      modelProfileId: profile.id,
      f1Score: evaluated.metrics?.f1Score ?? null,
      recall: evaluated.metrics?.recall ?? null,
    }),
    createdAt: nowIso,
  });
  return ok({ experiment: nextExp, candidate: evaluated });
}

export async function runPromptLabCriticLoop(
  deps: PromptLabUseCaseDeps,
  projectId: string,
  experimentId: string,
  input: {
    readonly baseCandidateId: string;
    readonly evaluatorProfileId: string;
    readonly criticProfileId?: string;
    readonly config?: unknown;
    readonly maxItems?: number;
    readonly splitMode?: GroundTruthSplitMode;
  }
): Promise<Result<{
  readonly experiment: PromptLabExperiment;
  readonly iterationsRun: number;
  readonly stoppedReason: 'TARGET_THRESHOLDS_REACHED' | 'ZERO_FAILURES' | 'MAX_ITERATIONS_REACHED' | 'CONSECUTIVE_NON_IMPROVEMENTS' | 'CRITIC_PARSE_ERROR';
  readonly bestCandidateId: string;
  readonly createdCandidateIds: readonly string[];
  readonly iterationLog: ReadonlyArray<{ readonly iteration: number; readonly candidateId: string; readonly summary: string; readonly improved: boolean; readonly reason: string }>;
}>> {
  if (!deps.modelRunner) return err('CONFLICT', 'Model runner is not configured in this environment.');
  const cfgRes = normalizeCriticLoopConfig(input.config);
  if (!cfgRes.ok) return cfgRes;
  const cfg = cfgRes.value;
  const evalProfile = getModelProfileById(deps, input.evaluatorProfileId);
  if (!evalProfile) return err('NOT_FOUND', `Evaluator model profile not found (id: ${input.evaluatorProfileId}).`);
  const criticProfile = input.criticProfileId ? getModelProfileById(deps, input.criticProfileId) : evalProfile;
  if (!criticProfile) return err('NOT_FOUND', `Critic model profile not found (id: ${input.criticProfileId}).`);

  const expRes = listExperimentsCheck(deps, projectId, experimentId);
  if (!expRes.ok) return expRes;
  let currentExp = expRes.value;
  const dsRes = getGroundTruthDataset(deps, projectId, currentExp.groundTruthDatasetId);
  if (!dsRes.ok) return dsRes;
  if (dsRes.value.items.length === 0) return err('VALIDATION_ERROR', 'Ground-truth dataset has 0 items.');

  let bestCandidate = currentExp.candidates.find((c) => c.versionId === input.baseCandidateId);
  if (!bestCandidate) return err('NOT_FOUND', `Base candidate not found (id: ${input.baseCandidateId}).`);
  if (!bestCandidate.metrics) {
    const baseEval = await evaluatePromptLabCandidate(deps, projectId, experimentId, {
      candidateId: bestCandidate.versionId,
      modelProfileId: evalProfile.id,
      maxItems: input.maxItems,
      splitMode: input.splitMode,
    });
    if (!baseEval.ok) return baseEval;
    currentExp = baseEval.value.experiment;
    bestCandidate = baseEval.value.candidate;
  }

  let stoppedReason: 'TARGET_THRESHOLDS_REACHED' | 'ZERO_FAILURES' | 'MAX_ITERATIONS_REACHED' | 'CONSECUTIVE_NON_IMPROVEMENTS' | 'CRITIC_PARSE_ERROR' = 'MAX_ITERATIONS_REACHED';
  let consecutiveNoImprove = 0;
  let iterationsRun = 0;
  const createdCandidateIds: string[] = [];
  const iterationLog: Array<{ readonly iteration: number; readonly candidateId: string; readonly summary: string; readonly improved: boolean; readonly reason: string }> = [];

  for (let iter = 1; iter <= cfg.maxIterations; iter++) {
    const baseMetrics = bestCandidate.metrics!;
    const failures = (bestCandidate.predictions ?? []).filter((p) => !p.matched);
    if (failures.length === 0) { stoppedReason = 'ZERO_FAILURES'; break; }
    if (hasReachedCriticTargets(baseMetrics, cfg)) { stoppedReason = 'TARGET_THRESHOLDS_REACHED'; break; }

    const meta = buildCriticMetaPrompt({
      stage: currentExp.stage,
      currentSystemPrompt: bestCandidate.systemPrompt,
      currentUserPrompt: bestCandidate.userPrompt,
      metrics: baseMetrics,
      failures,
      config: cfg,
    });
    const criticRes = await deps.modelRunner.generateWithProfile({
      profile: criticProfile,
      systemPrompt: meta.systemPrompt,
      userPrompt: meta.userPrompt,
      responseSchema: CRITIC_RESPONSE_SCHEMA,
      recordId: `critic-${experimentId}-iter-${iter}`,
      timeoutMs: isLocalLlmProvider(criticProfile.provider) ? 300_000 : 90_000,
    });
    if (!criticRes.ok) {
      const msg = criticRes.errorMessage || 'Critic model call failed.';
      if (iterationsRun === 0) return err('CONFLICT', msg);
      stoppedReason = 'CRITIC_PARSE_ERROR';
      iterationLog.push({ iteration: iter, candidateId: bestCandidate.versionId, summary: 'Critic request failed', improved: false, reason: msg });
      break;
    }
    const proposalRes = parseCriticProposalOutput(criticRes.responseText, bestCandidate.systemPrompt, bestCandidate.userPrompt);
    if (!proposalRes.ok) {
      stoppedReason = 'CRITIC_PARSE_ERROR';
      iterationLog.push({ iteration: iter, candidateId: bestCandidate.versionId, summary: 'Critic response unparseable', improved: false, reason: proposalRes.error });
      break;
    }

    const addRes = addPromptLabCandidate(deps, projectId, experimentId, {
      label: `Critic Iter ${iter}`,
      systemPrompt: proposalRes.value.proposedSystemPrompt,
      userPrompt: proposalRes.value.proposedUserPrompt,
      parentVersionId: bestCandidate.versionId,
      author: 'CRITIC_PROPOSAL',
      criticSummary: proposalRes.value.changeSummary,
    });
    if (!addRes.ok) return addRes;
    const newCandId = addRes.value.activeCandidateId;
    createdCandidateIds.push(newCandId);

    const evalRes = await evaluatePromptLabCandidate(deps, projectId, experimentId, {
      candidateId: newCandId,
      modelProfileId: evalProfile.id,
      maxItems: input.maxItems,
      splitMode: input.splitMode,
    });
    if (!evalRes.ok) return evalRes;
    currentExp = evalRes.value.experiment;
    const evaluatedCand = evalRes.value.candidate;
    iterationsRun = iter;

    const imp = isCandidateImprovement(baseMetrics, evaluatedCand.metrics!, cfg);
    iterationLog.push({ iteration: iter, candidateId: newCandId, summary: proposalRes.value.changeSummary, improved: imp.improved, reason: imp.reason });

    if (imp.improved) {
      bestCandidate = evaluatedCand;
      consecutiveNoImprove = 0;
      if (hasReachedCriticTargets(evaluatedCand.metrics!, cfg)) { stoppedReason = 'TARGET_THRESHOLDS_REACHED'; break; }
    } else {
      consecutiveNoImprove += 1;
      if (consecutiveNoImprove >= 2) { stoppedReason = 'CONSECUTIVE_NON_IMPROVEMENTS'; break; }
    }
  }

  if (currentExp.activeCandidateId !== bestCandidate.versionId) {
    currentExp = { ...currentExp, activeCandidateId: bestCandidate.versionId, updatedAt: deps.clock.nowIso() };
    const latestList = loadProjectExperiments(deps, projectId);
    saveProjectExperiments(deps, projectId, latestList.map((e) => (e.id === experimentId ? currentExp : e)));
  }
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextPromptLabId(deps),
    eventType: 'PROMPT_LAB_CRITIC_LOOP_COMPLETED',
    entityType: 'prompt_lab_experiment',
    entityId: experimentId,
    payloadJson: JSON.stringify({ iterationsRun, stoppedReason, bestCandidateId: bestCandidate.versionId }),
    createdAt: deps.clock.nowIso(),
  });
  return ok({ experiment: currentExp, iterationsRun, stoppedReason, bestCandidateId: bestCandidate.versionId, createdCandidateIds, iterationLog });
}

function listExperimentsCheck(deps: PromptLabUseCaseDeps, projectId: string, experimentId: string): Result<PromptLabExperiment> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const exp = loadProjectExperiments(deps, projectId).find((e) => e.id === experimentId);
  if (!exp) return err('NOT_FOUND', `Prompt Lab experiment not found (id: ${experimentId}).`);
  return ok(exp);
}
