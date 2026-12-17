import {
  DEFAULT_ROLLING_QC_CONFIG,
  drawDeterministicRollingQcSample,
  evaluateRollingQcBatch,
  evaluateRollingQcTrend,
  normalizeRollingQcConfig,
  type RollingQcBatch,
  type RollingQcConfig,
  type RollingQcItem,
  type RollingQcTrend,
} from '@/domain/consistency/rolling-qc-policy';
import {
  normalizeBinaryDecisionLabel,
  type GroundTruthBinaryLabel,
  type GroundTruthStage,
} from '@/domain/prompt-lab/ground-truth-types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import type { HumanDecision } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
} from '../ports';
import type { HitlDecisionRepositoryPort } from '../ports/hitl-ports';
import { mirrorHumanScreeningToHitl } from './hitl-sync-bridge';
import { loadProjectExperiments } from './prompt-lab-use-cases';

export function rollingQcConfigKey(projectId: string): string {
  return `project.${projectId}.rolling_qc_config.v2`;
}

export function rollingQcBatchesKey(projectId: string): string {
  return `project.${projectId}.rolling_qc_batches.v2`;
}

export interface RollingQcUseCaseDeps {
  readonly appSettings: AppSettingsRepositoryPort;
  readonly projects: ProjectRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly clock: ClockPort;
  readonly protocols?: ProtocolRepositoryPort;
  readonly hitlDecisions?: HitlDecisionRepositoryPort;
}

function loadConfig(deps: Pick<RollingQcUseCaseDeps, 'appSettings'>, projectId: string): RollingQcConfig {
  const raw = deps.appSettings.get<unknown>(rollingQcConfigKey(projectId));
  const res = normalizeRollingQcConfig(raw);
  return res.ok ? res.value : DEFAULT_ROLLING_QC_CONFIG;
}

function loadBatches(deps: Pick<RollingQcUseCaseDeps, 'appSettings'>, projectId: string): RollingQcBatch[] {
  const raw = deps.appSettings.get<unknown>(rollingQcBatchesKey(projectId));
  return Array.isArray(raw) ? (raw as RollingQcBatch[]) : [];
}

function nextId(deps: Pick<RollingQcUseCaseDeps, 'clock'>): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function getRollingQcState(
  deps: Pick<RollingQcUseCaseDeps, 'appSettings' | 'projects'>,
  projectId: string
): Result<{ readonly config: RollingQcConfig; readonly batches: readonly RollingQcBatch[]; readonly trend: RollingQcTrend }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const config = loadConfig(deps, projectId);
  const batches = loadBatches(deps, projectId);
  return ok({ config, batches, trend: evaluateRollingQcTrend(batches, config) });
}

export function updateRollingQcConfig(
  deps: Pick<RollingQcUseCaseDeps, 'appSettings' | 'projects' | 'clock'>,
  projectId: string,
  rawConfig: unknown
): Result<RollingQcConfig> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const parsed = normalizeRollingQcConfig(rawConfig);
  if (!parsed.ok) return parsed;
  deps.appSettings.set(rollingQcConfigKey(projectId), parsed.value, deps.clock.nowIso());
  return ok(parsed.value);
}

export function drawRollingQcBatch(
  deps: RollingQcUseCaseDeps,
  projectId: string,
  input: {
    readonly stage: GroundTruthStage;
    readonly sampleSize?: number;
    readonly seed?: string;
    readonly excludeAlreadySampled?: boolean;
  }
): Result<{ readonly batch: RollingQcBatch; readonly trend: RollingQcTrend }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const config = loadConfig(deps, projectId);
  const existingBatches = loadBatches(deps, projectId);
  const sampledIds = new Set<string>();
  if (input.excludeAlreadySampled ?? true) {
    for (const b of existingBatches) {
      if (b.stage === input.stage) b.items.forEach((it) => sampledIds.add(it.recordId));
    }
  }

  const poolMap = new Map<string, RollingQcItem>();
  if (input.stage === 'STAGE_1' || input.stage === 'STAGE_2' || input.stage === 'STAGE_3') {
    const recordsById = new Map(
      deps.identification
        .listRecords(projectId)
        .filter((r) => r.canonicalIntoId === null)
        .map((r) => [r.id, r])
    );
    const activePv = deps.protocols
      ? selectActiveProtocolVersion(deps.protocols.listByProject(projectId))
      : null;
    const stageResults = activePv
      ? deps.screening.listStageResults(projectId, input.stage, activePv.id)
      : deps.screening.listAllStageResultsAcrossVersions(projectId, input.stage, false);
    const results = stageResults.length > 0
      ? stageResults
      : deps.screening.listAllStageResultsAcrossVersions(projectId, input.stage, false);
    for (const sr of results) {
      const label = normalizeBinaryDecisionLabel(sr.decision);
      const rec = recordsById.get(sr.recordId);
      if (!label || !rec || sampledIds.has(sr.recordId)) continue;
      poolMap.set(sr.recordId, {
        recordId: sr.recordId, title: rec.title, abstract: rec.abstract,
        aiDecision: label, humanDecision: null, reviewedAt: null,
      });
    }
  }

  if (poolMap.size === 0) {
    for (const exp of loadProjectExperiments(deps, projectId)) {
      if (exp.stage !== input.stage) continue;
      for (const cand of exp.candidates) {
        for (const p of cand.predictions ?? []) {
          const label = normalizeBinaryDecisionLabel(p.predictedDecision);
          if (!label || sampledIds.has(p.itemId)) continue;
          poolMap.set(p.itemId, {
            recordId: p.itemId, title: p.title, abstract: '',
            aiDecision: label, humanDecision: null, reviewedAt: null,
          });
        }
      }
    }
  }

  const pool = Array.from(poolMap.values());
  if (pool.length === 0) {
    return err('VALIDATION_ERROR', `No unsampled AI-screened records available for ${input.stage}. Run screening or Prompt Lab evaluation first.`);
  }
  const computedSize = input.sampleSize !== undefined && input.sampleSize > 0
    ? Math.trunc(input.sampleSize)
    : Math.max(config.minBatchSize, Math.ceil((pool.length * config.sampleRatePct) / 100));
  const seed = input.seed?.trim() || `qc-${deps.clock.nowMs()}`;
  const drawn = drawDeterministicRollingQcSample(pool, computedSize, seed);
  const summary = evaluateRollingQcBatch(drawn, config);
  const nowIso = deps.clock.nowIso();
  const batch: RollingQcBatch = {
    id: nextId(deps), projectId, stage: input.stage, seed, status: 'OPEN', createdAt: nowIso, items: drawn, summary,
  };
  const nextBatches = [batch, ...existingBatches];
  deps.appSettings.set(rollingQcBatchesKey(projectId), nextBatches, nowIso);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps), eventType: 'ROLLING_QC_BATCH_DRAWN', entityType: 'rolling_qc_batch', entityId: batch.id,
    payloadJson: JSON.stringify({ stage: input.stage, sampleSize: drawn.length, seed }),
    createdAt: nowIso,
  });
  return ok({ batch, trend: evaluateRollingQcTrend(nextBatches, config) });
}

export function recordRollingQcReview(
  deps: RollingQcUseCaseDeps,
  projectId: string,
  batchId: string,
  input: { readonly recordId: string; readonly humanDecision: GroundTruthBinaryLabel; readonly humanRationale?: string }
): Result<{ readonly batch: RollingQcBatch; readonly trend: RollingQcTrend }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const config = loadConfig(deps, projectId);
  const batches = loadBatches(deps, projectId);
  const idx = batches.findIndex((b) => b.id === batchId);
  if (idx < 0) return err('NOT_FOUND', `Rolling QC batch not found (id: ${batchId}).`);
  const batch = batches[idx]!;
  if (!batch.items.some((it) => it.recordId === input.recordId)) {
    return err('NOT_FOUND', `Record ${input.recordId} is not in Rolling QC batch ${batchId}.`);
  }
  const nowIso = deps.clock.nowIso();
  const nextItems = batch.items.map((it) => (
    it.recordId === input.recordId
      ? { ...it, humanDecision: input.humanDecision, humanRationale: input.humanRationale?.trim() || undefined, reviewedAt: nowIso }
      : it
  ));
  const summary = evaluateRollingQcBatch(nextItems, config);
  const allReviewed = nextItems.every((it) => it.humanDecision !== null);
  const updatedBatch: RollingQcBatch = {
    ...batch,
    items: nextItems,
    summary,
    status: allReviewed ? 'COMPLETED' : 'OPEN',
  };
  const nextBatches = batches.map((b, i) => (i === idx ? updatedBatch : b));
  deps.appSettings.set(rollingQcBatchesKey(projectId), nextBatches, nowIso);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: summary.alertStatus === 'DRIFT_ALERT' && summary.reviewedCount >= config.minBatchSize
      ? 'ROLLING_QC_DRIFT_ALERT'
      : 'ROLLING_QC_REVIEW_RECORDED',
    entityType: 'rolling_qc_batch',
    entityId: batch.id,
    payloadJson: JSON.stringify({ recordId: input.recordId, humanDecision: input.humanDecision, alertStatus: summary.alertStatus }),
    createdAt: nowIso,
  });
  return ok({ batch: updatedBatch, trend: evaluateRollingQcTrend(nextBatches, config) });
}

export function promoteRollingQcFalseNegative(
  deps: RollingQcUseCaseDeps,
  projectId: string,
  batchId: string,
  recordId: string,
  rationale?: string
): Result<{ readonly decision: HumanDecision }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const batch = loadBatches(deps, projectId).find((b) => b.id === batchId);
  if (!batch) return err('NOT_FOUND', `Rolling QC batch not found (id: ${batchId}).`);
  const item = batch.items.find((it) => it.recordId === recordId);
  if (!item) return err('NOT_FOUND', `Record ${recordId} is not in Rolling QC batch ${batchId}.`);
  if (item.humanDecision !== 'INCLUDE' || item.aiDecision !== 'EXCLUDE') {
    return err('VALIDATION_ERROR', 'Only false negatives (Human INCLUDE vs AI EXCLUDE) can be promoted.');
  }
  if (batch.stage !== 'STAGE_1' && batch.stage !== 'STAGE_2') {
    return err('VALIDATION_ERROR', `Cannot promote screening decision for ${batch.stage}.`);
  }
  const activePv = deps.protocols ? selectActiveProtocolVersion(deps.protocols.listByProject(projectId)) : null;
  const nowIso = deps.clock.nowIso();
  const decision: HumanDecision = {
    id: nextId(deps), projectId, recordId, stage: batch.stage, mode: 'STANDARD', sampleId: null,
    decision: 'INCLUDE', primaryCode: null, allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: rationale?.trim() || item.humanRationale || `Promoted from Rolling QC batch (${batch.seed})`,
    protocolVersionId: activePv?.id ?? null, createdAt: nowIso,
  };
  deps.screening.insertHumanDecision(projectId, decision);
  if (deps.hitlDecisions) mirrorHumanScreeningToHitl(deps, projectId, decision, activePv?.id ?? null);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps), eventType: 'ROLLING_QC_FN_PROMOTED', entityType: 'human_decision', entityId: decision.id,
    payloadJson: JSON.stringify({ batchId, recordId, stage: batch.stage }), createdAt: nowIso,
  });
  return ok({ decision });
}
