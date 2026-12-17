import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import { humanDecisionsTable, runsTable, stageResultsTable } from '../db/schema';
import { mapHumanDecisionRow } from './screening-mappers';

export function listStageResultsSummaryForRecordsQuery(
  db: DrizzleDb,
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
  recordIds: readonly string[],
  protocolVersionId: string
): StageResult[] {
  if (recordIds.length === 0) return [];
  const unique = Array.from(new Set(recordIds));
  const out: StageResult[] = [];
  for (let i = 0; i < unique.length; i += 400) {
    const chunk = unique.slice(i, i + 400);
    const rows = db
      .select({
        id: stageResultsTable.id,
        projectId: stageResultsTable.projectId,
        runId: stageResultsTable.runId,
        llmCallId: stageResultsTable.llmCallId,
        recordId: stageResultsTable.recordId,
        stage: stageResultsTable.stage,
        decision: stageResultsTable.decision,
        primaryCode: stageResultsTable.primaryCode,
        allCodesJson: stageResultsTable.allCodesJson,
        qaTotal: stageResultsTable.qaTotal,
        qaBand: stageResultsTable.qaBand,
        needsHuman: stageResultsTable.needsHuman,
        outcomeStatus: stageResultsTable.outcomeStatus,
        errorCode: stageResultsTable.errorCode,
        createdAt: stageResultsTable.createdAt,
      })
      .from(stageResultsTable)
      .innerJoin(runsTable, eq(stageResultsTable.runId, runsTable.id))
      .where(
        and(
          eq(stageResultsTable.projectId, projectId),
          eq(runsTable.protocolVersionId, protocolVersionId),
          ne(runsTable.runKind, 'REPEAT_SAMPLE'),
          eq(stageResultsTable.stage, stage),
          inArray(stageResultsTable.recordId, chunk)
        )
      )
      .orderBy(asc(stageResultsTable.createdAt), sql`${stageResultsTable}.rowid ASC`)
      .all();

    for (const row of rows) {
      const isNotAssessed = row.outcomeStatus === 'NOT_ASSESSED';
      out.push({
        id: row.id,
        projectId: row.projectId,
        runId: row.runId,
        llmCallId: row.llmCallId,
        recordId: row.recordId,
        stage: row.stage as StageResult['stage'],
        payload: {} as StageResult['payload'],
        derived: {} as StageResult['derived'],
        decision: isNotAssessed ? null : ((row.decision as StageResult['decision']) ?? null),
        primaryCode: isNotAssessed ? null : ((row.primaryCode as StageResult['primaryCode']) ?? null),
        allCodes: isNotAssessed ? [] : (JSON.parse(row.allCodesJson) as StageResult['allCodes']),
        qaTotal: isNotAssessed ? null : row.qaTotal,
        qaBand: isNotAssessed ? null : ((row.qaBand as StageResult['qaBand']) ?? null),
        needsHuman: isNotAssessed ? true : row.needsHuman === 1,
        needsHumanReasons: [],
        quoteChecks: [],
        outcomeStatus: isNotAssessed ? 'NOT_ASSESSED' : 'ASSESSED',
        errorCode: row.errorCode ?? null,
        createdAt: row.createdAt,
      });
    }
  }
  return out;
}

export function listHumanDecisionsForRecordsQuery(
  db: DrizzleDb,
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
  recordIds: readonly string[]
): HumanDecision[] {
  if (recordIds.length === 0) return [];
  const unique = Array.from(new Set(recordIds));
  const out: HumanDecision[] = [];
  for (let i = 0; i < unique.length; i += 400) {
    const chunk = unique.slice(i, i + 400);
    const rows = db
      .select()
      .from(humanDecisionsTable)
      .where(
        and(
          eq(humanDecisionsTable.projectId, projectId),
          eq(humanDecisionsTable.stage, stage),
          inArray(humanDecisionsTable.recordId, chunk)
        )
      )
      .orderBy(asc(humanDecisionsTable.createdAt), sql`${humanDecisionsTable}.rowid ASC`)
      .all();
    for (const r of rows) out.push(mapHumanDecisionRow(r));
  }
  return out;
}
