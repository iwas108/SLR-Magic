import {
  dedupeEdgeCases,
  validateEdgeCaseEntry,
  type EdgeCaseEntry,
} from '@/domain/consistency/edge-case-library';
import {
  findBoundaryTraps,
  type TrapCandidate,
  type TrapDocumentInput,
  type TrapScoringMode,
} from '@/domain/consistency/trap-finder';
import type { ConsistencyBenchRun } from '@/domain/consistency/consistency-bench';
import {
  normalizeBinaryDecisionLabel,
  type GroundTruthDataset,
  type GroundTruthStage,
} from '@/domain/prompt-lab/ground-truth-types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  EmbeddingRunnerPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  ScreeningRepositoryPort,
} from '../ports';
import { createGroundTruthDataset, getGroundTruthDataset, listGroundTruthDatasets } from './ground-truth-use-cases';
import { getModelProfileById } from './model-profiles-use-cases';
import { loadProjectExperiments } from './prompt-lab-use-cases';

export function edgeCaseStorageKey(projectId: string): string {
  return `project.${projectId}.edge_cases.v2`;
}

export interface EdgeCaseUseCaseDeps {
  readonly appSettings: AppSettingsRepositoryPort;
  readonly projects: ProjectRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly clock: ClockPort;
  readonly embeddingRunner?: EmbeddingRunnerPort;
}

export function loadProjectEdgeCases(deps: Pick<EdgeCaseUseCaseDeps, 'appSettings'>, projectId: string): EdgeCaseEntry[] {
  const raw = deps.appSettings.get<unknown>(edgeCaseStorageKey(projectId));
  return Array.isArray(raw) ? (raw as EdgeCaseEntry[]) : [];
}

function saveProjectEdgeCases(deps: Pick<EdgeCaseUseCaseDeps, 'appSettings' | 'clock'>, projectId: string, list: readonly EdgeCaseEntry[]): void {
  deps.appSettings.set(edgeCaseStorageKey(projectId), list, deps.clock.nowIso());
}

function nextId(deps: Pick<EdgeCaseUseCaseDeps, 'clock'>): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function listEdgeCases(deps: Pick<EdgeCaseUseCaseDeps, 'appSettings' | 'projects'>, projectId: string): Result<EdgeCaseEntry[]> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  return ok(loadProjectEdgeCases(deps, projectId));
}

export function pinEdgeCase(deps: Pick<EdgeCaseUseCaseDeps, 'appSettings' | 'projects' | 'auditEvents' | 'clock'>, projectId: string, rawInput: unknown): Result<EdgeCaseEntry[]> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const nowIso = deps.clock.nowIso();
  const validated = validateEdgeCaseEntry(rawInput, projectId, nextId(deps), nowIso);
  if (!validated.ok) return validated;
  const { merged } = dedupeEdgeCases(loadProjectEdgeCases(deps, projectId), [validated.value]);
  saveProjectEdgeCases(deps, projectId, merged);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: 'EDGE_CASE_PINNED',
    entityType: 'edge_case',
    entityId: validated.value.id,
    payloadJson: JSON.stringify({ title: validated.value.title, stage: validated.value.stage, source: validated.value.source }),
    createdAt: nowIso,
  });
  return ok(merged);
}

export function removeEdgeCase(deps: Pick<EdgeCaseUseCaseDeps, 'appSettings' | 'projects' | 'clock'>, projectId: string, edgeCaseId: string): Result<EdgeCaseEntry[]> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const existing = loadProjectEdgeCases(deps, projectId);
  const next = existing.filter((e) => e.id !== edgeCaseId);
  if (next.length === existing.length) return err('NOT_FOUND', `Edge case not found (id: ${edgeCaseId}).`);
  saveProjectEdgeCases(deps, projectId, next);
  return ok(next);
}

export function harvestEdgeCasesFromProject(
  deps: EdgeCaseUseCaseDeps,
  projectId: string,
  input: { readonly stage: GroundTruthStage }
): Result<{ readonly edgeCases: EdgeCaseEntry[]; readonly addedCount: number; readonly breakdown: { readonly promptLab: number; readonly consistency: number; readonly humanAi: number } }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const nowIso = deps.clock.nowIso();
  const incoming: EdgeCaseEntry[] = [];
  let promptLabCount = 0;
  let consistencyCount = 0;
  let humanAiCount = 0;

  const gtById = new Map<string, { title: string; abstract: string; recordId?: string | null }>();
  const dsListRes = listGroundTruthDatasets(deps, projectId);
  if (dsListRes.ok) {
    for (const ds of dsListRes.value) {
      for (const item of ds.items) gtById.set(item.id, { title: item.title, abstract: item.abstract, recordId: item.recordId });
    }
  }

  for (const exp of loadProjectExperiments(deps, projectId)) {
    if (exp.stage !== input.stage) continue;
    for (const cand of exp.candidates) {
      for (const p of cand.predictions ?? []) {
        if (p.matched) continue;
        const meta = gtById.get(p.itemId);
        incoming.push({
          id: nextId(deps), projectId, recordId: meta?.recordId ?? p.itemId, stage: input.stage,
          title: p.title, abstract: meta?.abstract ?? '', expectedDecision: p.expectedDecision,
          source: 'PROMPT_LAB_FAILURE', severity: p.errorType === 'FALSE_NEGATIVE' ? 'HIGH' : 'MEDIUM',
          tags: [p.errorType.toLowerCase()], reason: `Prompt Lab ${cand.label}: ${p.errorType}`, pinnedAt: nowIso,
        });
        promptLabCount += 1;
      }
    }
  }

  const rawRuns = deps.appSettings.get<unknown>(`project.${projectId}.consistency_bench_runs.v2`);
  const runs = Array.isArray(rawRuns) ? (rawRuns as ConsistencyBenchRun[]) : [];
  for (const run of runs) {
    if (run.stage !== input.stage) continue;
    if (run.kind === 'INTRA_STABILITY') {
      for (const item of run.intraReport.items) {
        if (!item.isUnstable) continue;
        const meta = gtById.get(item.itemId);
        incoming.push({
          id: nextId(deps), projectId, recordId: meta?.recordId ?? item.itemId, stage: input.stage,
          title: item.title, abstract: meta?.abstract ?? '', expectedDecision: item.expectedDecision ?? null,
          source: 'CONSISTENCY_DISAGREEMENT', severity: 'HIGH',
          tags: ['intra-unstable'], reason: `Intra-model flips (${item.flipCount}) in "${run.name}"`, pinnedAt: nowIso,
        });
        consistencyCount += 1;
      }
    } else {
      for (const item of run.interReport.items) {
        if (item.isUnanimous) continue;
        const meta = gtById.get(item.itemId);
        incoming.push({
          id: nextId(deps), projectId, recordId: meta?.recordId ?? item.itemId, stage: input.stage,
          title: item.title, abstract: meta?.abstract ?? '', expectedDecision: item.expectedDecision ?? null,
          source: 'CONSISTENCY_DISAGREEMENT', severity: 'HIGH',
          tags: ['inter-disagreement'], reason: `Inter-model disagreement in "${run.name}"`, pinnedAt: nowIso,
        });
        consistencyCount += 1;
      }
    }
  }

  if (input.stage === 'STAGE_1' || input.stage === 'STAGE_2' || input.stage === 'STAGE_3') {
    const recordsById = new Map(deps.identification.listRecords(projectId).map((r) => [r.id, r]));
    const aiByRecord = new Map<string, string>();
    for (const r of deps.screening.listAllStageResultsAcrossVersions(projectId, input.stage, false)) {
      if (r.decision) aiByRecord.set(r.recordId, r.decision);
    }
    const latestStandard = new Map<string, ReturnType<typeof deps.screening.listHumanDecisions>[number]>();
    for (const h of deps.screening.listHumanDecisions(projectId, input.stage)) {
      if (h.mode !== 'STANDARD') continue;
      const prev = latestStandard.get(h.recordId);
      if (!prev || prev.createdAt <= h.createdAt) latestStandard.set(h.recordId, h);
    }
    for (const h of latestStandard.values()) {
      const humanLabel = normalizeBinaryDecisionLabel(h.decision);
      const aiLabel = normalizeBinaryDecisionLabel(aiByRecord.get(h.recordId));
      const rec = recordsById.get(h.recordId);
      if (humanLabel && aiLabel && humanLabel !== aiLabel && rec) {
        incoming.push({
          id: nextId(deps), projectId, recordId: rec.id, stage: input.stage,
          title: rec.title, abstract: rec.abstract, expectedDecision: humanLabel,
          source: 'HUMAN_AI_CONFLICT', severity: 'HIGH',
          tags: ['human-ai-conflict'], reason: `Human ${humanLabel} vs AI ${aiLabel}`, pinnedAt: nowIso,
        });
        humanAiCount += 1;
      }
    }
  }

  const { merged, addedCount } = dedupeEdgeCases(loadProjectEdgeCases(deps, projectId), incoming);
  saveProjectEdgeCases(deps, projectId, merged);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps), eventType: 'EDGE_CASES_HARVESTED', entityType: 'edge_case', entityId: projectId,
    payloadJson: JSON.stringify({ stage: input.stage, addedCount, promptLabCount, consistencyCount, humanAiCount }),
    createdAt: nowIso,
  });
  return ok({ edgeCases: merged, addedCount, breakdown: { promptLab: promptLabCount, consistency: consistencyCount, humanAi: humanAiCount } });
}

export function exportEdgeCasesToGroundTruth(
  deps: EdgeCaseUseCaseDeps,
  projectId: string,
  input: { readonly stage: GroundTruthStage; readonly name?: string }
): Result<GroundTruthDataset> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const labeled = loadProjectEdgeCases(deps, projectId)
    .filter((e) => e.stage === input.stage && (e.expectedDecision === 'INCLUDE' || e.expectedDecision === 'EXCLUDE'));
  if (labeled.length === 0) {
    return err('VALIDATION_ERROR', `No labeled edge cases exist for ${input.stage}. Pin or harvest labeled items first.`);
  }
  return createGroundTruthDataset(deps, projectId, {
    name: input.name?.trim() || `${input.stage} Edge-Case Regression Set`,
    description: `Exported ${labeled.length} labeled edge cases for ${input.stage}.`,
    stage: input.stage,
    source: 'MANUAL',
    items: labeled.map((e) => ({
      id: e.recordId ?? e.id, recordId: e.recordId ?? null, title: e.title,
      abstract: e.abstract, expectedDecision: e.expectedDecision, rationale: e.reason,
    })),
  });
}

export async function runTrapFinderOnProject(
  deps: EdgeCaseUseCaseDeps,
  projectId: string,
  input: { readonly stage: GroundTruthStage; readonly datasetId?: string; readonly embeddingProfileId?: string; readonly limit?: number }
): Promise<Result<{ readonly traps: readonly TrapCandidate[]; readonly scoringMode: TrapScoringMode; readonly positiveCount: number; readonly negativeCount: number; readonly candidateCount: number; readonly warning?: string }>> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const positives: TrapDocumentInput[] = [];
  const negatives: TrapDocumentInput[] = [];
  const seenEx = new Set<string>();

  let ds: GroundTruthDataset | null = null;
  if (input.datasetId) {
    const res = getGroundTruthDataset(deps, projectId, input.datasetId);
    if (!res.ok) return res;
    ds = res.value;
  } else {
    const allDs = listGroundTruthDatasets(deps, projectId);
    if (allDs.ok) ds = allDs.value.find((d) => d.stage === input.stage) ?? allDs.value[0] ?? null;
  }

  for (const item of ds?.items ?? []) {
    const doc: TrapDocumentInput = { id: `ex-${item.id}`, recordId: item.recordId ?? item.id, title: item.title, abstract: item.abstract, currentLabel: item.expectedDecision };
    seenEx.add(doc.title.trim().toLowerCase());
    if (item.expectedDecision === 'INCLUDE') positives.push(doc);
    else negatives.push(doc);
  }
  if (positives.length === 0 && negatives.length === 0) {
    return err('VALIDATION_ERROR', 'Trap Finder requires labeled exemplars from a ground-truth dataset.');
  }

  const candidates: TrapDocumentInput[] = [];
  for (const rec of deps.identification.listRecords(projectId)) {
    if (rec.canonicalIntoId !== null) continue;
    if (seenEx.has(rec.title.trim().toLowerCase())) continue;
    candidates.push({ id: `rec-${rec.id}`, recordId: rec.id, title: rec.title, abstract: rec.abstract, currentLabel: null });
  }
  for (const item of ds?.items ?? []) {
    candidates.push({ id: `cand-${item.id}`, recordId: item.recordId ?? item.id, title: item.title, abstract: item.abstract, currentLabel: item.expectedDecision });
  }

  let denseMap: Map<string, readonly number[]> | undefined;
  let warning: string | undefined;
  if (input.embeddingProfileId && deps.embeddingRunner) {
    const prof = getModelProfileById(deps, input.embeddingProfileId);
    if (prof) {
      const combined = [...positives, ...negatives, ...candidates].slice(0, 256);
      denseMap = new Map();
      for (let i = 0; i < combined.length; i += 64) {
        const chunk = combined.slice(i, i + 64);
        const embRes = await deps.embeddingRunner.embedTexts({
          profile: prof,
          texts: chunk.map((d) => `${d.title}\n${d.abstract}`.trim()),
        });
        if (embRes.ok) {
          chunk.forEach((d, idx) => denseMap!.set(d.id, embRes.value[idx]!));
        } else {
          warning = `Embeddings unavailable (${embRes.error}); fell back to TF-IDF.`;
          denseMap = undefined;
          break;
        }
      }
    }
  }

  const traps = findBoundaryTraps({ positives, negatives, candidates, denseVectorsById: denseMap, limit: input.limit });
  const scoringMode: TrapScoringMode = traps.some((t) => t.scoringMode === 'HYBRID_EMBEDDING') ? 'HYBRID_EMBEDDING' : 'TF_IDF';
  return ok({ traps, scoringMode, positiveCount: positives.length, negativeCount: negatives.length, candidateCount: candidates.length, warning });
}
