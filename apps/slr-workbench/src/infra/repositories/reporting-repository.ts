import { and, asc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import type { ReportingExportSnapshot, ReportingRepositoryPort } from '@/application/ports/reporting-ports';
import { sanitizeLocalPathsDeep } from '@/domain/reporting/bundle-security';
import {
  buildReportingExportSnapshot,
  type ReportingExportSnapshotData,
} from './reporting-export-snapshot';
import {
  projectScreeningLongFromSnapshot,
  projectSearchAndImportLogFromSnapshot,
  queryScreeningLongStandalone,
} from './reporting-snapshot-projections';
import { queryRmnSynthesisData } from './reporting-rmn-query';
import type { ComputePrismaFlowInput } from '@/domain/reporting/types';
import type { EvidenceQuoteRow, ScreeningLongRow } from '@/domain/reporting/replication-bundle';
import type { DeduplicationLogRow, RmnSynthesisRow, SearchAndImportLogRow } from '@/domain/reporting/synthesis-exports';
import type { MethodsLogEntry, MethodsLogPdfOptimizationEntry } from '@/domain/reporting/types';
import type { DrizzleDb } from '../db/connection';
import {
  auditEventsTable,
  codingRecordsTable,
  importBatchesTable,
  searchesTable,
} from '../db/schema';
import { queryStage3QualityScoresByRecord } from './reporting-stage3-qa-query';
import { countDeduplicationLogData, queryDeduplicationLogData } from './reporting-dedup-log-query';
import {
  countCanonicalScreeningExports,
  countMethodsLogEntries,
  countScreeningLongData,
  countSearchAndImportLogData,
  getExportCountsCacheMarker,
} from './reporting-export-counts-query';
import {
  queryFulltextExclusionsData,
  queryIncludedStudiesData,
  queryRetrievalLogData,
} from './reporting-additional-exports-query';
import { queryZoteroExportRecords } from './reporting-zotero-query';
import type { ZoteroExportScope } from '@/domain/reporting/zotero-bibtex';
import { queryPrismaFlowData } from './reporting-prisma-query';
import {
  countEvidenceQuotes,
  queryEvidenceQuotes,
  queryMethodsLogEntries,
  queryPdfOptimizationsForMethodsLog,
  queryReplicationCounts,
} from './reporting-queries';
import type { ImportBatch, SearchEntry } from '@/domain/identification/types';

import type Database from 'better-sqlite3';

export class SqliteReportingRepository implements ReportingRepositoryPort {
  constructor(
    private readonly db: DrizzleDb,
    private readonly sqlite?: Database.Database
  ) {}

  getMethodsLogData(projectId: string): readonly MethodsLogEntry[] {
    return queryMethodsLogEntries(this.db, projectId, this.sqlite);
  }

  getPdfOptimizationMethodsLog(projectId: string): readonly MethodsLogPdfOptimizationEntry[] {
    return queryPdfOptimizationsForMethodsLog(this.db, projectId);
  }

  getTechnicalErrorRemediationAudit(projectId: string): readonly Record<string, unknown>[] {
    const rows = this.db.select().from(auditEventsTable)
      .where(and(eq(auditEventsTable.projectId, projectId), eq(auditEventsTable.eventType, 'TECHNICAL_RESULT_REMEDIATED')))
      .orderBy(asc(auditEventsTable.createdAt)).all();
    return rows.map((row) => {
      try {
        return sanitizeLocalPathsDeep({
          auditEventId: row.id,
          createdAt: row.createdAt,
          ...(JSON.parse(row.payloadJson) as Record<string, unknown>),
        }) as Record<string, unknown>;
      } catch {
        return { auditEventId: row.id, createdAt: row.createdAt };
      }
    });
  }

  getReplicationCounts(projectId: string, excludeCodedRecordIds?: ReadonlySet<string>) {
    const base = queryReplicationCounts(this.db, projectId);
    if (!excludeCodedRecordIds || excludeCodedRecordIds.size === 0) return base;
    const rows = this.db.select({ recordId: codingRecordsTable.recordId }).from(codingRecordsTable)
      .where(and(eq(codingRecordsTable.projectId, projectId), isNull(codingRecordsTable.supersededBy), inArray(codingRecordsTable.status, ['VALID', 'VALID_WITH_FLAGS']), or(isNull(codingRecordsTable.codingRole), ne(codingRecordsTable.codingRole, 'BLIND_CORE_CHECK'))))
      .all();
    const visible = new Set(rows.map((r) => r.recordId).filter((id) => !excludeCodedRecordIds.has(id)));
    return { ...base, codedRecords: visible.size };
  }

  getEvidenceQuotesData(projectId: string, excludeStage4RecordIds?: ReadonlySet<string>, activeProtocolVersionId?: string | null): readonly EvidenceQuoteRow[] {
    return queryEvidenceQuotes(this.db, projectId, excludeStage4RecordIds, activeProtocolVersionId, this.sqlite);
  }
  getFastExportCountsData(
    projectId: string,
    protocolVersionId?: string,
    excludeCodedRecordIds?: ReadonlySet<string>,
    snapshot?: ReportingExportSnapshot
  ) {
    const can = countCanonicalScreeningExports(
      this.db,
      projectId,
      protocolVersionId,
      this.sqlite,
      excludeCodedRecordIds,
      snapshot as ReportingExportSnapshotData | undefined
    );
    return {
      searchAndImportLog: countSearchAndImportLogData(this.db, projectId, this.sqlite),
      deduplicationLog: countDeduplicationLogData(this.db, projectId, this.sqlite),
      screeningLong: countScreeningLongData(this.db, projectId, this.sqlite),
      evidenceQuotes: countEvidenceQuotes(this.db, projectId, excludeCodedRecordIds, protocolVersionId, this.sqlite),
      methodsLogEntries: countMethodsLogEntries(this.db, projectId, this.sqlite),
      ...can,
    };
  }
  getExportCountsCacheMarker(projectId: string): string | null { return getExportCountsCacheMarker(this.sqlite, projectId); }

  createExportSnapshot(
    projectId: string,
    protocolVersionId?: string,
    options?: { readonly skipQuoteChecks?: boolean }
  ): ReportingExportSnapshot {
    return buildReportingExportSnapshot(this.db, projectId, protocolVersionId, this.sqlite, options);
  }

  getPrismaFlowData(
    projectId: string,
    protocolVersionId?: string,
    excludeCodedRecordIds?: ReadonlySet<string>,
    snapshot?: ReportingExportSnapshot
  ): ComputePrismaFlowInput {
    return queryPrismaFlowData(
      this.db,
      projectId,
      protocolVersionId,
      this.sqlite,
      excludeCodedRecordIds,
      snapshot as ReportingExportSnapshotData | undefined
    );
  }

  getSearchAndImportLogData(
    projectId: string,
    snapshot?: ReportingExportSnapshot
  ): readonly SearchAndImportLogRow[] {
    if (snapshot) {
      return projectSearchAndImportLogFromSnapshot(snapshot as ReportingExportSnapshotData);
    }
    const searches = this.db
      .select()
      .from(searchesTable)
      .where(eq(searchesTable.projectId, projectId))
      .all() as unknown as SearchEntry[];
    const batches = this.db
      .select()
      .from(importBatchesTable)
      .where(eq(importBatchesTable.projectId, projectId))
      .all() as unknown as ImportBatch[];

    const searchMap = new Map(searches.map((s) => [s.id, s]));
    const result: SearchAndImportLogRow[] = [];

    for (const b of batches) {
      const search = searchMap.get(b.searchId);
      if (search) {
        result.push({ search, batch: b });
      }
    }

    return result;
  }

  getDeduplicationLogData(projectId: string): readonly DeduplicationLogRow[] {
    return queryDeduplicationLogData(this.db, projectId);
  }

  getIncludedStudiesData(
    projectId: string,
    protocolVersionId?: string,
    excludeCodedRecordIds?: ReadonlySet<string>,
    snapshot?: ReportingExportSnapshot
  ) {
    return queryIncludedStudiesData(
      this.db,
      projectId,
      protocolVersionId,
      this.sqlite,
      excludeCodedRecordIds,
      snapshot as ReportingExportSnapshotData | undefined
    );
  }

  getFulltextExclusionsData(
    projectId: string,
    protocolVersionId?: string,
    snapshot?: ReportingExportSnapshot
  ) {
    return queryFulltextExclusionsData(
      this.db,
      projectId,
      protocolVersionId,
      this.sqlite,
      snapshot as ReportingExportSnapshotData | undefined
    );
  }

  getRetrievalLogData(
    projectId: string,
    protocolVersionId?: string,
    snapshot?: ReportingExportSnapshot
  ) {
    return queryRetrievalLogData(
      this.db,
      projectId,
      protocolVersionId,
      this.sqlite,
      snapshot as ReportingExportSnapshotData | undefined
    );
  }

  getZoteroExportRecords(
    projectId: string,
    options: { readonly scope: ZoteroExportScope; readonly protocolVersionId?: string }
  ) {
    return queryZoteroExportRecords(this.db, projectId, options, this.sqlite);
  }

  getRmnSynthesisData(
    projectId: string,
    excludeRecordIds?: ReadonlySet<string>,
    protocolVersionId?: string,
    snapshot?: ReportingExportSnapshot
  ): readonly RmnSynthesisRow[] {
    return queryRmnSynthesisData(
      this.db,
      projectId,
      this.sqlite,
      excludeRecordIds,
      protocolVersionId,
      snapshot as ReportingExportSnapshotData | undefined
    );
  }

  getScreeningLongData(
    projectId: string,
    protocolVersionId?: string,
    snapshot?: ReportingExportSnapshot
  ): readonly ScreeningLongRow[] {
    if (snapshot) {
      return projectScreeningLongFromSnapshot(snapshot as ReportingExportSnapshotData);
    }
    return queryScreeningLongStandalone(this.db, projectId, protocolVersionId, this.sqlite);
  }

  getStage3QualityScoresByRecord(
    projectId: string,
    protocolVersionId?: string
  ): ReadonlyMap<string, Record<string, number>> {
    return queryStage3QualityScoresByRecord(this.db, projectId, protocolVersionId);
  }
}
