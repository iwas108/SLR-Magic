import type Database from 'better-sqlite3';
import { computePrismaIdentification, computeRecordProvenanceMap } from '@/domain/identification/prisma-accounting';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { ComputePrismaFlowInput } from '@/domain/reporting/prisma-flow';
import {
  buildOtherMethodsBreakdown,
  deriveSearchDateSummary,
  summarizeOtherMethodsAutomationReason,
} from '@/domain/reporting/prisma-helpers';
import type { DrizzleDb } from '../db/connection';
import type { ReportingExportSnapshotData } from './reporting-export-snapshot';
import { processDbCanonicalRecords, processOtherCanonicalRecords } from './reporting-prisma-canonical';
import { getStageSources, queryScreeningContext } from './reporting-queries';
import { buildScreeningIndex } from './reporting-screening-index';
import { computeIncludedCodedSummary } from './reporting-stage-sources';
import {
  buildDatabaseAutomationBreakdown,
  loadEnabledStagesConfig,
  loadPrismaRawSources,
  loadProtocolCriteriaForPrisma,
  loadProtocolVersionStatusForPrisma,
} from './reporting-prisma-query-helpers';

export function queryPrismaFlowData(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  sqlite?: Database.Database,
  excludeCodedRecordIds?: ReadonlySet<string>,
  snapshot?: ReportingExportSnapshotData
): ComputePrismaFlowInput {
  const { searches, batches, records, sources } = loadPrismaRawSources(db, projectId, sqlite, snapshot);
  const provMap = snapshot ? snapshot.provMap : computeRecordProvenanceMap({ searches, batches, records, recordSources: sources });
  const ident = computePrismaIdentification({ searches, batches, records, recordSources: sources, provMap });
  const ctx = snapshot ? snapshot.ctx : queryScreeningContext(db, projectId, protocolVersionId, sqlite, { skipQuoteChecks: true });

  const dbCanonical: CanonicalRecord[] = [];
  const otherCanonical: CanonicalRecord[] = [];
  for (const r of records) {
    if (r.canonicalIntoId !== null) continue;
    const prov = provMap.get(r.id);
    if (!prov || prov.firstPrimaryPrismaColumn === 'DATABASES') dbCanonical.push(r);
    else if (prov.firstPrimaryPrismaColumn === 'OTHER_METHODS') otherCanonical.push(r);
  }

  const enabledStages = loadEnabledStagesConfig(db, projectId, sqlite);
  const idx = snapshot ? snapshot.idx : buildScreeningIndex(ctx);
  const dbProcessed = processDbCanonicalRecords(dbCanonical, ctx, idx, enabledStages);
  const otherProcessed = processOtherCanonicalRecords(otherCanonical, ctx, idx, enabledStages);

  const stage1Decisions = otherProcessed.stage1Decisions.length === 0 ? dbProcessed.stage1Decisions : [...dbProcessed.stage1Decisions, ...otherProcessed.stage1Decisions];
  const retrievalEvents = otherProcessed.retrievalEvents.length === 0 ? dbProcessed.retrievalEvents : [...dbProcessed.retrievalEvents, ...otherProcessed.retrievalEvents];
  const stage2Decisions = otherProcessed.stage2Decisions.length === 0 ? dbProcessed.stage2Decisions : [...dbProcessed.stage2Decisions, ...otherProcessed.stage2Decisions];
  const stage3Decisions = otherProcessed.stage3Decisions.length === 0 ? dbProcessed.stage3Decisions : [...dbProcessed.stage3Decisions, ...otherProcessed.stage3Decisions];
  const finalIncludedRecordIds = otherProcessed.finalIncludedRecordIds.size === 0
    ? dbProcessed.finalIncludedRecordIds
    : new Set([...dbProcessed.finalIncludedRecordIds, ...otherProcessed.finalIncludedRecordIds]);

  const dbSearches = searches
    .filter((s) => s.prismaColumn === 'DATABASES')
    .map((s) => ({
      sourceDb: s.sourceDb,
      hitsReported: s.hitsReported ?? 0,
      rowsImported: batches.filter((b) => b.searchId === s.id).reduce((sum, b) => sum + b.rowsInFile, 0),
    }));

  const stageSrc = snapshot ? snapshot.stageSources : getStageSources(sqlite, db, projectId, protocolVersionId);
  const { hasMultipleProtocolVersions, uncountedProtocolRuns } = loadProtocolVersionStatusForPrisma(
    db, projectId, stageSrc, protocolVersionId, sqlite, snapshot
  );
  const { hasNoFrozenProtocolVersion, protocolCriteria } = loadProtocolCriteriaForPrisma(
    db, projectId, protocolVersionId, sqlite, snapshot
  );

  const databaseBreakdown = ident.databases.map((dbSummary) => ({
    name: dbSummary.sourceDb,
    count: dbSummary.hitsReportedTotal > 0 ? dbSummary.hitsReportedTotal : dbSummary.identifiedBeforeRemovalsTotal,
  }));
  const databaseAutomationBreakdown = buildDatabaseAutomationBreakdown(batches, searches);

  const studyGroupingMap = new Map<string, string>();
  for (const r of records) {
    if (r.primaryStudyRecordId) studyGroupingMap.set(r.id, r.primaryStudyRecordId);
  }

  const otherAwaiting = otherProcessed.awaitingS1 + otherProcessed.awaitingRet + otherProcessed.awaitingS2;
  const dbAwaiting = dbProcessed.awaitingS1 + dbProcessed.awaitingRet + dbProcessed.awaitingS2;
  const { codedRecordIds, rmnDimensionCounts, rmnLatencyCounts } = computeIncludedCodedSummary(
    ctx.codedRows, finalIncludedRecordIds, studyGroupingMap, excludeCodedRecordIds
  );

  return {
    searchDateSummary: deriveSearchDateSummary(searches),
    databaseSearches: dbSearches,
    databaseRecordsIdentified: ident.recordsScreened + ident.databaseDuplicatesRemoved,
    databaseDuplicatesRemoved: ident.databaseDuplicatesRemoved,
    databaseBreakdown,
    databaseAutomationRemoved: ident.automationRemoved.databaseTotal ?? ident.automationRemoved.total,
    databaseAutomationBreakdown,
    databaseOtherRemoved: ident.otherRemoved.databaseTotal ?? ident.otherRemoved.total,
    otherMethodsRecordsIdentified: ident.otherMethodsRecordsIdentified,
    otherMethodsDuplicatesRemoved: ident.otherMethodsDuplicatesRemoved,
    otherMethodsUniqueRecords: otherCanonical.length,
    otherMethodsBreakdown: buildOtherMethodsBreakdown(searches, batches),
    otherMethodsAutomationRemoved: ident.automationRemoved.otherMethodsTotal ?? 0,
    otherMethodsAutomationReason: summarizeOtherMethodsAutomationReason(ident.automationRemoved.otherMethodsReasons ?? []),
    otherMethodsOtherRemoved: ident.otherRemoved.otherMethodsTotal ?? 0,
    stage1Decisions, retrievalEvents, stage2Decisions, stage3Decisions,
    finalIncludedRecordIds, studyGroupingMap, codedRecordIds, rmnLatencyCounts, rmnDimensionCounts,
    protocolCriteria, hasMultipleProtocolVersions, hasNoFrozenProtocolVersion,
    uncountedProtocolRuns: uncountedProtocolRuns.length > 0 ? uncountedProtocolRuns : undefined,
    stageSources: protocolVersionId ? {
      stage1: stageSrc.s1Semver ?? stageSrc.s1,
      stage2: stageSrc.s2Semver ?? stageSrc.s2,
      stage3: stageSrc.s3Semver ?? stageSrc.s3,
      stage4: stageSrc.s4Semver ?? stageSrc.s4,
    } : undefined,
    awaitingCounts: {
      stage1Screening: dbProcessed.awaitingS1,
      retrieval: dbProcessed.awaitingRet,
      stage2Assessment: dbProcessed.awaitingS2,
      otherAwaiting,
      totalAwaiting: dbAwaiting + otherAwaiting,
    },
  };
}
