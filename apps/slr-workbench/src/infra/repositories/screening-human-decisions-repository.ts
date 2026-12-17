import { and, asc, eq, sql } from 'drizzle-orm';
import type { HumanDecision } from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import { humanDecisionsTable } from '../db/schema';
import { mapHumanDecisionRow } from './screening-mappers';

export class ScreeningHumanDecisionsRepository {
  constructor(private readonly db: DrizzleDb) {}

  insertHumanDecision(projectId: string, decision: HumanDecision): void {
    this.db
      .insert(humanDecisionsTable)
      .values({
        id: decision.id,
        projectId,
        recordId: decision.recordId,
        stage: decision.stage,
        mode: decision.mode,
        sampleId: decision.sampleId,
        decision: decision.decision,
        primaryCode: decision.primaryCode,
        allCodesJson: JSON.stringify(decision.allCodes),
        qaScoresJson: decision.qaScoresJson,
        qaTotal: decision.qaTotal,
        qaBand: decision.qaBand,
        rationale: decision.rationale,
        protocolVersionId: decision.protocolVersionId ?? null,
        createdAt: decision.createdAt,
      })
      .run();
  }

  listHumanDecisions(
    projectId: string,
    stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'
  ): HumanDecision[] {
    const cond = stage
      ? and(eq(humanDecisionsTable.projectId, projectId), eq(humanDecisionsTable.stage, stage))
      : eq(humanDecisionsTable.projectId, projectId);
    return this.db
      .select()
      .from(humanDecisionsTable)
      .where(cond)
      .orderBy(asc(humanDecisionsTable.createdAt), sql`${humanDecisionsTable}.rowid ASC`)
      .all()
      .map(mapHumanDecisionRow);
  }
}
