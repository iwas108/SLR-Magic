import {
  normalizeBinaryDecisionLabel,
  type GroundTruthBinaryLabel,
  type GroundTruthStage,
} from '@/domain/prompt-lab/ground-truth-types';
import { err, ok, type Result } from '@/domain/shared/result';

export type EdgeCaseSource =
  | 'MANUAL_PIN'
  | 'PROMPT_LAB_FAILURE'
  | 'CONSISTENCY_DISAGREEMENT'
  | 'HUMAN_AI_CONFLICT'
  | 'TRAP_FINDER';

export type EdgeCaseSeverity = 'HIGH' | 'MEDIUM' | 'LOW';

export interface EdgeCaseEntry {
  readonly id: string;
  readonly projectId: string;
  readonly recordId?: string | null;
  readonly stage: GroundTruthStage;
  readonly title: string;
  readonly abstract: string;
  readonly expectedDecision?: GroundTruthBinaryLabel | null;
  readonly source: EdgeCaseSource;
  readonly severity: EdgeCaseSeverity;
  readonly tags: readonly string[];
  readonly reason: string;
  readonly pinnedAt: string;
}

const VALID_STAGES = new Set<GroundTruthStage>(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4']);
const VALID_SOURCES = new Set<EdgeCaseSource>([
  'MANUAL_PIN', 'PROMPT_LAB_FAILURE', 'CONSISTENCY_DISAGREEMENT', 'HUMAN_AI_CONFLICT', 'TRAP_FINDER',
]);
const SEVERITY_RANK: Readonly<Record<EdgeCaseSeverity, number>> = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export function formatEdgeCaseSourceLabel(source: EdgeCaseSource): string {
  switch (source) {
    case 'MANUAL_PIN': return 'Manual pin';
    case 'PROMPT_LAB_FAILURE': return 'Prompt Lab failure';
    case 'CONSISTENCY_DISAGREEMENT': return 'Model disagreement';
    case 'HUMAN_AI_CONFLICT': return 'Human vs AI conflict';
    case 'TRAP_FINDER': return 'Boundary trap finder';
  }
}

export function formatEdgeCaseSeverityLabel(severity: EdgeCaseSeverity): string {
  switch (severity) {
    case 'HIGH': return 'High';
    case 'MEDIUM': return 'Medium';
    case 'LOW': return 'Low';
  }
}

export function validateEdgeCaseEntry(
  raw: unknown,
  projectId: string,
  fallbackId: string,
  nowIso: string
): Result<EdgeCaseEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return err('VALIDATION_ERROR', 'Edge-case entry must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const entryProj = typeof obj.projectId === 'string' && obj.projectId.trim() ? obj.projectId.trim() : projectId;
  if (entryProj !== projectId) {
    return err('VALIDATION_ERROR', 'Edge-case entry projectId mismatch.');
  }
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) return err('VALIDATION_ERROR', 'Edge-case title is required.');

  const stage = typeof obj.stage === 'string' && VALID_STAGES.has(obj.stage as GroundTruthStage)
    ? (obj.stage as GroundTruthStage)
    : 'STAGE_1';
  const source = typeof obj.source === 'string' && VALID_SOURCES.has(obj.source as EdgeCaseSource)
    ? (obj.source as EdgeCaseSource)
    : 'MANUAL_PIN';
  const severity: EdgeCaseSeverity =
    obj.severity === 'HIGH' || obj.severity === 'MEDIUM' || obj.severity === 'LOW'
      ? obj.severity
      : 'MEDIUM';
  const expectedDecision = obj.expectedDecision !== undefined && obj.expectedDecision !== null && obj.expectedDecision !== ''
    ? normalizeBinaryDecisionLabel(obj.expectedDecision)
    : null;
  if (obj.expectedDecision !== undefined && obj.expectedDecision !== null && obj.expectedDecision !== '' && !expectedDecision) {
    return err('VALIDATION_ERROR', 'Invalid expected decision on edge case.');
  }
  const tags = Array.isArray(obj.tags)
    ? Array.from(new Set(obj.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim())))
    : [];
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : fallbackId;
  return ok({
    id,
    projectId,
    recordId: typeof obj.recordId === 'string' && obj.recordId.trim() ? obj.recordId.trim() : null,
    stage,
    title,
    abstract: typeof obj.abstract === 'string' ? obj.abstract.trim() : '',
    expectedDecision,
    source,
    severity,
    tags,
    reason: typeof obj.reason === 'string' && obj.reason.trim() ? obj.reason.trim() : 'Pinned for edge-case regression testing',
    pinnedAt: typeof obj.pinnedAt === 'string' && obj.pinnedAt ? obj.pinnedAt : nowIso,
  });
}

function edgeCaseDedupeKey(entry: EdgeCaseEntry): string {
  if (entry.recordId && entry.recordId.trim()) {
    return `${entry.stage}::rec::${entry.recordId.trim()}`;
  }
  return `${entry.stage}::title::${entry.title.trim().toLowerCase()}`;
}

export function dedupeEdgeCases(
  existing: readonly EdgeCaseEntry[],
  incoming: readonly EdgeCaseEntry[]
): { readonly merged: EdgeCaseEntry[]; readonly addedCount: number } {
  const byKey = new Map<string, EdgeCaseEntry>();
  for (const item of existing) {
    byKey.set(edgeCaseDedupeKey(item), item);
  }
  let addedCount = 0;
  for (const cand of incoming) {
    const key = edgeCaseDedupeKey(cand);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, cand);
      addedCount += 1;
    } else {
      const mergedTags = Array.from(new Set([...prev.tags, ...cand.tags]));
      const bestSeverity = SEVERITY_RANK[cand.severity] > SEVERITY_RANK[prev.severity]
        ? cand.severity
        : prev.severity;
      byKey.set(key, {
        ...prev,
        severity: bestSeverity,
        expectedDecision: prev.expectedDecision ?? cand.expectedDecision ?? null,
        abstract: prev.abstract || cand.abstract,
        tags: mergedTags,
      });
    }
  }
  return { merged: Array.from(byKey.values()), addedCount };
}
