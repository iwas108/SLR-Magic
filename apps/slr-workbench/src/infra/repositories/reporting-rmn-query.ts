import type Database from 'better-sqlite3';
import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { selectCodingOfRecordRows } from '@/domain/coding/queue-filters';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { RmnSynthesisRow } from '@/domain/reporting/synthesis-exports';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import type { DrizzleDb } from '../db/connection';
import { codingRecordsTable, recordsTable } from '../db/schema';
import type { ReportingExportSnapshotData } from './reporting-export-snapshot';
import { isRmnSynthesisCandidate } from './reporting-additional-exports-query';
import { queryScreeningContext } from './reporting-queries';
import { buildScreeningIndex } from './reporting-screening-index';

export function queryRmnSynthesisData(
  db: DrizzleDb,
  projectId: string,
  sqlite?: Database.Database,
  excludeRecordIds?: ReadonlySet<string>,
  protocolVersionId?: string,
  snapshot?: ReportingExportSnapshotData
): readonly RmnSynthesisRow[] {
  const records = snapshot
    ? (snapshot.canonicalRecords as unknown as CanonicalRecord[])
    : (db
        .select({
          id: recordsTable.id,
          projectId: recordsTable.projectId,
          canonicalIntoId: recordsTable.canonicalIntoId,
          primaryStudyRecordId: recordsTable.primaryStudyRecordId,
          title: recordsTable.title,
          authors: recordsTable.authors,
          year: recordsTable.year,
          doi: recordsTable.doi,
        })
        .from(recordsTable)
        .where(and(eq(recordsTable.projectId, projectId), isNull(recordsTable.canonicalIntoId)))
        .all() as unknown as CanonicalRecord[]);
  const codingRecords = db
    .select()
    .from(codingRecordsTable)
    .where(
      and(
        eq(codingRecordsTable.projectId, projectId),
        isNull(codingRecordsTable.supersededBy),
        inArray(codingRecordsTable.status, ['VALID', 'VALID_WITH_FLAGS']),
        or(isNull(codingRecordsTable.codingRole), ne(codingRecordsTable.codingRole, 'BLIND_CORE_CHECK'))
      )
    )
    .all();
  const codingMap = selectCodingOfRecordRows(codingRecords, null);
  const idx = snapshot
    ? snapshot.idx
    : buildScreeningIndex(queryScreeningContext(db, projectId, protocolVersionId, sqlite, { skipQuoteChecks: true }));
  const results: RmnSynthesisRow[] = [];

  for (const rec of records) {
    const s1 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s1ResByRec.get(rec.id) ?? [],
      humanDecisions: idx.s1HumByRec.get(rec.id) ?? [],
    });
    const s2 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s2ResByRec.get(rec.id) ?? [],
      humanDecisions: idx.s2HumByRec.get(rec.id) ?? [],
    });
    if (!isRmnSynthesisCandidate(rec, s1, s2, codingMap, excludeRecordIds)) continue;
    const c = codingMap.get(rec.id);
    if (!c) continue;

    let derived: Record<string, unknown> = {};
    try {
      derived = typeof c.derivedJson === 'string' ? JSON.parse(c.derivedJson) : (c.derivedJson ?? {});
    } catch {
      derived = {};
    }

    results.push({
      recordId: rec.id,
      studyId: rec.primaryStudyRecordId ?? rec.id,
      title: rec.title,
      authors: rec.authors || null,
      year: rec.year,
      doi: rec.doi,
      statusLatency: String(derived.status_LATENCY ?? 'N'),
      statusMemory: String(derived.status_MEMORY ?? 'N'),
      statusEnergy: String(derived.status_ENERGY ?? 'N'),
      statusThermal: String(derived.status_THERMAL ?? 'N'),
      statusNetwork: String(derived.status_NETWORK ?? 'N'),
      statusComputeUtil: String(derived.status_COMPUTE_UTIL ?? 'N'),
      statusSizeMass: String(derived.status_SIZE_MASS ?? 'N'),
      lowestTwinTier: derived.lowest_twin_tier ? String(derived.lowest_twin_tier) : null,
      agriLabel: derived.agri_label ? String(derived.agri_label) : null,
      fullFootprint: typeof derived.full_footprint === 'boolean' ? derived.full_footprint : null,
      hilFlag: typeof derived.hil_flag === 'boolean' ? derived.hil_flag : null,
    });
  }

  return results;
}
