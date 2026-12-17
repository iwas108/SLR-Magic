import type { GroundTruthStage } from '@/domain/prompt-lab/ground-truth-types';
import type {
  PromptLabCandidateVersion,
  PromptLabExperiment,
} from '@/domain/prompt-lab/critic-loop-policy';
import type { SemverBumpKind } from '@/domain/protocol/protocol-lifecycle';
import type { ProtocolPrompts, ProtocolVersion } from '@/domain/protocol/protocol-version';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  HitlDecisionRepositoryPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  PromptLabModelRunnerPort,
  ProtocolRepositoryPort,
  ProtocolSeedLoaderPort,
  ScreeningRepositoryPort,
} from '../ports';
import { getGroundTruthDataset } from './ground-truth-use-cases';
import type { ProtocolVersionDto } from './protocol-dto';
import { createDraftFromParent, updateProtocolDraft } from './protocol-use-cases';

export function promptLabStorageKey(projectId: string): string {
  return `project.${projectId}.prompt_lab_experiments.v2`;
}

export interface PromptLabUseCaseDeps {
  readonly appSettings: AppSettingsRepositoryPort;
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly hitlDecisions: HitlDecisionRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly clock: ClockPort;
  readonly protocolSeedLoader: ProtocolSeedLoaderPort;
  readonly modelRunner?: PromptLabModelRunnerPort;
  readonly allowMockProvider?: boolean;
}

export function loadProjectExperiments(
  deps: Pick<PromptLabUseCaseDeps, 'appSettings'>,
  projectId: string
): PromptLabExperiment[] {
  const raw = deps.appSettings.get<unknown>(promptLabStorageKey(projectId));
  return Array.isArray(raw) ? (raw as PromptLabExperiment[]) : [];
}

export function saveProjectExperiments(
  deps: Pick<PromptLabUseCaseDeps, 'appSettings' | 'clock'>,
  projectId: string,
  experiments: readonly PromptLabExperiment[]
): void {
  deps.appSettings.set(promptLabStorageKey(projectId), experiments, deps.clock.nowIso());
}

export function nextPromptLabId(deps: Pick<PromptLabUseCaseDeps, 'clock'>): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

function getStagePrompts(
  protocol: ProtocolVersion,
  stage: GroundTruthStage
): { readonly systemPrompt: string; readonly userPrompt: string } {
  switch (stage) {
    case 'STAGE_1':
      return { systemPrompt: protocol.prompts.stage1.systemPrompt, userPrompt: protocol.prompts.stage1.userPrompt };
    case 'STAGE_2':
      return { systemPrompt: protocol.prompts.stage2.systemPrompt, userPrompt: protocol.prompts.stage2.userPrompt };
    case 'STAGE_3':
      return { systemPrompt: protocol.prompts.stage3.systemPrompt, userPrompt: protocol.prompts.stage3.userPrompt };
    case 'STAGE_4':
      return {
        systemPrompt: protocol.prompts.stage4.systemPrompt,
        userPrompt: protocol.prompts.stage4.userPrompt,
      };
  }
}

export function listPromptLabExperiments(
  deps: Pick<PromptLabUseCaseDeps, 'appSettings' | 'projects'>,
  projectId: string
): Result<PromptLabExperiment[]> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  return ok(loadProjectExperiments(deps, projectId));
}

export function createPromptLabExperiment(
  deps: Pick<PromptLabUseCaseDeps, 'appSettings' | 'projects' | 'protocols' | 'auditEvents' | 'clock'>,
  projectId: string,
  input: {
    readonly name: string;
    readonly stage: GroundTruthStage;
    readonly groundTruthDatasetId: string;
    readonly protocolVersionId?: string;
  }
): Result<PromptLabExperiment> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  if (!input.name.trim()) return err('VALIDATION_ERROR', 'Experiment name is required.');
  const dsRes = getGroundTruthDataset(deps, projectId, input.groundTruthDatasetId);
  if (!dsRes.ok) return dsRes;
  const versions = deps.protocols.listByProject(projectId);
  const protocol = input.protocolVersionId
    ? versions.find((v) => v.id === input.protocolVersionId)
    : (versions.find((v) => v.status === 'DRAFT') ?? versions.find((v) => v.status === 'FROZEN') ?? versions[0]);
  if (!protocol) return err('NOT_FOUND', 'No protocol version exists in this project yet.');

  const stagePrompts = getStagePrompts(protocol, input.stage);
  const nowIso = deps.clock.nowIso();
  const candidateId = nextPromptLabId(deps);
  const baseline: PromptLabCandidateVersion = {
    versionId: candidateId,
    versionNumber: 1,
    label: `Baseline (v${protocol.semver})`,
    author: 'HUMAN',
    systemPrompt: stagePrompts.systemPrompt,
    userPrompt: stagePrompts.userPrompt,
    parentVersionId: null,
    modelProfileId: null,
    metrics: null,
    predictions: [],
    promotedToProtocolVersionId: null,
    createdAt: nowIso,
  };
  const exp: PromptLabExperiment = {
    id: nextPromptLabId(deps),
    projectId,
    name: input.name.trim(),
    stage: input.stage,
    groundTruthDatasetId: dsRes.value.id,
    protocolVersionId: protocol.id,
    activeCandidateId: candidateId,
    candidates: [baseline],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const list = loadProjectExperiments(deps, projectId);
  saveProjectExperiments(deps, projectId, [exp, ...list]);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextPromptLabId(deps),
    eventType: 'PROMPT_LAB_EXPERIMENT_CREATED',
    entityType: 'prompt_lab_experiment',
    entityId: exp.id,
    payloadJson: JSON.stringify({ name: exp.name, stage: exp.stage, datasetId: exp.groundTruthDatasetId }),
    createdAt: nowIso,
  });
  return ok(exp);
}

export function addPromptLabCandidate(
  deps: Pick<PromptLabUseCaseDeps, 'appSettings' | 'projects' | 'clock'>,
  projectId: string,
  experimentId: string,
  input: {
    readonly label: string;
    readonly systemPrompt: string;
    readonly userPrompt: string;
    readonly parentVersionId?: string | null;
    readonly author?: 'HUMAN' | 'CRITIC_PROPOSAL';
    readonly criticSummary?: string;
  }
): Result<PromptLabExperiment> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  if (!input.systemPrompt.trim() || !input.userPrompt.trim()) {
    return err('VALIDATION_ERROR', 'Both systemPrompt and userPrompt are required.');
  }
  const list = loadProjectExperiments(deps, projectId);
  const idx = list.findIndex((e) => e.id === experimentId);
  if (idx < 0) return err('NOT_FOUND', `Prompt Lab experiment not found (id: ${experimentId}).`);
  const exp = list[idx]!;
  const maxVer = exp.candidates.reduce((m, c) => Math.max(m, c.versionNumber), 0);
  const nowIso = deps.clock.nowIso();
  const candidate: PromptLabCandidateVersion = {
    versionId: nextPromptLabId(deps),
    versionNumber: maxVer + 1,
    label: input.label.trim() || `Revision v${maxVer + 1}`,
    author: input.author ?? 'HUMAN',
    systemPrompt: input.systemPrompt,
    userPrompt: input.userPrompt,
    criticSummary: input.criticSummary,
    parentVersionId: input.parentVersionId ?? exp.activeCandidateId,
    modelProfileId: null,
    metrics: null,
    predictions: [],
    promotedToProtocolVersionId: null,
    createdAt: nowIso,
  };
  const updated: PromptLabExperiment = {
    ...exp,
    activeCandidateId: candidate.versionId,
    candidates: [...exp.candidates, candidate],
    updatedAt: nowIso,
  };
  saveProjectExperiments(deps, projectId, list.map((e, i) => (i === idx ? updated : e)));
  return ok(updated);
}

export function deletePromptLabExperiment(
  deps: Pick<PromptLabUseCaseDeps, 'appSettings' | 'projects' | 'clock'>,
  projectId: string,
  experimentId: string
): Result<{ readonly deletedId: string }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const list = loadProjectExperiments(deps, projectId);
  if (!list.some((e) => e.id === experimentId)) {
    return err('NOT_FOUND', `Prompt Lab experiment not found (id: ${experimentId}).`);
  }
  saveProjectExperiments(deps, projectId, list.filter((e) => e.id !== experimentId));
  return ok({ deletedId: experimentId });
}

export function promotePromptLabCandidateToProtocol(
  deps: PromptLabUseCaseDeps,
  projectId: string,
  experimentId: string,
  input: {
    readonly candidateId: string;
    readonly changeNote?: string;
    readonly bumpKind?: SemverBumpKind;
  }
): Result<{ readonly protocolVersion: ProtocolVersionDto; readonly experiment: PromptLabExperiment }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const list = loadProjectExperiments(deps, projectId);
  const expIdx = list.findIndex((e) => e.id === experimentId);
  if (expIdx < 0) return err('NOT_FOUND', `Prompt Lab experiment not found (id: ${experimentId}).`);
  const exp = list[expIdx]!;
  const candidate = exp.candidates.find((c) => c.versionId === input.candidateId);
  if (!candidate) return err('NOT_FOUND', `Candidate version not found (id: ${input.candidateId}).`);
  if (exp.stage === 'STAGE_4' && !candidate.systemPrompt.includes('{{codebook_rendered}}')) {
    return err('VALIDATION_ERROR', 'Stage 4 system prompt must preserve {{codebook_rendered}} before promoting to protocol.');
  }

  const versions = deps.protocols.listByProject(projectId);
  let draft = versions.find((v) => v.status === 'DRAFT');
  if (!draft) {
    const parent = versions.find((v) => v.id === exp.protocolVersionId && v.status === 'FROZEN')
      ?? versions.find((v) => v.status === 'FROZEN')
      ?? versions[0];
    if (!parent) return err('NOT_FOUND', 'No protocol version available to promote into.');
    const draftRes = createDraftFromParent(deps, projectId, parent.id, {
      bumpKind: input.bumpKind ?? 'minor',
      changeNote: input.changeNote?.trim() || `Promoted Prompt Lab candidate ${candidate.label}`,
    });
    if (!draftRes.ok) return draftRes;
    draft = deps.protocols.findById(projectId, draftRes.value.id) ?? undefined;
    if (!draft) return err('NOT_FOUND', 'Failed to resolve newly created protocol draft.');
  }

  const stageKey = exp.stage === 'STAGE_1' ? 'stage1' : exp.stage === 'STAGE_2' ? 'stage2' : exp.stage === 'STAGE_3' ? 'stage3' : 'stage4';
  const nextPrompts: ProtocolPrompts = {
    ...draft.prompts,
    [stageKey]: { systemPrompt: candidate.systemPrompt, userPrompt: candidate.userPrompt },
  };
  const updatedRes = updateProtocolDraft(deps, projectId, draft.id, {
    prompts: nextPrompts,
    changeNote: input.changeNote?.trim() || `Promoted Prompt Lab ${candidate.label} for ${exp.stage}`,
  });
  if (!updatedRes.ok) return updatedRes;

  const nowIso = deps.clock.nowIso();
  const nextExp: PromptLabExperiment = {
    ...exp,
    activeCandidateId: candidate.versionId,
    candidates: exp.candidates.map((c) => (
      c.versionId === candidate.versionId ? { ...c, promotedToProtocolVersionId: updatedRes.value.id } : c
    )),
    updatedAt: nowIso,
  };
  saveProjectExperiments(deps, projectId, list.map((e, i) => (i === expIdx ? nextExp : e)));
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextPromptLabId(deps),
    eventType: 'PROMPT_LAB_CANDIDATE_PROMOTED',
    entityType: 'prompt_lab_experiment',
    entityId: exp.id,
    payloadJson: JSON.stringify({ candidateId: candidate.versionId, protocolVersionId: updatedRes.value.id, stage: exp.stage }),
    createdAt: nowIso,
  });
  return ok({ protocolVersion: updatedRes.value, experiment: nextExp });
}
