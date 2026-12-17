import { and, desc, eq } from 'drizzle-orm';
import type Database from 'better-sqlite3';
import { computeEffectiveRetrievalState } from '@/domain/fulltext/fulltext-rules';
import { computeRecordProvenanceMap } from '@/domain/identification/prisma-accounting';
import type { CanonicalRecord, ImportBatch, RecordSource, SearchEntry } from '@/domain/identification/types';
import type {
  FulltextExclusionExportRow,
  IncludedStudyExportRow,
  RetrievalLogExportRow,
} from '@/domain/reporting/additional-exports';
import { selectCodingOfRecordRows } from '@/domain/coding/queue-filters';
import { computeEffectiveScreeningStatus, isStage1IncludedFinal, isStage2IncludedFinal } from '@/domain/screening/effective-status';
import type { EffectiveScreeningStatus } from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import {
  importBatchesTable,
  protocolVersionsTable,
  recordsTable,
  recordSourcesTable,
  searchesTable,
} from '../db/schema';
import type { ReportingExportSnapshotData } from './reporting-export-snapshot';
import { queryScreeningContext } from './reporting-queries';
import { buildScreeningIndex } from './reporting-screening-index';

export function isRetrievalLogCandidate(s1: EffectiveScreeningStatus): boolean {
  return isStage1IncludedFinal(s1);
}

export function isFulltextExclusionCandidate(
  s1: EffectiveScreeningStatus,
  s2: EffectiveScreeningStatus
): boolean {
  return (
    isStage1IncludedFinal(s1) &&
    s2.outcomeStatus !== 'NOT_ASSESSED' &&
    s2.effectiveDecision === 'EXCLUDE' &&
    !s2.needsHuman
  );
}

export function isIncludedStudyCandidate(
  s1: EffectiveScreeningStatus,
  s2: EffectiveScreeningStatus
): boolean {
  return (
    isStage1IncludedFinal(s1) &&
    s2.outcomeStatus !== 'NOT_ASSESSED' &&
    s2.effectiveDecision === 'INCLUDE'
  );
}

export function isRmnSynthesisCandidate(
  rec: { readonly id: string; readonly primaryStudyRecordId?: string | null },
  s1: EffectiveScreeningStatus,
  s2: EffectiveScreeningStatus,
  codingMap: ReadonlyMap<string, unknown>,
  excludeRecordIds?: ReadonlySet<string>
): boolean {
  if (excludeRecordIds?.has(rec.id)) return false;
  if (rec.primaryStudyRecordId !== null && rec.primaryStudyRecordId !== undefined) return false;
  if (s1.effectiveDecision !== 'INCLUDE') return false;
  if (!isStage2IncludedFinal(s2)) return false;
  return codingMap.has(rec.id);
}

export { selectCodingOfRecordRows };

function loadBaseContext(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  sqlite?: Database.Database,
  snapshot?: ReportingExportSnapshotData
) {
  if (snapshot) {
    return {
      canonicalRecords: snapshot.canonicalRecords as unknown as CanonicalRecord[],
      provMap: snapshot.provMap,
      ctx: snapshot.ctx,
      idx: snapshot.idx,
    };
  }
  const allRecords = db.select({
    id: recordsTable.id, projectId: recordsTable.projectId, canonicalIntoId: recordsTable.canonicalIntoId,
    primaryStudyRecordId: recordsTable.primaryStudyRecordId, dbRecordId: recordsTable.dbRecordId,
    title: recordsTable.title, authors: recordsTable.authors, year: recordsTable.year, venue: recordsTable.venue, doi: recordsTable.doi,
  }).from(recordsTable).where(eq(recordsTable.projectId, projectId)).all() as unknown as CanonicalRecord[];
  const canonicalRecords = allRecords.filter((r) => r.canonicalIntoId === null);
  const searches = db.select().from(searchesTable).where(eq(searchesTable.projectId, projectId)).all() as unknown as SearchEntry[];
  const batches = db.select().from(importBatchesTable).where(eq(importBatchesTable.projectId, projectId)).all() as unknown as ImportBatch[];
  const sources = db.select({
    id: recordSourcesTable.id, batchId: recordSourcesTable.batchId, recordId: recordSourcesTable.recordId, status: recordSourcesTable.status, matchedBy: recordSourcesTable.matchedBy,
  }).from(recordSourcesTable).where(eq(recordSourcesTable.projectId, projectId)).all() as unknown as RecordSource[];
  const provMap = computeRecordProvenanceMap({ searches, batches, records: allRecords, recordSources: sources });
  const ctx = queryScreeningContext(db, projectId, protocolVersionId, sqlite, { skipQuoteChecks: true });
  const idx = buildScreeningIndex(ctx);
  return { canonicalRecords, provMap, ctx, idx };
}

export function queryIncludedStudiesData(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  sqlite?: Database.Database,
  excludeCodedRecordIds?: ReadonlySet<string>,
  snapshot?: ReportingExportSnapshotData
): IncludedStudyExportRow[] {
  const { canonicalRecords, provMap, ctx, idx } = loadBaseContext(db, projectId, protocolVersionId, sqlite, snapshot);
  const codedIds = new Set(ctx.codedRows.map((c) => c.recordId));
  const companionsByPrimary = new Map<string, string[]>();
  for (const r of canonicalRecords) {
    if (r.primaryStudyRecordId) {
      const list = companionsByPrimary.get(r.primaryStudyRecordId) ?? [];
      list.push(r.id);
      companionsByPrimary.set(r.primaryStudyRecordId, list);
    }
  }

  const rows: IncludedStudyExportRow[] = [];
  for (const rec of canonicalRecords) {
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
    if (!isIncludedStudyCandidate(s1, s2)) continue;

    const s3 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s3ResByRec.get(rec.id) ?? [],
      humanDecisions: idx.s3HumByRec.get(rec.id) ?? [],
    });

    const isCompanion = Boolean(rec.primaryStudyRecordId);
    const primaryStudyRecordId = rec.primaryStudyRecordId ?? rec.id;
    const stage4Coded: IncludedStudyExportRow['stage4Coded'] = isCompanion
      ? 'COMPANION_OF_PRIMARY'
      : excludeCodedRecordIds?.has(rec.id)
        ? 'BLIND_LOCKED'
        : codedIds.has(rec.id)
          ? 'YES'
          : 'NO';

    rows.push({
      recordId: rec.id,
      shortId: rec.id.slice(-8),
      citationKey: rec.dbRecordId ?? rec.id.slice(-8),
      identificationArm: provMap.get(rec.id)?.firstPrimaryPrismaColumn ?? 'DATABASES',
      reportRole: isCompanion ? 'COMPANION' : 'PRIMARY',
      primaryStudyRecordId,
      companionRecordIds: isCompanion ? [] : (companionsByPrimary.get(rec.id) ?? []),
      title: rec.title,
      authors: rec.authors || null,
      year: rec.year ?? null,
      venue: rec.venue ?? null,
      doi: rec.doi ?? null,
      qaTotal: isCompanion ? null : (s3.effectiveQaTotal ?? null),
      qaBand: isCompanion ? null : (s3.effectiveQaBand ?? null),
      stage4Coded,
    });
  }

  return rows;
}

export function queryFulltextExclusionsData(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  sqlite?: Database.Database,
  snapshot?: ReportingExportSnapshotData
): FulltextExclusionExportRow[] {
  const { canonicalRecords, provMap, idx } = loadBaseContext(db, projectId, protocolVersionId, sqlite, snapshot);
  const titleByCode = new Map<string, string>();
  if (snapshot) {
    for (const c of snapshot.protocolCriteria) {
      titleByCode.set(c.code.toUpperCase(), c.title.trim());
    }
  } else {
    const protoRow = protocolVersionId
      ? db
          .select({ criteriaJson: protocolVersionsTable.criteriaJson })
          .from(protocolVersionsTable)
          .where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.id, protocolVersionId)))
          .get()
      : db
          .select({ criteriaJson: protocolVersionsTable.criteriaJson })
          .from(protocolVersionsTable)
          .where(eq(protocolVersionsTable.projectId, projectId))
          .orderBy(desc(protocolVersionsTable.createdAt))
          .limit(1)
          .get();

    if (protoRow?.criteriaJson) {
      try {
        const criteria = JSON.parse(protoRow.criteriaJson) as Array<{ code: string; title: string }>;
        for (const c of criteria) titleByCode.set(c.code.toUpperCase(), c.title.trim());
      } catch { /* ignore */ }
    }
  }

  const rows: FulltextExclusionExportRow[] = [];
  for (const rec of canonicalRecords) {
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
    if (!isFulltextExclusionCandidate(s1, s2)) continue;

    const primaryCode = s2.effectivePrimaryCode ?? 'NONE';
    const critTitle = titleByCode.get(primaryCode.toUpperCase());
    rows.push({
      recordId: rec.id,
      shortId: rec.id.slice(-8),
      identificationArm: provMap.get(rec.id)?.firstPrimaryPrismaColumn ?? 'DATABASES',
      title: rec.title,
      authors: rec.authors || null,
      year: rec.year ?? null,
      doi: rec.doi ?? null,
      primaryReasonCode: primaryCode,
      primaryReasonLabel: critTitle ? `${primaryCode} (${critTitle})` : primaryCode,
      allViolatedCodes: s2.effectiveAllCodes,
      effectiveSource: s2.source,
      humanRationale: s2.latestHumanDecision?.rationale ?? '',
    });
  }

  return rows;
}

export function queryRetrievalLogData(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  sqlite?: Database.Database,
  snapshot?: ReportingExportSnapshotData
): RetrievalLogExportRow[] {
  const { canonicalRecords, provMap, idx } = loadBaseContext(db, projectId, protocolVersionId, sqlite, snapshot);
  const rows: RetrievalLogExportRow[] = [];

  for (const rec of canonicalRecords) {
    const s1 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s1ResByRec.get(rec.id) ?? [],
      humanDecisions: idx.s1HumByRec.get(rec.id) ?? [],
    });
    if (!isRetrievalLogCandidate(s1)) continue;

    const recFiles = idx.filesByRec.get(rec.id) ?? [];
    const recEvents = idx.eventsByRec.get(rec.id) ?? [];
    const latestFile = recFiles.length > 0 ? recFiles[recFiles.length - 1] : null;
    const decs = latestFile ? (idx.decisionsByFile.get(latestFile.id) ?? []) : [];
    const latestDec = decs.length > 0 ? decs[decs.length - 1] : null;

    const ret = computeEffectiveRetrievalState({
      recordId: rec.id,
      events: recEvents,
      files: recFiles,
      pages: [],
      latestFileDecision: latestDec,
    });
    const hasS2Results = (idx.s2ResByRec.get(rec.id)?.length ?? 0) > 0;
    const retrievalStatus = hasS2Results && ret.status !== 'RETRIEVED' ? 'RETRIEVED' : ret.status;
    const notRetrievedReason = retrievalStatus === 'RETRIEVED' ? '' : (ret.notRetrievedReason ?? '');
    const lastEvent = recEvents.length > 0 ? recEvents[recEvents.length - 1] : null;
    rows.push({
      recordId: rec.id,
      shortId: rec.id.slice(-8),
      identificationArm: provMap.get(rec.id)?.firstPrimaryPrismaColumn ?? 'DATABASES',
      title: rec.title,
      year: rec.year ?? null,
      doi: rec.doi ?? null,
      retrievalStatus,
      notRetrievedReason,
      source: lastEvent?.source ?? (latestFile ? 'LOCAL_FOLDER' : ''),
      fileName: latestFile?.fileName ?? '',
      fileSha256: latestFile?.fileSha256 ?? '',
      lastEventAt: lastEvent?.createdAt ?? latestFile?.createdAt ?? '',
    });
  }

  return rows;
}
