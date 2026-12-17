import {
  resolveHumanDedupeDecision,
} from '@/domain/identification/fuzzy-dedupe';
import { resolveOverviewCandidatePairs } from './dedupe-candidate-helpers';
import { computePrismaIdentification } from '@/domain/identification/prisma-accounting';
import {
  computeRecordProvenanceMap,
  resolveRootCanonicalId,
} from '@/domain/identification/record-provenance';
import type {
  DedupeDecision,
  ReferenceDecision,
} from '@/domain/identification/types';
import { matchesRecordSearchQuery } from '@/domain/shared/record-search';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  DuplicateCandidateDto,
  IdentificationOverviewDto,
  IdentificationUseCaseDeps,
  RecordDetailDto,
  RecordFilterInput,
  RecordListItemDto,
} from './identification-dto';

export type {
  DuplicateCandidateDto,
  IdentificationOverviewDto,
  RecordDetailDto,
  RecordFilterInput,
  RecordListItemDto,
} from './identification-dto';

function nextId(deps: IdentificationUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function getIdentificationOverview(
  deps: IdentificationUseCaseDeps,
  projectId: string
): Result<IdentificationOverviewDto> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const searches = deps.identification.listSearches(projectId);
  const batches = deps.identification.listBatches(projectId);
  const records = deps.identification.listRecords(projectId);
  const recordSources = deps.identification.listRecordSources(projectId);
  const dedupeDecisions = deps.identification.listDedupeDecisions(projectId);

  const prismaReport = computePrismaIdentification({
    searches,
    batches,
    records,
    recordSources,
  });
  const provMap = computeRecordProvenanceMap({
    searches,
    batches,
    records,
    recordSources,
  });
  const recById = new Map(records.map((r) => [r.id, r]));
  const rawCandidates = resolveOverviewCandidatePairs(
    deps,
    projectId,
    records,
    dedupeDecisions
  );

  const duplicateCandidates: DuplicateCandidateDto[] = rawCandidates.map(
    (cand) => ({
      recordA: recById.get(cand.recordAId)!,
      recordB: recById.get(cand.recordBId)!,
      provenanceA: provMap.get(cand.recordAId)!,
      provenanceB: provMap.get(cand.recordBId)!,
      similarityScore: cand.similarityScore,
      latestDecision: null,
    })
  );

  return ok({
    searches,
    batches,
    prismaReport,
    duplicateCandidates,
    dedupeDecisions,
  });
}

export function resolveDuplicatePair(
  deps: IdentificationUseCaseDeps,
  projectId: string,
  input: {
    readonly recordAId: string;
    readonly recordBId: string;
    readonly action: 'MERGE_B_INTO_A' | 'MERGE_A_INTO_B' | 'KEEP_SEPARATE' | 'SPLIT';
    readonly reason: string;
  }
): Result<{ readonly decision: DedupeDecision }> {
  const recordA = deps.identification.findRecordById(
    projectId,
    input.recordAId
  );
  const recordB = deps.identification.findRecordById(
    projectId,
    input.recordBId
  );
  if (!recordA || !recordB) {
    return err('NOT_FOUND', 'One or both records were not found.');
  }

  const nowIso = deps.clock.nowIso();
  const decisionId = nextId(deps);
  const resolved = resolveHumanDedupeDecision({
    projectId,
    decisionId,
    nowIso,
    recordA,
    recordB,
    action: input.action,
    reason: input.reason,
  });
  if (!resolved.ok) return resolved;

  if (resolved.value.updatedRecordA) {
    deps.identification.updateRecord(projectId, resolved.value.updatedRecordA);
  }
  if (resolved.value.updatedRecordB) {
    deps.identification.updateRecord(projectId, resolved.value.updatedRecordB);
  }
  deps.identification.insertDedupeDecision(projectId, resolved.value.decision);

  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: `DEDUPE_${input.action}`,
    entityType: 'dedupe_decision',
    entityId: decisionId,
    payloadJson: JSON.stringify({
      recordAId: recordA.id,
      recordBId: recordB.id,
      action: input.action,
      reason: resolved.value.decision.reason,
    }),
    createdAt: nowIso,
  });

  return ok({ decision: resolved.value.decision });
}

export function listProjectRecords(
  deps: IdentificationUseCaseDeps,
  projectId: string,
  filter: RecordFilterInput = {}
): Result<{
  readonly records: readonly RecordListItemDto[];
  readonly totalCanonical: number;
  readonly totalMerged: number;
  readonly benchmarkCount: number;
}> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const allRecords = deps.identification.listRecords(projectId);
  const recordSources = deps.identification.listRecordSources(projectId);
  const batches = deps.identification.listBatches(projectId);
  const searches = deps.identification.listSearches(projectId);
  const allTags = deps.identification.listRecordTags(projectId);
  const allRefs = deps.identification.listReferenceDecisions(projectId);

  const provMap = computeRecordProvenanceMap({
    searches,
    batches,
    records: allRecords,
    recordSources,
  });
  const recordById = new Map(allRecords.map((r) => [r.id, r]));

  const tagsByRec = new Map<string, string[]>();
  for (const t of allTags) {
    const arr = tagsByRec.get(t.recordId) ?? [];
    arr.push(t.tag);
    tagsByRec.set(t.recordId, arr);
  }

  const refsByRec = new Map<string, ReferenceDecision[]>();
  for (const ref of allRefs) {
    const arr = refsByRec.get(ref.recordId) ?? [];
    arr.push(ref);
    refsByRec.set(ref.recordId, arr);
  }

  const queryNorm = (filter.query ?? '').trim().toLowerCase();
  const statusFilter = filter.status ?? 'CANONICAL';

  const enriched: RecordListItemDto[] = allRecords.map((rec) => {
    const rootId = resolveRootCanonicalId(rec.id, recordById);
    return {
      ...rec,
      provenance: provMap.get(rootId)!,
      tags: tagsByRec.get(rec.id) ?? [],
      referenceDecisions: refsByRec.get(rec.id) ?? [],
    };
  });

  const filtered = enriched.filter((item) => {
    if (statusFilter === 'CANONICAL' && item.canonicalIntoId !== null) return false;
    if (statusFilter === 'MERGED' && item.canonicalIntoId === null) return false;
    if (statusFilter === 'EMPTY_DOI' && (item.canonicalIntoId !== null || (item.doiNorm && item.doiNorm.trim().length > 0))) return false;
    if (filter.sourceDb && filter.sourceDb !== 'ALL' && !item.provenance.foundInDbs.includes(filter.sourceDb)) return false;
    if (filter.searchArm && filter.searchArm !== 'ALL' && !item.provenance.searchArms.includes(filter.searchArm)) return false;
    if (filter.tag && filter.tag !== 'ALL' && !item.tags.includes(filter.tag)) return false;
    if (queryNorm.length > 0 && !matchesRecordSearchQuery(item, filter.query ?? '')) {
      return false;
    }
    return true;
  });

  return ok({
    records: filtered,
    totalCanonical: allRecords.filter((r) => r.canonicalIntoId === null).length,
    totalMerged: allRecords.filter((r) => r.canonicalIntoId !== null).length,
    benchmarkCount: enriched.filter(
      (r) => r.canonicalIntoId === null && r.tags.includes('benchmark')
    ).length,
  });
}

export function getRecordDetail(
  deps: IdentificationUseCaseDeps,
  projectId: string,
  recordId: string
): Result<RecordDetailDto> {
  const record = deps.identification.findRecordById(projectId, recordId);
  if (!record) {
    return err('NOT_FOUND', `Record not found (id: ${recordId}).`);
  }
  const allRecords = deps.identification.listRecords(projectId);
  const allSources = deps.identification.listRecordSources(projectId);
  const batches = deps.identification.listBatches(projectId);
  const searches = deps.identification.listSearches(projectId);
  const allTags = deps.identification.listRecordTags(projectId);
  const refs = deps.identification.listReferenceDecisionsByRecordId(
    projectId,
    recordId
  );
  const allDecisions = deps.identification.listDedupeDecisions(projectId);

  const recordById = new Map(allRecords.map((r) => [r.id, r]));
  const rootId = resolveRootCanonicalId(recordId, recordById);
  const relatedSources = allSources.filter(
    (rs) =>
      rs.recordId !== null &&
      (rs.recordId === recordId ||
        resolveRootCanonicalId(rs.recordId, recordById) === rootId)
  );
  const sourceRows = deps.identification.listSourceRowsByIds(
    projectId,
    relatedSources.map((rs) => rs.sourceRowId)
  );
  const srById = new Map(sourceRows.map((sr) => [sr.id, sr]));
  const batchById = new Map(batches.map((b) => [b.id, b]));
  const searchById = new Map(searches.map((s) => [s.id, s]));
  const provMap = computeRecordProvenanceMap({
    searches,
    batches,
    records: allRecords,
    recordSources: allSources,
  });

  return ok({
    record,
    provenance: provMap.get(rootId)!,
    tags: allTags.filter((t) => t.recordId === recordId).map((t) => t.tag),
    referenceDecisions: refs,
    sourceTrace: relatedSources.map((rs) => {
      const batch = batchById.get(rs.batchId)!;
      return {
        recordSource: rs,
        sourceRow: srById.get(rs.sourceRowId)!,
        batch,
        search: searchById.get(batch.searchId)!,
      };
    }),
    dedupeDecisions: allDecisions.filter(
      (d) => d.recordAId === recordId || d.recordBId === recordId
    ),
  });
}
