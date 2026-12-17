import type Database from 'better-sqlite3';
import { desc, eq, sql } from 'drizzle-orm';
import type { DrizzleDb } from '../db/connection';
import {
  llmCallsTable,
  modelPricesTable,
  stageResultsTable,
} from '../db/schema';

export interface RunCallAgg {
  promptTokens: number;
  candidateTokens: number;
  thinkingTokens: number;
  minCallAt: string | null;
  maxCallAt: string | null;
  tiers: Array<{
    readonly tierKey: string;
    readonly numberOfCalls: number;
    readonly firstCallDate: string;
    readonly lastCallDate: string;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly thinkingTokens: number;
    readonly totalCostUsd: number;
  }>;
}

export function loadNotAssessedByRun(
  db: DrizzleDb,
  projectId: string,
  sqlite?: Database.Database
): Map<string, Record<string, number>> {
  const map = new Map<string, Record<string, number>>();
  const rows = sqlite
    ? (sqlite
        .prepare(
          `SELECT run_id AS runId, record_id AS recordId, outcome_status AS outcomeStatus, error_code AS errorCode
           FROM stage_results
           WHERE project_id = ?
           ORDER BY created_at ASC, rowid ASC`
        )
        .all(projectId) as Array<{
        runId: string;
        recordId: string;
        outcomeStatus: string | null;
        errorCode: string | null;
      }>)
    : db
        .select({
          runId: stageResultsTable.runId,
          recordId: stageResultsTable.recordId,
          outcomeStatus: stageResultsTable.outcomeStatus,
          errorCode: stageResultsTable.errorCode,
        })
        .from(stageResultsTable)
        .where(eq(stageResultsTable.projectId, projectId))
        .orderBy(sql`${stageResultsTable.createdAt} ASC, ${stageResultsTable}.rowid ASC`)
        .all();

  const latestByRecordRun = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    latestByRecordRun.set(`${row.recordId}::${row.runId}`, row);
  }

  for (const row of latestByRecordRun.values()) {
    if (row.outcomeStatus !== 'NOT_ASSESSED') continue;
    const code = row.errorCode ?? 'UNKNOWN';
    const counts = map.get(row.runId) ?? {};
    counts[code] = (counts[code] ?? 0) + 1;
    map.set(row.runId, counts);
  }
  return map;
}

export function loadRunCallAggregates(db: DrizzleDb, projectId: string): Map<string, RunCallAgg> {
  const tierExpr = sql<string>`LOWER(COALESCE(NULLIF(TRIM(${llmCallsTable.serviceTier}), ''), ''))`;
  const aggRows = db
    .select({
      runId: llmCallsTable.runId,
      tierKey: tierExpr,
      numberOfCalls: sql<number>`COUNT(*)`,
      firstCallDate: sql<string | null>`MIN(${llmCallsTable.createdAt})`,
      lastCallDate: sql<string | null>`MAX(${llmCallsTable.createdAt})`,
      inputTokens: sql<number>`COALESCE(SUM(${llmCallsTable.inputTokens}), 0)`,
      outputTokens: sql<number>`COALESCE(SUM(${llmCallsTable.outputTokens}), 0)`,
      thinkingTokens: sql<number>`COALESCE(SUM(${llmCallsTable.thinkingTokens}), 0)`,
      totalCostUsd: sql<number>`COALESCE(SUM(${llmCallsTable.costUsd}), 0)`,
    })
    .from(llmCallsTable)
    .where(eq(llmCallsTable.projectId, projectId))
    .groupBy(llmCallsTable.runId, tierExpr)
    .all();

  const byRun = new Map<string, RunCallAgg>();
  for (const row of aggRows) {
    let entry = byRun.get(row.runId);
    if (!entry) {
      entry = { promptTokens: 0, candidateTokens: 0, thinkingTokens: 0, minCallAt: null, maxCallAt: null, tiers: [] };
      byRun.set(row.runId, entry);
    }
    entry.promptTokens += row.inputTokens;
    entry.candidateTokens += row.outputTokens;
    entry.thinkingTokens += row.thinkingTokens;
    if (row.firstCallDate && (!entry.minCallAt || row.firstCallDate < entry.minCallAt)) {
      entry.minCallAt = row.firstCallDate;
    }
    if (row.lastCallDate && (!entry.maxCallAt || row.lastCallDate > entry.maxCallAt)) {
      entry.maxCallAt = row.lastCallDate;
    }
    entry.tiers.push({
      tierKey: row.tierKey,
      numberOfCalls: row.numberOfCalls,
      firstCallDate: row.firstCallDate ?? '',
      lastCallDate: row.lastCallDate ?? '',
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      thinkingTokens: row.thinkingTokens,
      totalCostUsd: row.totalCostUsd,
    });
  }
  return byRun;
}

export function loadPriceMap(
  db: DrizzleDb
): Map<string, Array<{ readonly tier: string; readonly effectiveFrom: string }>> {
  const rows = db
    .select({
      modelId: modelPricesTable.modelId,
      tier: modelPricesTable.tier,
      effectiveFrom: modelPricesTable.effectiveFrom,
    })
    .from(modelPricesTable)
    .orderBy(desc(modelPricesTable.effectiveFrom))
    .all();

  const map = new Map<string, Array<{ readonly tier: string; readonly effectiveFrom: string }>>();
  for (const row of rows) {
    const arr = map.get(row.modelId);
    if (arr) arr.push({ tier: row.tier, effectiveFrom: row.effectiveFrom });
    else map.set(row.modelId, [{ tier: row.tier, effectiveFrom: row.effectiveFrom }]);
  }
  return map;
}

export function resolveActivePriceListDateFromMap(
  priceMap: ReadonlyMap<string, ReadonlyArray<{ readonly tier: string; readonly effectiveFrom: string }>>,
  modelId: string,
  tier: string,
  runDateIso: string
): string {
  const entries = priceMap.get(modelId);
  if (!entries || entries.length === 0) return '2026-10-22';
  const runDate = runDateIso.slice(0, 10);
  let fallbackDate: string | null = null;
  for (const e of entries) {
    if (e.effectiveFrom > runDate) continue;
    if (e.tier === tier) return e.effectiveFrom;
    if (fallbackDate === null) fallbackDate = e.effectiveFrom;
  }
  return fallbackDate ?? '2026-10-22';
}
