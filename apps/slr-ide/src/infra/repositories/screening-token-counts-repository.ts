import { and, eq, inArray } from 'drizzle-orm';
import type { TokenCountRecord } from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import { tokenCountsTable } from '../db/schema';
import { mapTokenCountRow } from './screening-mappers';

export class ScreeningTokenCountsRepository {
  constructor(private readonly db: DrizzleDb) {}

  findTokenCount(
    projectId: string,
    modelId: string,
    stage: string,
    recordId: string,
    promptSha256: string
  ): TokenCountRecord | null {
    const row = this.db
      .select()
      .from(tokenCountsTable)
      .where(
        and(
          eq(tokenCountsTable.projectId, projectId),
          eq(tokenCountsTable.modelId, modelId),
          eq(tokenCountsTable.stage, stage),
          eq(tokenCountsTable.recordId, recordId),
          eq(tokenCountsTable.promptSha256, promptSha256)
        )
      )
      .get();
    return row ? mapTokenCountRow(row) : null;
  }

  listTokenCounts(
    projectId: string,
    modelId: string,
    stage: string,
    promptSha256: string,
    recordIds: readonly string[]
  ): TokenCountRecord[] {
    if (recordIds.length === 0) return [];
    return this.db
      .select()
      .from(tokenCountsTable)
      .where(
        and(
          eq(tokenCountsTable.projectId, projectId),
          eq(tokenCountsTable.modelId, modelId),
          eq(tokenCountsTable.stage, stage),
          eq(tokenCountsTable.promptSha256, promptSha256),
          inArray(tokenCountsTable.recordId, recordIds as string[])
        )
      )
      .all()
      .map(mapTokenCountRow);
  }

  insertTokenCount(projectId: string, record: TokenCountRecord): void {
    this.db
      .insert(tokenCountsTable)
      .values({
        id: record.id,
        projectId,
        modelId: record.modelId,
        stage: record.stage,
        recordId: record.recordId,
        promptSha256: record.promptSha256,
        inputTokens: record.inputTokens,
        countedAt: record.countedAt,
      })
      .onConflictDoUpdate({
        target: [
          tokenCountsTable.projectId,
          tokenCountsTable.modelId,
          tokenCountsTable.stage,
          tokenCountsTable.recordId,
          tokenCountsTable.promptSha256,
        ],
        set: {
          inputTokens: record.inputTokens,
          countedAt: record.countedAt,
        },
      })
      .run();
  }
}
