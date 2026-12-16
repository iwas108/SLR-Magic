import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { StageResult } from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import { runsTable, stageResultsTable } from '../db/schema';
import { mapStageResultRow } from './screening-mappers';

export class ScreeningStageResultsRepository {
  constructor(private readonly db: DrizzleDb) {}

  insertStageResult(projectId: string, result: StageResult): void {
    const isNotAssessed = result.outcomeStatus === 'NOT_ASSESSED';
    this.db.insert(stageResultsTable).values({
      id: result.id,
      projectId,
      runId: result.runId,
      llmCallId: result.llmCallId,
      recordId: result.recordId,
      stage: result.stage,
      payloadJson: JSON.stringify(result.payload),
      derivedJson: JSON.stringify(result.derived),
      decision: isNotAssessed ? null : result.decision,
      primaryCode: isNotAssessed ? null : result.primaryCode,
      allCodesJson: JSON.stringify(isNotAssessed ? [] : result.allCodes),
      qaTotal: isNotAssessed ? null : result.qaTotal,
      qaBand: isNotAssessed ? null : result.qaBand,
      needsHuman: result.needsHuman ? 1 : 0,
      needsHumanReasonsJson: JSON.stringify(result.needsHumanReasons),
      quoteChecksJson: JSON.stringify(result.quoteChecks),
      outcomeStatus: isNotAssessed ? 'NOT_ASSESSED' : 'ASSESSED',
      errorCode: result.errorCode ?? null,
      createdAt: result.createdAt,
    }).run();
  }

  listStageResults(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | undefined,
    protocolVersionId: string
  ): StageResult[] {
    const rows = this.db
      .select({ stageResult: stageResultsTable })
      .from(stageResultsTable)
      .innerJoin(runsTable, eq(stageResultsTable.runId, runsTable.id))
      .where(
        and(
          eq(stageResultsTable.projectId, projectId),
          eq(runsTable.protocolVersionId, protocolVersionId),
          ne(runsTable.runKind, 'REPEAT_SAMPLE'),
          ...(stage ? [eq(stageResultsTable.stage, stage)] : [])
        )
      )
      .orderBy(asc(stageResultsTable.createdAt), sql`${stageResultsTable}.rowid ASC`)
      .all();
    return rows.map((r) => mapStageResultRow(r.stageResult));
  }

  listStageResultsSummary(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | undefined,
    protocolVersionId: string
  ): StageResult[] {
    const rows = this.db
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
          ...(stage ? [eq(stageResultsTable.stage, stage)] : [])
        )
      )
      .orderBy(asc(stageResultsTable.createdAt), sql`${stageResultsTable}.rowid ASC`)
      .all();
    return rows.map((row) => {
      const isNotAssessed = row.outcomeStatus === 'NOT_ASSESSED';
      return {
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
      };
    });
  }

  listAllStageResultsAcrossVersions(
    projectId: string,
    stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    includeRepeat = false
  ): StageResult[] {
    const query = this.db
      .select({ stageResult: stageResultsTable })
      .from(stageResultsTable)
      .innerJoin(runsTable, eq(stageResultsTable.runId, runsTable.id));

    const conditions = [
      eq(stageResultsTable.projectId, projectId),
    ];
    if (stage) {
      conditions.push(eq(stageResultsTable.stage, stage));
    }
    if (!includeRepeat) {
      conditions.push(ne(runsTable.runKind, 'REPEAT_SAMPLE'));
    }

    return query
      .where(and(...conditions))
      .orderBy(asc(stageResultsTable.createdAt), sql`${stageResultsTable}.rowid ASC`)
      .all()
      .map((r) => mapStageResultRow(r.stageResult));
  }

  listRepeatRunStageResults(
    projectId: string,
    stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'
  ): StageResult[] {
    const query = this.db
      .select({ stageResult: stageResultsTable })
      .from(stageResultsTable)
      .innerJoin(runsTable, eq(stageResultsTable.runId, runsTable.id));

    const conditions = [
      eq(stageResultsTable.projectId, projectId),
      eq(runsTable.runKind, 'REPEAT_SAMPLE'),
    ];
    if (stage) {
      conditions.push(eq(stageResultsTable.stage, stage));
    }

    return query
      .where(and(...conditions))
      .orderBy(asc(stageResultsTable.createdAt), sql`${stageResultsTable}.rowid ASC`)
      .all()
      .map((r) => mapStageResultRow(r.stageResult));
  }

  listStageResultsByRun(projectId: string, runId: string): StageResult[] {
    const rows = this.db
      .select({ stageResult: stageResultsTable })
      .from(stageResultsTable)
      .where(
        and(
          eq(stageResultsTable.projectId, projectId),
          eq(stageResultsTable.runId, runId)
        )
      )
      .orderBy(asc(stageResultsTable.createdAt), sql`${stageResultsTable}.rowid ASC`)
      .all();
    return rows.map((r) => mapStageResultRow(r.stageResult));
  }
}
