import { and, asc, eq } from 'drizzle-orm';
import type Database from 'better-sqlite3';
import { computeEffectiveRetrievalState } from '@/domain/fulltext/fulltext-rules';
import { computeRecordProvenanceMap } from '@/domain/identification/prisma-accounting';
import type { CanonicalRecord, ImportBatch, RecordSource, SearchEntry } from '@/domain/identification/types';
import { deriveScreeningFinalStatus, type ScreeningLongRow } from '@/domain/reporting/replication-bundle';
import type { SearchAndImportLogRow } from '@/domain/reporting/synthesis-exports';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import type { DrizzleDb } from '../db/connection';
import { auditEventsTable, importBatchesTable, recordsTable, recordSourcesTable, searchesTable } from '../db/schema';
import type { ReportingExportSnapshotData, SlimExportRecord } from './reporting-export-snapshot';
import { queryScreeningContext } from './reporting-queries';
import { buildScreeningIndex } from './reporting-screening-index';

export function queryScreeningLongStandalone(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  sqlite?: Database.Database
): ScreeningLongRow[] {
  const allRecords = db
    .select({
      id: recordsTable.id, projectId: recordsTable.projectId, canonicalIntoId: recordsTable.canonicalIntoId,
      primaryStudyRecordId: recordsTable.primaryStudyRecordId, dbRecordId: recordsTable.dbRecordId,
      title: recordsTable.title, authors: recordsTable.authors, year: recordsTable.year,
      venue: recordsTable.venue, doi: recordsTable.doi, createdAt: recordsTable.createdAt,
    })
    .from(recordsTable)
    .where(eq(recordsTable.projectId, projectId))
    .orderBy(asc(recordsTable.createdAt))
    .all() as SlimExportRecord[];
  const canonicalRecords = allRecords.filter((r) => r.canonicalIntoId === null);
  const searches = db.select().from(searchesTable).where(eq(searchesTable.projectId, projectId)).all() as unknown as SearchEntry[];
  const batches = db.select().from(importBatchesTable).where(eq(importBatchesTable.projectId, projectId)).all() as unknown as ImportBatch[];
  const sources = db
    .select({ id: recordSourcesTable.id, batchId: recordSourcesTable.batchId, recordId: recordSourcesTable.recordId, status: recordSourcesTable.status, matchedBy: recordSourcesTable.matchedBy })
    .from(recordSourcesTable)
    .where(eq(recordSourcesTable.projectId, projectId))
    .all() as unknown as RecordSource[];
  const provMap = computeRecordProvenanceMap({ searches, batches, records: allRecords as unknown as CanonicalRecord[], recordSources: sources });
  const manualDoiEvents = db
    .select({ entityId: auditEventsTable.entityId })
    .from(auditEventsTable)
    .where(and(eq(auditEventsTable.projectId, projectId), eq(auditEventsTable.eventType, 'RECORD_DOI_EDITED')))
    .all();
  const manualDoiIds = new Set(manualDoiEvents.map((e) => e.entityId));
  const ctx = queryScreeningContext(db, projectId, protocolVersionId, sqlite);
  const idx = buildScreeningIndex(ctx);
  return projectScreeningLongFromSnapshot({
    projectId, protocolVersionId, searches, batches, records: allRecords, canonicalRecords,
    recordSources: sources, provMap, manualDoiIds, ctx, idx,
    protocolCriteria: [], stageSources: { s1: '', s2: '', s3: '', s4: '' },
    uncountedProtocolRuns: [], hasMultipleProtocolVersions: false, hasNoFrozenProtocolVersion: false,
  });
}

export function projectSearchAndImportLogFromSnapshot(
  snap: ReportingExportSnapshotData
): SearchAndImportLogRow[] {
  const searchMap = new Map(snap.searches.map((s) => [s.id, s]));
  const result: SearchAndImportLogRow[] = [];
  for (const b of snap.batches) {
    const search = searchMap.get(b.searchId);
    if (search) result.push({ search, batch: b });
  }
  return result;
}

export function projectScreeningLongFromSnapshot(
  snap: ReportingExportSnapshotData
): ScreeningLongRow[] {
  const { canonicalRecords, provMap, manualDoiIds, idx } = snap;
  return canonicalRecords.map((rec) => {
    const identificationArm = provMap.get(rec.id)?.firstPrimaryPrismaColumn ?? 'DATABASES';
    const s1 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s1ResByRec.get(rec.id) ?? [],
      humanDecisions: idx.s1HumByRec.get(rec.id) ?? [],
    });
    const recFiles = idx.filesByRec.get(rec.id) ?? [];
    const latestFile = recFiles.length > 0 ? recFiles[recFiles.length - 1] : null;
    const decs = latestFile ? (idx.decisionsByFile.get(latestFile.id) ?? []) : [];
    const latestDecision = decs.length > 0 ? decs[decs.length - 1] : null;
    const ret = computeEffectiveRetrievalState({
      recordId: rec.id,
      events: idx.eventsByRec.get(rec.id) ?? [],
      files: recFiles,
      pages: [],
      latestFileDecision: latestDecision,
    });
    const s2 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s2ResByRec.get(rec.id) ?? [],
      humanDecisions: idx.s2HumByRec.get(rec.id) ?? [],
    });
    const s3 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s3ResByRec.get(rec.id) ?? [],
      humanDecisions: idx.s3HumByRec.get(rec.id) ?? [],
    });

    const s1NotAssessed = s1.source !== 'HUMAN' && s1.outcomeStatus === 'NOT_ASSESSED';
    const s2NotAssessed = s2.source !== 'HUMAN' && s2.outcomeStatus === 'NOT_ASSESSED';
    const s3NotAssessed = s3.source !== 'HUMAN' && s3.outcomeStatus === 'NOT_ASSESSED';
    const finalStatus = deriveScreeningFinalStatus({
      stage1Decision: s1NotAssessed ? 'NOT_ASSESSED' : s1.effectiveDecision,
      retrievalStatus: ret.status,
      notRetrievedReason: ret.notRetrievedReason,
      stage2Decision: s2NotAssessed ? 'NOT_ASSESSED' : s2.effectiveDecision,
      stage2NeedsHuman: s2.needsHuman,
    });

    const s1QuoteChecks = s1NotAssessed ? [] : (s1.latestStageResult?.quoteChecks ?? []);
    const primaryQuoteCheck =
      (s1.effectivePrimaryCode
        ? s1QuoteChecks.find(
            (qc) => qc.criterionCode === s1.effectivePrimaryCode && qc.quote.trim().length > 0
          )
        : undefined) ?? s1QuoteChecks.find((qc) => qc.quote.trim().length > 0);
    const rowOutcomeStatus =
      s2NotAssessed || s1NotAssessed || s3NotAssessed
        ? 'NOT_ASSESSED'
        : s1.source !== 'UNSCREENED' || s2.source !== 'UNSCREENED' || s3.source !== 'UNSCREENED'
          ? 'ASSESSED'
          : null;
    const technicalErrorCode = s2.errorCode ?? s1.errorCode ?? s3.errorCode ?? null;

    return {
      recordId: rec.id,
      identificationArm,
      title: rec.title,
      authors: rec.authors || null,
      year: rec.year,
      doi: rec.doi,
      doiSource: manualDoiIds.has(rec.id) ? 'MANUAL' : (rec.doi ? 'IMPORTED' : null),
      stage1Decision: s1NotAssessed ? 'NOT_ASSESSED' : s1.effectiveDecision,
      stage1Reason: s1NotAssessed ? (s1.errorCode ?? null) : s1.effectivePrimaryCode,
      stage1Quote: s1NotAssessed ? null : (primaryQuoteCheck?.quote ?? null),
      stage2Decision: s2NotAssessed ? 'NOT_ASSESSED' : s2.effectiveDecision,
      stage2Reason: s2NotAssessed ? (s2.errorCode ?? null) : s2.effectivePrimaryCode,
      stage3Decision: s3NotAssessed ? 'NOT_ASSESSED' : s3.effectiveDecision,
      stage3QaBand: s3NotAssessed ? null : (s3.effectiveQaBand ?? null),
      finalStatus: finalStatus.code,
      finalStatusLabel: finalStatus.label,
      outcomeStatus: rowOutcomeStatus,
      technicalErrorCode,
    };
  });
}
