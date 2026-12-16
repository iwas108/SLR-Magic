import { isBlindCoreCodingRole, type CodingRecordEntity, type CodingRecordStatus } from './types';

export interface BlindOverwriteRestoreCandidate {
  readonly recordId: string;
  readonly shortId: string;
  readonly title: string;
  readonly fullCodingId: string;
  readonly fullCodingCreatedAt: string;
  readonly fullCodingStatus: CodingRecordStatus;
  readonly fullCodebookVersion: string;
  readonly blindCodingId: string;
  readonly blindCodingCreatedAt: string;
  readonly chainLength: number;
}

function isCompleteHumanStatus(status: CodingRecordStatus): boolean {
  return status === 'VALID' || status === 'VALID_WITH_FLAGS';
}

function findOverwrittenChainTarget(
  start: CodingRecordEntity,
  byId: ReadonlyMap<string, CodingRecordEntity>
): { readonly blindRow: CodingRecordEntity; readonly hops: number } | null {
  const visited = new Set<string>([start.id]);
  let curId = start.supersededBy;
  let hops = 0;

  while (curId) {
    if (visited.has(curId)) return null;
    visited.add(curId);
    const next = byId.get(curId);
    if (!next) return null;
    hops += 1;

    if (isBlindCoreCodingRole(next.codingRole)) {
      let tip = next;
      let nextId = tip.supersededBy;
      while (nextId && !visited.has(nextId)) {
        visited.add(nextId);
        const hop = byId.get(nextId);
        if (!hop || !isBlindCoreCodingRole(hop.codingRole)) break;
        tip = hop;
        hops += 1;
        nextId = tip.supersededBy;
      }
      return { blindRow: tip, hops };
    }

    if (isCompleteHumanStatus(next.status)) {
      return null;
    }
    curId = next.supersededBy;
  }

  return null;
}

export function findBlindOverwrittenFullReviews(
  allCodingRecords: readonly CodingRecordEntity[],
  recordTitleById: ReadonlyMap<string, string>
): readonly BlindOverwriteRestoreCandidate[] {
  const humanByRecord = new Map<string, CodingRecordEntity[]>();
  for (const row of allCodingRecords) {
    if (row.coderType !== 'HUMAN') continue;
    const list = humanByRecord.get(row.recordId) ?? [];
    list.push(row);
    humanByRecord.set(row.recordId, list);
  }

  const candidates: BlindOverwriteRestoreCandidate[] = [];

  for (const [recordId, rows] of humanByRecord) {
    const hasActiveCompleteFull = rows.some(
      (r) =>
        r.supersededBy === null &&
        !isBlindCoreCodingRole(r.codingRole) &&
        isCompleteHumanStatus(r.status)
    );
    if (hasActiveCompleteFull) continue;

    const byId = new Map(rows.map((r) => [r.id, r]));
    let bestMatch: {
      readonly full: CodingRecordEntity;
      readonly blind: CodingRecordEntity;
      readonly hops: number;
    } | null = null;

    for (const r of rows) {
      if (isBlindCoreCodingRole(r.codingRole) || !isCompleteHumanStatus(r.status) || !r.supersededBy) {
        continue;
      }
      const match = findOverwrittenChainTarget(r, byId);
      if (!match) continue;
      if (
        !bestMatch ||
        r.createdAt > bestMatch.full.createdAt ||
        (r.createdAt === bestMatch.full.createdAt && r.id > bestMatch.full.id)
      ) {
        bestMatch = { full: r, blind: match.blindRow, hops: match.hops };
      }
    }

    if (!bestMatch) continue;
    candidates.push({
      recordId,
      shortId: recordId.slice(-8),
      title: recordTitleById.get(recordId) ?? recordId,
      fullCodingId: bestMatch.full.id,
      fullCodingCreatedAt: bestMatch.full.createdAt,
      fullCodingStatus: bestMatch.full.status,
      fullCodebookVersion: bestMatch.full.codebookVersion,
      blindCodingId: bestMatch.blind.id,
      blindCodingCreatedAt: bestMatch.blind.createdAt,
      chainLength: bestMatch.hops,
    });
  }

  candidates.sort((a, b) => a.recordId.localeCompare(b.recordId));
  return candidates;
}
