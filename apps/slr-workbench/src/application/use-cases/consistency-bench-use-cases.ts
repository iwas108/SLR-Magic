import type { ModelProfile } from '@slr-magic/contracts';
import {
  scoreInterModelMatrix,
  scoreIntraModelStability,
  type BenchSourceKind,
  type ConsistencyBenchRun,
  type ConsistencyVote,
} from '@/domain/consistency/consistency-bench';
import type { GroundTruthBinaryLabel, GroundTruthStage } from '@/domain/prompt-lab/ground-truth-types';
import { parseModelDecisionOutput } from '@/domain/prompt-lab/prompt-lab-evaluator';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { renderStage4SystemPrompt } from '@/domain/protocol/codebook-renderer';
import type { ProtocolVersion } from '@/domain/protocol/protocol-version';
import { renderStage1UserPrompt, renderStage2Or3UserPrompt } from '@/domain/screening/prompt-and-cost';
import { assertSamePeerClass } from '@/domain/validation/model-consistency';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  FulltextRepositoryPort,
  LlmProposalRepositoryPort,
  ModelConsistencyRepositoryPort,
  ProjectRepositoryPort,
  PromptLabModelRunnerPort,
  ProtocolRepositoryPort,
} from '../ports';
import { loadProjectEdgeCases } from './edge-case-use-cases';
import { getGroundTruthDataset, listGroundTruthDatasets } from './ground-truth-use-cases';
import { isLocalLlmProvider } from '@/domain/llm/model-profile-policy';
import { getModelProfileById } from './model-profiles-use-cases';

export function consistencyBenchStorageKey(projectId: string): string {
  return `project.${projectId}.consistency_bench_runs.v2`;
}

export interface ConsistencyBenchDeps {
  readonly appSettings: AppSettingsRepositoryPort;
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly clock: ClockPort;
  readonly modelRunner?: PromptLabModelRunnerPort;
  readonly llmProposals?: LlmProposalRepositoryPort;
  readonly fulltexts?: FulltextRepositoryPort;
  readonly modelConsistencyRuns?: ModelConsistencyRepositoryPort;
}

interface TargetBenchItem {
  readonly id: string;
  readonly recordId: string | null;
  readonly title: string;
  readonly abstract: string;
  readonly expectedDecision?: GroundTruthBinaryLabel | null;
}

function loadRuns(deps: Pick<ConsistencyBenchDeps, 'appSettings'>, projectId: string): ConsistencyBenchRun[] {
  const raw = deps.appSettings.get<unknown>(consistencyBenchStorageKey(projectId));
  return Array.isArray(raw) ? (raw as ConsistencyBenchRun[]) : [];
}

function saveRuns(deps: Pick<ConsistencyBenchDeps, 'appSettings' | 'clock'>, projectId: string, runs: readonly ConsistencyBenchRun[]): void {
  deps.appSettings.set(consistencyBenchStorageKey(projectId), runs, deps.clock.nowIso());
}

function nextId(deps: Pick<ConsistencyBenchDeps, 'clock'>): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

const BENCH_DECISION_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['INCLUDE', 'EXCLUDE'] },
    rationale: { type: 'string' },
    exclusion_codes: { type: 'array', items: { type: 'string' } },
  },
  required: ['decision', 'rationale'],
};

function getStagePromptTemplates(p: ProtocolVersion, stage: GroundTruthStage): { readonly sys: string; readonly usr: string } {
  if (stage === 'STAGE_4') return { sys: renderStage4SystemPrompt(p.prompts.stage4.systemPrompt, p.codebook), usr: p.prompts.stage4.userPrompt };
  const pair = stage === 'STAGE_1' ? p.prompts.stage1 : stage === 'STAGE_2' ? p.prompts.stage2 : p.prompts.stage3;
  return { sys: pair.systemPrompt, usr: pair.userPrompt };
}

function renderBenchUserPrompt(deps: Pick<ConsistencyBenchDeps, 'fulltexts'>, projectId: string, stage: GroundTruthStage, template: string, item: TargetBenchItem): string {
  let fullText = item.abstract || item.title;
  if (stage !== 'STAGE_1' && deps.fulltexts && item.recordId) {
    const file = deps.fulltexts.findLatestFileByRecord(projectId, item.recordId);
    const pages = file ? deps.fulltexts.listFileTextsByFile(projectId, file.id) : [];
    if (pages.length > 0) fullText = pages.map((p) => `[Page ${p.pageNumber}]\n${p.textRaw}`).join('\n\n');
  }
  const base = stage === 'STAGE_1'
    ? renderStage1UserPrompt(template, { title: item.title, year: null, authorKeywords: '', indexTerms: '', abstract: item.abstract })
    : renderStage2Or3UserPrompt(template, { id: item.recordId ?? item.id, title: item.title }, fullText);
  const rendered = base.replaceAll('{{title}}', item.title || '(Untitled)').replaceAll('{{authors}}', 'Unknown').replaceAll('{{year}}', 'Not reported').replaceAll('{{abstract}}', item.abstract || '(Abstract missing)').replaceAll('{{full_text}}', fullText);
  return stage !== 'STAGE_1' && !rendered.includes(fullText) ? `${rendered}\n\nFull Text:\n${fullText}` : rendered;
}

function resolveTargetItems(
  deps: Pick<ConsistencyBenchDeps, 'appSettings' | 'projects'>,
  projectId: string,
  stage: GroundTruthStage,
  sourceKind: BenchSourceKind,
  datasetId?: string,
  maxItems?: number
): Result<TargetBenchItem[]> {
  let items: TargetBenchItem[] = [];
  if (sourceKind === 'EDGE_CASES') {
    items = loadProjectEdgeCases(deps, projectId)
      .filter((e) => e.stage === stage)
      .map((e) => ({ id: e.id, recordId: e.recordId ?? null, title: e.title, abstract: e.abstract, expectedDecision: e.expectedDecision ?? null }));
    if (items.length === 0) return err('VALIDATION_ERROR', `No edge cases found for ${stage}. Pin or harvest edge cases first.`);
  } else {
    let ds = null;
    if (datasetId) {
      const res = getGroundTruthDataset(deps, projectId, datasetId);
      if (!res.ok) return res;
      ds = res.value;
    } else {
      const listRes = listGroundTruthDatasets(deps, projectId);
      if (listRes.ok) ds = listRes.value.find((d) => d.stage === stage) ?? listRes.value[0] ?? null;
    }
    if (!ds || ds.items.length === 0) return err('VALIDATION_ERROR', 'Ground-truth dataset is missing or empty.');
    items = ds.items.map((it) => ({ id: it.id, recordId: it.recordId ?? null, title: it.title, abstract: it.abstract, expectedDecision: it.expectedDecision }));
  }
  return ok(maxItems && maxItems > 0 ? items.slice(0, maxItems) : items);
}

export function listConsistencyBenchRuns(deps: Pick<ConsistencyBenchDeps, 'appSettings' | 'projects'>, projectId: string): Result<ConsistencyBenchRun[]> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  return ok(loadRuns(deps, projectId));
}

export function deleteConsistencyBenchRun(deps: Pick<ConsistencyBenchDeps, 'appSettings' | 'projects' | 'clock'>, projectId: string, runId: string): Result<{ readonly deletedId: string }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const existing = loadRuns(deps, projectId);
  if (!existing.some((r) => r.id === runId)) return err('NOT_FOUND', `Consistency run not found (id: ${runId}).`);
  saveRuns(deps, projectId, existing.filter((r) => r.id !== runId));
  return ok({ deletedId: runId });
}

export async function runIntraModelStabilityBench(
  deps: ConsistencyBenchDeps,
  projectId: string,
  input: {
    readonly name: string;
    readonly stage: GroundTruthStage;
    readonly sourceKind: BenchSourceKind;
    readonly datasetId?: string;
    readonly modelProfileId: string;
    readonly repeatCount: number;
    readonly temperatureOverride?: number;
    readonly maxItems?: number;
  }
): Promise<Result<ConsistencyBenchRun>> {
  if (!deps.modelRunner) return err('CONFLICT', 'Model runner is not configured.');
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const repeats = Math.trunc(input.repeatCount);
  if (repeats < 2 || repeats > 10) return err('VALIDATION_ERROR', 'repeatCount must be between 2 and 10.');
  const profile = getModelProfileById(deps, input.modelProfileId);
  if (!profile) return err('NOT_FOUND', `Model profile not found (id: ${input.modelProfileId}).`);
  const protocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId));
  if (!protocol) return err('NOT_FOUND', 'No protocol version found for this project.');
  const itemsRes = resolveTargetItems(deps, projectId, input.stage, input.sourceKind, input.datasetId, input.maxItems);
  if (!itemsRes.ok) return itemsRes;

  const prompts = getStagePromptTemplates(protocol, input.stage);
  const tempUsed = input.temperatureOverride !== undefined ? input.temperatureOverride : profile.temperature;
  const scoredInputs: Array<{ itemId: string; title: string; expectedDecision?: GroundTruthBinaryLabel | null; votes: ConsistencyVote[]; totalCostUsd: number; totalDurationMs: number }> = [];

  for (const item of itemsRes.value) {
    const userPrompt = renderBenchUserPrompt(deps, projectId, input.stage, prompts.usr, item);
    const votes: ConsistencyVote[] = [];
    let costSum = 0;
    let durSum = 0;
    for (let r = 0; r < repeats; r++) {
      const res = await deps.modelRunner.generateWithProfile({
        profile,
        systemPrompt: prompts.sys,
        userPrompt,
        responseSchema: BENCH_DECISION_SCHEMA,
        temperatureOverride: tempUsed,
        recordId: `${item.id}-r${r + 1}`,
        timeoutMs: isLocalLlmProvider(profile.provider) ? 300_000 : 60_000,
      });
      costSum += res.costUsd;
      durSum += res.durationMs;
      votes.push(res.ok ? parseModelDecisionOutput(res.responseText).decision : 'UNPARSEABLE');
    }
    scoredInputs.push({ itemId: item.id, title: item.title, expectedDecision: item.expectedDecision, votes, totalCostUsd: costSum, totalDurationMs: durSum });
  }

  const intraReport = scoreIntraModelStability({
    modelProfileId: profile.id, modelLabel: profile.label, repeatCount: repeats, temperatureUsed: tempUsed, items: scoredInputs,
  });
  const nowIso = deps.clock.nowIso();
  const run: ConsistencyBenchRun = {
    id: nextId(deps), projectId, name: input.name.trim() || `${profile.label} (${repeats}x)`,
    stage: input.stage, sourceKind: input.sourceKind, kind: 'INTRA_STABILITY', intraReport, createdAt: nowIso,
  };
  saveRuns(deps, projectId, [run, ...loadRuns(deps, projectId)]);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps), eventType: 'INTRA_MODEL_STABILITY_COMPLETED', entityType: 'consistency_bench_run', entityId: run.id,
    payloadJson: JSON.stringify({ modelProfileId: profile.id, repeatCount: repeats, exactStabilityRate: intraReport.exactStabilityRate }),
    createdAt: nowIso,
  });
  return ok(run);
}

export async function runInterModelMatrixBench(
  deps: ConsistencyBenchDeps,
  projectId: string,
  input: {
    readonly name: string;
    readonly stage: GroundTruthStage;
    readonly sourceKind: BenchSourceKind;
    readonly datasetId?: string;
    readonly modelProfileIds: readonly string[];
    readonly enforceSamePeerClass?: boolean;
    readonly maxItems?: number;
  }
): Promise<Result<ConsistencyBenchRun>> {
  if (!deps.modelRunner) return err('CONFLICT', 'Model runner is not configured.');
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const uniqueIds = Array.from(new Set(input.modelProfileIds.filter(Boolean)));
  if (uniqueIds.length < 2) return err('VALIDATION_ERROR', 'Select at least 2 distinct model profiles for K-model comparison.');
  const profiles: ModelProfile[] = [];
  for (const id of uniqueIds) {
    const p = getModelProfileById(deps, id);
    if (!p) return err('NOT_FOUND', `Model profile not found (id: ${id}).`);
    profiles.push(p);
  }
  if (input.enforceSamePeerClass) {
    const peerCheck = assertSamePeerClass(profiles);
    if (!peerCheck.ok) return peerCheck;
  }

  const protocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId));
  if (!protocol) return err('NOT_FOUND', 'No protocol version found for this project.');
  const itemsRes = resolveTargetItems(deps, projectId, input.stage, input.sourceKind, input.datasetId, input.maxItems);
  if (!itemsRes.ok) return itemsRes;

  const prompts = getStagePromptTemplates(protocol, input.stage);
  const scoredItems: Array<{ itemId: string; title: string; expectedDecision?: GroundTruthBinaryLabel | null; votesByModel: Record<string, { decision: ConsistencyVote; costUsd: number; durationMs: number }> }> = [];
  const pendingProposals: Array<{ paperId: string; modelProfileId: string; decision: ConsistencyVote; rationale: string; costUsd: number }> = [];

  for (const item of itemsRes.value) {
    const userPrompt = renderBenchUserPrompt(deps, projectId, input.stage, prompts.usr, item);
    const votesByModel: Record<string, { decision: ConsistencyVote; costUsd: number; durationMs: number }> = {};
    for (const p of profiles) {
      const res = await deps.modelRunner.generateWithProfile({
        profile: p, systemPrompt: prompts.sys, userPrompt, responseSchema: BENCH_DECISION_SCHEMA, temperatureOverride: 0, recordId: `${item.recordId ?? item.id}-${p.id}`, timeoutMs: isLocalLlmProvider(p.provider) ? 300_000 : 60_000,
      });
      const parsed = res.ok ? parseModelDecisionOutput(res.responseText) : { decision: 'UNPARSEABLE' as const, rationale: res.errorMessage ?? '' };
      votesByModel[p.id] = { decision: parsed.decision, costUsd: res.costUsd, durationMs: res.durationMs };
      pendingProposals.push({ paperId: item.recordId ?? item.id, modelProfileId: p.id, decision: parsed.decision, rationale: parsed.rationale || '', costUsd: res.costUsd });
    }
    scoredItems.push({ itemId: item.recordId ?? item.id, title: item.title, expectedDecision: item.expectedDecision, votesByModel });
  }

  const interReport = scoreInterModelMatrix({ profiles, items: scoredItems });
  const nowIso = deps.clock.nowIso();
  const runId = nextId(deps);
  const stageNum = input.stage === 'STAGE_1' ? 1 : input.stage === 'STAGE_2' ? 2 : input.stage === 'STAGE_3' ? 3 : 4;
  if (deps.llmProposals) {
    for (const prop of pendingProposals) {
      deps.llmProposals.insertProposal(projectId, {
        id: nextId(deps), projectId, paperId: prop.paperId, protocolVersionId: protocol.id, stage: stageNum,
        modelProfileId: prop.modelProfileId, runGroupId: runId, authority: 'PROPOSAL', decision: prop.decision,
        rationale: prop.rationale, extracted: {}, quality: {}, quoteSpans: [], groundingStatus: 'UNVERIFIED',
        schemaValid: prop.decision !== 'UNPARSEABLE', tokenUsageJson: '{}', costUsd: prop.costUsd, createdAt: nowIso,
      });
    }
  }
  if (deps.modelConsistencyRuns) {
    deps.modelConsistencyRuns.insertRun(projectId, {
      id: nextId(deps), projectId, protocolVersionId: protocol.id, stage: stageNum, runGroupId: runId,
      modelProfileIds: profiles.map((p) => p.id), fleissKappa: interReport.fleissKappa, krippendorffAlpha: interReport.krippendorffAlpha,
      percentAgreement: interReport.unanimousAgreementRate, quoteGroundingRate: 0, createdAt: nowIso, summaryJson: JSON.stringify(interReport),
    });
  }
  const run: ConsistencyBenchRun = {
    id: runId, projectId, name: input.name.trim() || `${profiles.length}-Model Matrix`,
    stage: input.stage, sourceKind: input.sourceKind, kind: 'INTER_MATRIX', interReport, createdAt: nowIso,
  };
  saveRuns(deps, projectId, [run, ...loadRuns(deps, projectId)]);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps), eventType: 'INTER_MODEL_MATRIX_COMPLETED', entityType: 'consistency_bench_run', entityId: run.id,
    payloadJson: JSON.stringify({ modelCount: profiles.length, fleissKappa: interReport.fleissKappa, unanimousAgreementRate: interReport.unanimousAgreementRate }), createdAt: nowIso,
  });
  return ok(run);
}
