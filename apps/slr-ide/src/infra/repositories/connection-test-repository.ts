import { desc } from 'drizzle-orm';
import type { ConnectionTestRecord } from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import { connectionTestsTable } from '../db/schema';

export function mapConnectionTestRow(
  row: typeof connectionTestsTable.$inferSelect
): ConnectionTestRecord {
  return {
    id: row.id,
    model: row.model,
    serviceTier: row.serviceTier as ConnectionTestRecord['serviceTier'],
    temperature: row.temperature,
    thinkingLevel: (row.thinkingLevel as ConnectionTestRecord['thinkingLevel']) ?? null,
    maxOutputTokens: row.maxOutputTokens,
    countedInputTokens: row.countedInputTokens ?? null,
    status: row.status as ConnectionTestRecord['status'],
    errorStage: (row.errorStage as ConnectionTestRecord['errorStage']) ?? null,
    errorCode: row.errorCode ?? null,
    errorMessage: row.errorMessage ?? null,
    interactionId: row.interactionId ?? null,
    inputTokens: row.inputTokens ?? null,
    outputTokens: row.outputTokens ?? null,
    thinkingTokens: row.thinkingTokens ?? null,
    cachedTokens: row.cachedTokens ?? null,
    usageJson: row.usageJson ?? null,
    rawRequestJson: row.rawRequestJson ?? null,
    rawResponseText: row.rawResponseText ?? null,
    costUsd: row.costUsd ?? null,
    durationMs: row.durationMs ?? null,
    sdkVersion: row.sdkVersion ?? null,
    createdAt: row.createdAt,
  };
}

export class ConnectionTestRepository {
  constructor(private readonly db: DrizzleDb) {}

  insert(record: ConnectionTestRecord): void {
    this.db
      .insert(connectionTestsTable)
      .values({
        id: record.id,
        model: record.model,
        serviceTier: record.serviceTier,
        temperature: record.temperature,
        thinkingLevel: record.thinkingLevel,
        maxOutputTokens: record.maxOutputTokens,
        countedInputTokens: record.countedInputTokens,
        status: record.status,
        errorStage: record.errorStage,
        errorCode: record.errorCode,
        errorMessage: record.errorMessage,
        interactionId: record.interactionId,
        inputTokens: record.inputTokens,
        outputTokens: record.outputTokens,
        thinkingTokens: record.thinkingTokens,
        cachedTokens: record.cachedTokens,
        usageJson: record.usageJson,
        rawRequestJson: record.rawRequestJson,
        rawResponseText: record.rawResponseText,
        costUsd: record.costUsd,
        durationMs: record.durationMs,
        sdkVersion: record.sdkVersion,
        createdAt: record.createdAt,
      })
      .run();
  }

  listRecent(limit = 5): ConnectionTestRecord[] {
    const rows = this.db
      .select()
      .from(connectionTestsTable)
      .orderBy(desc(connectionTestsTable.createdAt))
      .limit(limit)
      .all();
    return rows.map(mapConnectionTestRow);
  }
}
