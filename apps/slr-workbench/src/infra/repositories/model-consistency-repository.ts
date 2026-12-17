import { and, desc, eq } from 'drizzle-orm';
import type {
  ModelConsistencyRepositoryPort,
  StoredModelConsistencyRun,
} from '@/application/ports/model-consistency-ports';
import type { DrizzleDb } from '../db/connection';
import { modelConsistencyRunsTable } from '../db/schema';

function safeParseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

function mapRunRow(
  row: typeof modelConsistencyRunsTable.$inferSelect
): StoredModelConsistencyRun {
  return {
    id: row.id,
    projectId: row.projectId,
    protocolVersionId: row.protocolVersionId,
    stage: row.stage,
    runGroupId: row.runGroupId,
    modelProfileIds: safeParseStringArray(row.modelProfileIdsJson),
    fleissKappa: row.fleissKappa,
    krippendorffAlpha: row.krippendorffAlpha,
    percentAgreement: row.percentAgreement,
    quoteGroundingRate: row.quoteGroundingRate,
    summaryJson: row.summaryJson,
    createdAt: row.createdAt,
  };
}

export class SqliteModelConsistencyRepository
  implements ModelConsistencyRepositoryPort
{
  constructor(private readonly db: DrizzleDb) {}

  insertRun(projectId: string, run: StoredModelConsistencyRun): void {
    this.db
      .insert(modelConsistencyRunsTable)
      .values({
        id: run.id,
        projectId,
        protocolVersionId: run.protocolVersionId,
        stage: run.stage,
        runGroupId: run.runGroupId,
        modelProfileIdsJson: JSON.stringify(run.modelProfileIds),
        fleissKappa: run.fleissKappa,
        krippendorffAlpha: run.krippendorffAlpha,
        percentAgreement: run.percentAgreement,
        quoteGroundingRate: run.quoteGroundingRate,
        summaryJson: run.summaryJson,
        createdAt: run.createdAt,
      })
      .run();
  }

  listByProtocolStage(
    projectId: string,
    protocolVersionId: string,
    stage?: number
  ): StoredModelConsistencyRun[] {
    const cond =
      stage !== undefined
        ? and(
            eq(modelConsistencyRunsTable.projectId, projectId),
            eq(modelConsistencyRunsTable.protocolVersionId, protocolVersionId),
            eq(modelConsistencyRunsTable.stage, stage)
          )
        : and(
            eq(modelConsistencyRunsTable.projectId, projectId),
            eq(modelConsistencyRunsTable.protocolVersionId, protocolVersionId)
          );
    return this.db
      .select()
      .from(modelConsistencyRunsTable)
      .where(cond)
      .orderBy(desc(modelConsistencyRunsTable.createdAt))
      .all()
      .map(mapRunRow);
  }

  findById(projectId: string, runId: string): StoredModelConsistencyRun | null {
    const row = this.db
      .select()
      .from(modelConsistencyRunsTable)
      .where(
        and(
          eq(modelConsistencyRunsTable.projectId, projectId),
          eq(modelConsistencyRunsTable.id, runId)
        )
      )
      .get();
    return row ? mapRunRow(row) : null;
  }
}
