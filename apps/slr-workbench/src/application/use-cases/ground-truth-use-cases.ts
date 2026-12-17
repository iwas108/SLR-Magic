import {
  normalizeBinaryDecisionLabel,
  parseGroundTruthCsv,
  stageNumberFromGroundTruthStage,
  validateGroundTruthDataset,
  validateGroundTruthItem,
  type GroundTruthDataset,
  type GroundTruthItem,
  type GroundTruthSource,
  type GroundTruthStage,
} from '@/domain/prompt-lab/ground-truth-types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  CodingRepositoryPort,
  FulltextRepositoryPort,
  HitlDecisionRepositoryPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
} from '../ports';

import { hydrateFullTextExcerpt, syncStage4CodingItems } from './ground-truth-sync-helpers';

export function groundTruthStorageKey(projectId: string): string {
  return `project.${projectId}.ground_truth_datasets.v2`;
}

export interface GroundTruthUseCaseDeps {
  readonly appSettings: AppSettingsRepositoryPort;
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly hitlDecisions: HitlDecisionRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly clock: ClockPort;
  readonly fulltext?: FulltextRepositoryPort;
  readonly coding?: CodingRepositoryPort;
}

function loadDatasets(deps: Pick<GroundTruthUseCaseDeps, 'appSettings'>, projectId: string): GroundTruthDataset[] {
  const raw = deps.appSettings.get<unknown>(groundTruthStorageKey(projectId));
  return Array.isArray(raw) ? (raw as GroundTruthDataset[]) : [];
}

function saveDatasets(deps: Pick<GroundTruthUseCaseDeps, 'appSettings' | 'clock'>, projectId: string, list: readonly GroundTruthDataset[]): void {
  deps.appSettings.set(groundTruthStorageKey(projectId), list, deps.clock.nowIso());
}

function nextId(deps: Pick<GroundTruthUseCaseDeps, 'clock'>): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function listGroundTruthDatasets(deps: Pick<GroundTruthUseCaseDeps, 'appSettings' | 'projects'>, projectId: string): Result<GroundTruthDataset[]> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  return ok(loadDatasets(deps, projectId));
}

export function getGroundTruthDataset(deps: Pick<GroundTruthUseCaseDeps, 'appSettings' | 'projects'>, projectId: string, datasetId: string): Result<GroundTruthDataset> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const ds = loadDatasets(deps, projectId).find((d) => d.id === datasetId);
  if (!ds) return err('NOT_FOUND', `Ground-truth dataset not found (id: ${datasetId}).`);
  return ok(ds);
}

export function createGroundTruthDataset(
  deps: Pick<GroundTruthUseCaseDeps, 'appSettings' | 'projects' | 'auditEvents' | 'clock'>,
  projectId: string,
  input: {
    readonly name: string;
    readonly description?: string;
    readonly stage: GroundTruthStage;
    readonly source?: GroundTruthSource;
    readonly items?: readonly unknown[];
    readonly csvText?: string;
  }
): Result<GroundTruthDataset> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  let items: readonly unknown[] = input.items ?? [];
  let source: GroundTruthSource = input.source ?? 'MANUAL';
  if (input.csvText !== undefined && input.csvText.trim().length > 0) {
    const parsedCsv = parseGroundTruthCsv(input.csvText);
    if (!parsedCsv.ok) return parsedCsv;
    items = parsedCsv.value;
    source = input.source ?? 'CSV_IMPORT';
  }
  const nowIso = deps.clock.nowIso();
  const id = nextId(deps);
  const validated = validateGroundTruthDataset(
    { id, projectId, name: input.name, description: input.description ?? '', stage: input.stage, source, items, createdAt: nowIso, updatedAt: nowIso },
    projectId,
    id,
    nowIso
  );
  if (!validated.ok) return validated;
  const list = loadDatasets(deps, projectId);
  saveDatasets(deps, projectId, [validated.value, ...list]);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: 'GROUND_TRUTH_DATASET_CREATED',
    entityType: 'ground_truth_dataset',
    entityId: validated.value.id,
    payloadJson: JSON.stringify({ name: validated.value.name, stage: validated.value.stage, itemCount: validated.value.items.length }),
    createdAt: nowIso,
  });
  return ok(validated.value);
}

export function upsertGroundTruthItem(
  deps: Pick<GroundTruthUseCaseDeps, 'appSettings' | 'projects' | 'clock'>,
  projectId: string,
  datasetId: string,
  rawItem: unknown
): Result<GroundTruthDataset> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const list = loadDatasets(deps, projectId);
  const idx = list.findIndex((d) => d.id === datasetId);
  if (idx < 0) return err('NOT_FOUND', `Ground-truth dataset not found (id: ${datasetId}).`);
  const itemRes = validateGroundTruthItem(rawItem, `gt-${nextId(deps).slice(-6)}`);
  if (!itemRes.ok) return itemRes;
  const target = list[idx]!;
  const existingIdx = target.items.findIndex((it) => it.id === itemRes.value.id);
  const nextItems = existingIdx >= 0
    ? target.items.map((it, i) => (i === existingIdx ? itemRes.value : it))
    : [...target.items, itemRes.value];
  const updated: GroundTruthDataset = { ...target, items: nextItems, updatedAt: deps.clock.nowIso() };
  saveDatasets(deps, projectId, list.map((d, i) => (i === idx ? updated : d)));
  return ok(updated);
}

export function removeGroundTruthItem(
  deps: Pick<GroundTruthUseCaseDeps, 'appSettings' | 'projects' | 'clock'>,
  projectId: string,
  datasetId: string,
  itemId: string
): Result<GroundTruthDataset> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const list = loadDatasets(deps, projectId);
  const idx = list.findIndex((d) => d.id === datasetId);
  if (idx < 0) return err('NOT_FOUND', `Ground-truth dataset not found (id: ${datasetId}).`);
  const target = list[idx]!;
  const nextItems = target.items.filter((it) => it.id !== itemId);
  if (nextItems.length === target.items.length) {
    return err('NOT_FOUND', `Ground-truth item not found (id: ${itemId}).`);
  }
  const updated: GroundTruthDataset = { ...target, items: nextItems, updatedAt: deps.clock.nowIso() };
  saveDatasets(deps, projectId, list.map((d, i) => (i === idx ? updated : d)));
  return ok(updated);
}

export function deleteGroundTruthDataset(
  deps: Pick<GroundTruthUseCaseDeps, 'appSettings' | 'projects' | 'clock'>,
  projectId: string,
  datasetId: string
): Result<{ readonly deletedId: string }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const list = loadDatasets(deps, projectId);
  if (!list.some((d) => d.id === datasetId)) {
    return err('NOT_FOUND', `Ground-truth dataset not found (id: ${datasetId}).`);
  }
  saveDatasets(deps, projectId, list.filter((d) => d.id !== datasetId));
  return ok({ deletedId: datasetId });
}

export function syncGroundTruthFromHumanDecisions(
  deps: GroundTruthUseCaseDeps,
  projectId: string,
  input: {
    readonly name?: string;
    readonly stage: GroundTruthStage;
    readonly protocolVersionId?: string;
    readonly includeTrackA?: boolean;
    readonly includeTrackB?: boolean;
    readonly includeReviewDecisions?: boolean;
  }
): Result<{ readonly dataset: GroundTruthDataset; readonly syncedCount: number; readonly sourcesSummary: string }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const versions = deps.protocols.listByProject(projectId);
  const targetProtocol = input.protocolVersionId
    ? versions.find((v) => v.id === input.protocolVersionId)
    : (versions.find((v) => v.status === 'FROZEN') ?? versions[0]);
  const recordsById = new Map(deps.identification.listRecords(projectId).map((r) => [r.id, r]));
  const itemsByRecord = new Map<string, GroundTruthItem>();
  const stageNum = stageNumberFromGroundTruthStage(input.stage);
  const useTrackA = input.includeTrackA ?? true;
  const useTrackB = input.includeTrackB ?? true;
  const useReview = input.includeReviewDecisions ?? true;

  let trackACount = 0;
  let trackBCount = 0;
  let reviewCount = 0;

  if (useReview && (input.stage === 'STAGE_1' || input.stage === 'STAGE_2' || input.stage === 'STAGE_3')) {
    for (const dec of deps.screening.listHumanDecisions(projectId, input.stage)) {
      const label = normalizeBinaryDecisionLabel(dec.decision);
      const rec = recordsById.get(dec.recordId);
      if (!label || !rec) continue;
      itemsByRecord.set(dec.recordId, {
        id: `sync-${dec.recordId}`,
        recordId: dec.recordId,
        title: rec.title,
        abstract: rec.abstract,
        fullTextExcerpt: hydrateFullTextExcerpt(deps, projectId, dec.recordId, input.stage),
        year: rec.year,
        authors: rec.authors,
        expectedDecision: label,
        expectedExclusionCodes: dec.allCodes.length > 0 ? [...dec.allCodes] : undefined,
        expectedQaScore: dec.qaTotal,
        rationale: dec.rationale || undefined,
        reviewerSource: 'HUMAN_REVIEW_SYNC',
      });
      reviewCount += 1;
    }
  }

  if (targetProtocol && (useTrackA || useTrackB)) {
    const hitlList = [...deps.hitlDecisions.listByProtocolStage(projectId, targetProtocol.id, stageNum)].sort(
      (a, b) => Number(a.id.startsWith('hd_consensus_')) - Number(b.id.startsWith('hd_consensus_'))
    );
    for (const dec of hitlList) {
      const isTrackA = dec.track === 'TRACK_A_BLIND';
      if (isTrackA && !useTrackA) continue;
      if (!isTrackA && !useTrackB) continue;
      const label = normalizeBinaryDecisionLabel(dec.decision);
      const rec = recordsById.get(dec.paperId);
      if (!label || !rec) continue;
      itemsByRecord.set(dec.paperId, {
        id: `hitl-${dec.paperId}`,
        recordId: dec.paperId,
        title: rec.title,
        abstract: rec.abstract,
        fullTextExcerpt: hydrateFullTextExcerpt(deps, projectId, dec.paperId, input.stage),
        year: rec.year,
        authors: rec.authors,
        expectedDecision: label,
        rationale: dec.rationale || undefined,
        reviewerSource: `${dec.track}:${dec.reviewerId}`,
      });
      if (isTrackA) trackACount += 1;
      else trackBCount += 1;
    }
  }

  if (useReview && input.stage === 'STAGE_4') {
    reviewCount += syncStage4CodingItems(deps, projectId, recordsById, itemsByRecord);
  }

  const syncedItems = Array.from(itemsByRecord.values());
  if (syncedItems.length === 0) {
    return err('VALIDATION_ERROR', `No verified human decisions found for ${input.stage}. Record Track A, Track B, or Review decisions first.`);
  }
  const source: GroundTruthSource = trackACount > 0 ? 'TRACK_A_CONSENSUS' : trackBCount > 0 ? 'TRACK_B_CALIBRATION' : 'HUMAN_REVIEW_SYNC';
  const dsRes = createGroundTruthDataset(deps, projectId, {
    name: input.name?.trim() || `${input.stage} Verified Human Gold Standard`,
    description: `Synced ${syncedItems.length} human-verified labels (Track A: ${trackACount}, Track B: ${trackBCount}, Review: ${reviewCount}).`,
    stage: input.stage,
    source,
    items: syncedItems,
  });
  if (!dsRes.ok) return dsRes;
  const summary = `Track A: ${trackACount}, Track B: ${trackBCount}, Review: ${reviewCount}`;
  return ok({ dataset: dsRes.value, syncedCount: syncedItems.length, sourcesSummary: summary });
}
