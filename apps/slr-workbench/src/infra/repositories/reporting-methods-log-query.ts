import type Database from 'better-sqlite3';
import { and, desc, eq, ne } from 'drizzle-orm';
import { normalizeTierLabel } from '@/domain/reporting/methods-log-generator';
import type {
  MethodsLogEntry,
  MethodsLogPdfOptimizationEntry,
  StageTierMethodsLogSummary,
} from '@/domain/reporting/types';
import type { DrizzleDb } from '../db/connection';
import {
  fileDerivativesTable,
  llmCallsTable,
  protocolVersionsTable,
  runsTable,
} from '../db/schema';
import {
  loadNotAssessedByRun,
  loadPriceMap,
  loadRunCallAggregates,
  resolveActivePriceListDateFromMap,
} from './reporting-methods-log-aggregates';

export function queryPdfOptimizationsForMethodsLog(
  db: DrizzleDb,
  projectId: string
): MethodsLogPdfOptimizationEntry[] {
  const derivatives = db
    .select()
    .from(fileDerivativesTable)
    .where(eq(fileDerivativesTable.projectId, projectId))
    .orderBy(desc(fileDerivativesTable.createdAt))
    .all();

  if (derivatives.length === 0) return [];
  const calls = db
    .select({
      derivativeId: llmCallsTable.derivativeId,
      runId: llmCallsTable.runId,
    })
    .from(llmCallsTable)
    .where(eq(llmCallsTable.projectId, projectId))
    .all();

  const runsByDeriv = new Map<string, Set<string>>();
  for (const c of calls) {
    if (!c.derivativeId) continue;
    const set = runsByDeriv.get(c.derivativeId) ?? new Set<string>();
    set.add(c.runId);
    runsByDeriv.set(c.derivativeId, set);
  }

  const parseJsonObj = (raw: string): Record<string, unknown> => {
    try { return JSON.parse(raw) as Record<string, unknown>; } catch { return {}; }
  };

  return derivatives.map((d) => ({
    recordId: d.recordId,
    originalFileId: d.originalFileId,
    derivativeId: d.id,
    originalSha256: d.originalSha256,
    derivedSha256: d.derivedSha256,
    originalSizeBytes: d.originalSizeBytes,
    derivedSizeBytes: d.derivedSizeBytes,
    pageCount: d.pageCount,
    method: d.method,
    ladderRung: d.ladderRung,
    status: d.status,
    toolVersions: parseJsonObj(d.toolVersionsJson),
    validation: parseJsonObj(d.validationJson),
    confirmedBy: d.confirmedBy,
    confirmedAt: d.confirmedAt,
    usedInRunIds: Array.from(runsByDeriv.get(d.id) ?? []),
    quoteVerificationSource: 'ORIGINAL_EXTRACTED_TEXT' as const,
  }));
}

export function queryMethodsLogEntries(
  db: DrizzleDb,
  projectId: string,
  sqlite?: Database.Database
): MethodsLogEntry[] {
  const notAssessedByRun = loadNotAssessedByRun(db, projectId, sqlite);
  const callAggByRun = loadRunCallAggregates(db, projectId);
  const priceMap = loadPriceMap(db);
  const rows = db
    .select({
      stage: runsTable.stage,
      runId: runsTable.id,
      runKind: runsTable.runKind,
      protocolVersionName: protocolVersionsTable.semver,
      protocolSha256: protocolVersionsTable.contentSha256,
      codebookJson: protocolVersionsTable.codebookJson,
      promptHash: runsTable.promptSha256,
      modelId: runsTable.modelId,
      tier: runsTable.serviceTier,
      thinkingLevel: runsTable.thinkingLevel,
      temperature: runsTable.temperature,
      maxOutputTokens: runsTable.maxOutputTokens,
      startedAt: runsTable.startedAt,
      finishedAt: runsTable.finishedAt,
      createdAt: runsTable.createdAt,
      completedJobs: runsTable.completedJobs,
      spentUsd: runsTable.spentUsd,
    })
    .from(runsTable)
    .leftJoin(protocolVersionsTable, eq(runsTable.protocolVersionId, protocolVersionsTable.id))
    .where(
      and(
        eq(runsTable.projectId, projectId),
        ne(runsTable.runKind, 'CONNECTION_TEST')
      )
    )
    .orderBy(desc(runsTable.createdAt))
    .all();

  return rows.map((r) => {
    let codebookVersion: string | undefined;
    if (r.codebookJson) {
      try {
        const cb = JSON.parse(r.codebookJson);
        codebookVersion = typeof cb.version === 'string' ? cb.version : undefined;
      } catch { /* ignore malformed codebookJson */ }
    }
    const tokenAgg = callAggByRun.get(r.runId);
    const normalizedTier = normalizeTierLabel(r.tier ?? 'FLEX');
    const fallbackTierKey = normalizedTier.toLowerCase();
    const rawTiers: StageTierMethodsLogSummary[] = [];
    if (tokenAgg) {
      const mergedByTier = new Map<string, StageTierMethodsLogSummary>();
      for (const t of tokenAgg.tiers) {
        const tierLabel = normalizeTierLabel(t.tierKey || fallbackTierKey);
        const prev = mergedByTier.get(tierLabel);
        if (!prev) {
          mergedByTier.set(tierLabel, {
            tier: tierLabel,
            numberOfCalls: t.numberOfCalls,
            firstCallDate: t.firstCallDate,
            lastCallDate: t.lastCallDate,
            inputTokens: t.inputTokens,
            outputTokens: t.outputTokens,
            thinkingTokens: t.thinkingTokens,
            totalCostUsd: t.totalCostUsd,
          });
        } else {
          mergedByTier.set(tierLabel, {
            tier: tierLabel,
            numberOfCalls: prev.numberOfCalls + t.numberOfCalls,
            firstCallDate: prev.firstCallDate && t.firstCallDate ? (prev.firstCallDate < t.firstCallDate ? prev.firstCallDate : t.firstCallDate) : (prev.firstCallDate || t.firstCallDate),
            lastCallDate: prev.lastCallDate && t.lastCallDate ? (prev.lastCallDate > t.lastCallDate ? prev.lastCallDate : t.lastCallDate) : (prev.lastCallDate || t.lastCallDate),
            inputTokens: prev.inputTokens + t.inputTokens,
            outputTokens: prev.outputTokens + t.outputTokens,
            thinkingTokens: prev.thinkingTokens + t.thinkingTokens,
            totalCostUsd: prev.totalCostUsd + t.totalCostUsd,
          });
        }
      }
      rawTiers.push(...mergedByTier.values());
    }
    const callCount = rawTiers.reduce((sum, t) => sum + t.numberOfCalls, 0);
    const startedAt = r.startedAt ?? tokenAgg?.minCallAt ?? r.createdAt;
    const completedAt = r.finishedAt ?? tokenAgg?.maxCallAt ?? r.createdAt;
    const tiersUsed: StageTierMethodsLogSummary[] =
      rawTiers.length > 0
        ? rawTiers.map((t) => ({
            ...t,
            firstCallDate: t.firstCallDate || startedAt,
            lastCallDate: t.lastCallDate || completedAt,
          }))
        : r.completedJobs > 0 || r.spentUsd > 0
          ? [
              {
                tier: normalizedTier,
                numberOfCalls: r.completedJobs,
                firstCallDate: '',
                lastCallDate: '',
                inputTokens: tokenAgg?.promptTokens ?? 0,
                outputTokens: tokenAgg?.candidateTokens ?? 0,
                thinkingTokens: tokenAgg?.thinkingTokens ?? 0,
                totalCostUsd: r.spentUsd,
              },
            ]
          : [];
    const priceListDate = resolveActivePriceListDateFromMap(
      priceMap,
      r.modelId,
      fallbackTierKey,
      startedAt
    );
    const notAssessed = notAssessedByRun.get(r.runId);

    return {
      stage: r.stage,
      runId: r.runId,
      runKind: r.runKind,
      protocolVersion: r.protocolVersionName ?? 'v1.0.0',
      promptHash: r.promptHash,
      modelId: r.modelId,
      tier: normalizedTier,
      callCount: callCount > 0 ? callCount : r.completedJobs,
      tiersUsed,
      thinkingLevel: r.thinkingLevel,
      temperature: r.temperature ?? 1.0,
      maxOutputTokens: r.maxOutputTokens ?? (r.stage === 'STAGE_4' ? 32768 : 8192),
      protocolSha256: r.protocolSha256 ?? 'sha256',
      codebookVersion,
      startedAt,
      completedAt,
      recordsProcessed: r.completedJobs,
      totalCostUsd: r.spentUsd,
      promptTokensTotal: tokenAgg?.promptTokens ?? 0,
      candidateTokensTotal: tokenAgg?.candidateTokens ?? 0,
      thinkingTokensTotal: tokenAgg?.thinkingTokens ?? 0,
      priceListDate,
      ...(notAssessed ? { notAssessedByReason: notAssessed } : {}),
    };
  });
}
