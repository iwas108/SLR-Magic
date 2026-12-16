import type Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { RUNTIME_DIMENSIONS_V2 } from '@/domain/coding/derive-v2-constants';
import { resolveStageSourceChain } from '@/domain/protocol/protocol-lineage-chain';
import type { RmnDimensionCounts, RmnDimensionKey, RmnTriplet } from '@/domain/reporting/types';
import type { DrizzleDb } from '../db/connection';
import * as schema from '../db/schema';
import { SqliteProtocolRepository } from './protocol-repository';

export function getStageSources(
  sqlite: Database.Database | undefined,
  db: DrizzleDb | undefined,
  projectId: string,
  protocolVersionId?: string
): {
  s1: string;
  s2: string;
  s3: string;
  s4: string;
  s1Semver?: string;
  s2Semver?: string;
  s3Semver?: string;
  s4Semver?: string;
} {
  if (!protocolVersionId) return { s1: '', s2: '', s3: '', s4: '' };
  try {
    const resolvedDb = db ?? (sqlite ? drizzle(sqlite, { schema }) : undefined);
    if (resolvedDb) {
      const repo = new SqliteProtocolRepository(resolvedDb);
      const findById = (id: string) => repo.findById(projectId, id);
      const s1 = resolveStageSourceChain(findById, protocolVersionId, 'STAGE_1');
      const s2 = resolveStageSourceChain(findById, protocolVersionId, 'STAGE_2');
      const s3 = resolveStageSourceChain(findById, protocolVersionId, 'STAGE_3');
      const s4 = resolveStageSourceChain(findById, protocolVersionId, 'STAGE_4');
      return {
        s1: s1.sourceVersionId,
        s2: s2.sourceVersionId,
        s3: s3.sourceVersionId,
        s4: s4.sourceVersionId,
        s1Semver: s1.sourceSemver || undefined,
        s2Semver: s2.sourceSemver || undefined,
        s3Semver: s3.sourceSemver || undefined,
        s4Semver: s4.sourceSemver || undefined,
      };
    }
  } catch { /* ignore */ }
  return { s1: protocolVersionId, s2: protocolVersionId, s3: protocolVersionId, s4: protocolVersionId };
}

export function computeIncludedCodedSummary(
  codedRows: ReadonlyArray<{ readonly recordId: string; readonly derivedJson: string | null }>,
  finalIncludedRecordIds: ReadonlySet<string>,
  studyGroupingMap: ReadonlyMap<string, string>,
  excludeCodedRecordIds?: ReadonlySet<string>
): {
  readonly codedRecordIds: Set<string>;
  readonly rmnDimensionCounts: RmnDimensionCounts;
  readonly rmnLatencyCounts: RmnTriplet;
} {
  const dims: Record<RmnDimensionKey, { R: number; M: number; N: number }> = {
    LATENCY: { R: 0, M: 0, N: 0 },
    MEMORY: { R: 0, M: 0, N: 0 },
    ENERGY: { R: 0, M: 0, N: 0 },
    THERMAL: { R: 0, M: 0, N: 0 },
    NETWORK: { R: 0, M: 0, N: 0 },
    COMPUTE_UTIL: { R: 0, M: 0, N: 0 },
  };
  const codedRecordIds = new Set<string>();
  for (const row of codedRows) {
    if (
      !finalIncludedRecordIds.has(row.recordId) ||
      studyGroupingMap.has(row.recordId) ||
      excludeCodedRecordIds?.has(row.recordId)
    ) {
      continue;
    }
    codedRecordIds.add(row.recordId);
    let derived: Record<string, unknown> | null = null;
    try {
      derived = (typeof row.derivedJson === 'string' ? JSON.parse(row.derivedJson) : row.derivedJson) as Record<string, unknown> | null;
    } catch {
      derived = null;
    }
    for (const dim of RUNTIME_DIMENSIONS_V2 as readonly RmnDimensionKey[]) {
      const val = derived?.[`status_${dim}`];
      if (val === 'R') dims[dim].R += 1;
      else if (val === 'M') dims[dim].M += 1;
      else dims[dim].N += 1;
    }
  }
  return {
    codedRecordIds,
    rmnDimensionCounts: dims,
    rmnLatencyCounts: dims.LATENCY,
  };
}
