import { sanitizeLocalPathsDeep } from './bundle-security';
import type {
  MethodsLogEntry,
  MethodsLogIndependentCoreAudit,
  MethodsLogPdfOptimizationEntry,
  MethodsLogPrismaSummary,
  SingleOrList,
  StageMethodsLogSummary,
  StageProtocolVersionSummary,
  StageTierMethodsLogSummary,
} from './methods-log-types';

const TIER_ORDER = new Map<string, number>([
  ['Flex', 0],
  ['Standard', 1],
  ['Batch', 2],
]);

const STAGE_ORDER = new Map<string, number>([
  ['STAGE_1', 0],
  ['STAGE_2', 1],
  ['STAGE_3', 2],
  ['STAGE_4', 3],
]);

export function normalizeTierLabel(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return 'Unknown';
  const lower = trimmed.toLowerCase();
  if (lower === 'flex') return 'Flex';
  if (lower === 'standard') return 'Standard';
  if (lower === 'batch') return 'Batch';
  return trimmed;
}

interface MutableTierBucket {
  tier: string;
  numberOfCalls: number;
  firstCallDate: string;
  lastCallDate: string;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalCostUsd: number;
}

interface MutableProtocolBucket {
  version: string;
  sha256: string;
  numberOfCalls: number;
  totalCostUsd: number;
  firstCallDate: string;
  lastCallDate: string;
}

interface MutableStageBucket {
  stage: string;
  modelIds: Map<string, string>;
  thinkingLevels: Map<string, string>;
  temperatures: Map<number | null, string>;
  maxOutputTokens: Map<number | null, string>;
  codebookVersions: Map<string, string>;
  priceListDates: Map<string, string>;
  protocolMap: Map<string, MutableProtocolBucket>;
  tierMap: Map<string, MutableTierBucket>;
}

const roundUsd4 = (value: number): number => Number(value.toFixed(4));
const minDate = (a: string, b: string): string => (!a ? b : !b || a < b ? a : b);
const maxDate = (a: string, b: string): string => (!a ? b : !b || a > b ? a : b);

function recordDistinct<T>(map: Map<T, string>, value: T, firstCallDate: string): void {
  const existing = map.get(value);
  if (existing === undefined || firstCallDate < existing) {
    map.set(value, firstCallDate);
  }
}

function collapseDistinct<T>(map: Map<T, string>): SingleOrList<T> {
  const sorted = Array.from(map.entries())
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([value]) => value);
  return sorted.length === 1 ? sorted[0]! : sorted;
}

function mergeProtocolBucket(
  protocolMap: Map<string, MutableProtocolBucket>,
  version: string,
  sha256: string,
  tb: StageTierMethodsLogSummary
): void {
  const key = `${version}\0${sha256}`;
  const existing = protocolMap.get(key);
  if (!existing) {
    protocolMap.set(key, {
      version,
      sha256,
      numberOfCalls: tb.numberOfCalls,
      totalCostUsd: tb.totalCostUsd,
      firstCallDate: tb.firstCallDate,
      lastCallDate: tb.lastCallDate,
    });
    return;
  }
  existing.numberOfCalls += tb.numberOfCalls;
  existing.totalCostUsd += tb.totalCostUsd;
  existing.firstCallDate = minDate(existing.firstCallDate, tb.firstCallDate);
  existing.lastCallDate = maxDate(existing.lastCallDate, tb.lastCallDate);
}

function sortProtocolVersions(items: MutableProtocolBucket[]): StageProtocolVersionSummary[] {
  return items.sort(
    (a, b) =>
      a.firstCallDate.localeCompare(b.firstCallDate) ||
      a.version.localeCompare(b.version) ||
      a.sha256.localeCompare(b.sha256)
  );
}

function mergeTierBucket(
  tierMap: Map<string, MutableTierBucket>,
  bucket: StageTierMethodsLogSummary
): void {
  const tierLabel = normalizeTierLabel(bucket.tier);
  const existing = tierMap.get(tierLabel);
  if (!existing) {
    tierMap.set(tierLabel, {
      tier: tierLabel,
      numberOfCalls: bucket.numberOfCalls,
      firstCallDate: bucket.firstCallDate,
      lastCallDate: bucket.lastCallDate,
      inputTokens: bucket.inputTokens,
      outputTokens: bucket.outputTokens,
      thinkingTokens: bucket.thinkingTokens,
      totalCostUsd: bucket.totalCostUsd,
    });
    return;
  }
  existing.numberOfCalls += bucket.numberOfCalls;
  existing.inputTokens += bucket.inputTokens;
  existing.outputTokens += bucket.outputTokens;
  existing.thinkingTokens += bucket.thinkingTokens;
  existing.totalCostUsd += bucket.totalCostUsd;
  existing.firstCallDate = minDate(existing.firstCallDate, bucket.firstCallDate);
  existing.lastCallDate = maxDate(existing.lastCallDate, bucket.lastCallDate);
}

function sortTiers(tiers: MutableTierBucket[]): StageTierMethodsLogSummary[] {
  return tiers.sort((a, b) => {
    const oa = TIER_ORDER.get(a.tier) ?? 99;
    const ob = TIER_ORDER.get(b.tier) ?? 99;
    return oa !== ob ? oa - ob : a.tier.localeCompare(b.tier);
  });
}

export function generateMethodsLogJson(
  entries: ReadonlyArray<MethodsLogEntry>,
  technicalErrorRemediation?: ReadonlyArray<Record<string, unknown>>,
  pdfOptimizations?: ReadonlyArray<MethodsLogPdfOptimizationEntry>,
  independentCoreCheckAudit?: MethodsLogIndependentCoreAudit | null,
  prismaFlow?: MethodsLogPrismaSummary | null
): string {
  const stageMap = new Map<string, MutableStageBucket>();

  for (const e of entries) {
    let bucket = stageMap.get(e.stage);
    if (!bucket) {
      bucket = {
        stage: e.stage,
        modelIds: new Map<string, string>(),
        thinkingLevels: new Map<string, string>(),
        temperatures: new Map<number | null, string>(),
        maxOutputTokens: new Map<number | null, string>(),
        codebookVersions: new Map<string, string>(),
        priceListDates: new Map<string, string>(),
        protocolMap: new Map<string, MutableProtocolBucket>(),
        tierMap: new Map<string, MutableTierBucket>(),
      };
      stageMap.set(e.stage, bucket);
    }

    const fallbackCalls = e.callCount ?? e.recordsProcessed;
    const entryTiers: readonly StageTierMethodsLogSummary[] =
      e.tiersUsed !== undefined
        ? e.tiersUsed
        : fallbackCalls > 0
          ? [
              {
                tier: normalizeTierLabel(e.tier ?? 'FLEX'),
                numberOfCalls: fallbackCalls,
                firstCallDate: e.startedAt,
                lastCallDate: e.completedAt,
                inputTokens: e.promptTokensTotal,
                outputTokens: e.candidateTokensTotal,
                thinkingTokens: e.thinkingTokensTotal ?? 0, // invariant-ok: optional thinking token count accumulator
                totalCostUsd: e.totalCostUsd,
              },
            ]
          : [];

    let runFirstCallDate = '';
    for (const tb of entryTiers) {
      runFirstCallDate = minDate(runFirstCallDate, tb.firstCallDate);
    }
    const distinctSortDate = runFirstCallDate || e.startedAt;

    recordDistinct(bucket.modelIds, e.modelId, distinctSortDate);
    recordDistinct(bucket.thinkingLevels, e.thinkingLevel, distinctSortDate);
    recordDistinct(bucket.temperatures, e.temperature ?? 1.0, distinctSortDate);
    recordDistinct(bucket.maxOutputTokens, e.maxOutputTokens ?? (e.stage === 'STAGE_4' ? 32768 : 8192), distinctSortDate);
    recordDistinct(bucket.codebookVersions, e.codebookVersion ?? 'v1.0.0', distinctSortDate);
    recordDistinct(bucket.priceListDates, e.priceListDate ?? '2026-10-22', distinctSortDate);

    for (const tb of entryTiers) {
      mergeTierBucket(bucket.tierMap, tb);
      mergeProtocolBucket(bucket.protocolMap, e.protocolVersion, e.protocolSha256 ?? 'sha256-frozen', tb);
    }
  }

  const stages: StageMethodsLogSummary[] = Array.from(stageMap.values())
    .sort((a, b) => {
      const oa = STAGE_ORDER.get(a.stage) ?? 99;
      const ob = STAGE_ORDER.get(b.stage) ?? 99;
      return oa !== ob ? oa - ob : a.stage.localeCompare(b.stage);
    })
    .map((bucket) => {
      const tiers = sortTiers(Array.from(bucket.tierMap.values()));
      let firstCallDate = '';
      let lastCallDate = '';
      let numberOfCalls = 0;
      let inputTokens = 0;
      let outputTokens = 0;
      let thinkingTokens = 0;
      let totalCostUsd = 0;

      for (const t of tiers) {
        firstCallDate = minDate(firstCallDate, t.firstCallDate);
        lastCallDate = maxDate(lastCallDate, t.lastCallDate);
        numberOfCalls += t.numberOfCalls;
        inputTokens += t.inputTokens;
        outputTokens += t.outputTokens;
        thinkingTokens += t.thinkingTokens;
        totalCostUsd += t.totalCostUsd;
      }

      return {
        stage: bucket.stage,
        modelId: collapseDistinct(bucket.modelIds),
        tiersUsed: tiers.map((t) => t.tier),
        tiers: tiers.map((t) => ({ ...t, totalCostUsd: roundUsd4(t.totalCostUsd) })),
        thinkingLevel: collapseDistinct(bucket.thinkingLevels),
        temperature: collapseDistinct(bucket.temperatures),
        maxOutputTokens: collapseDistinct(bucket.maxOutputTokens),
        protocolVersions: sortProtocolVersions(Array.from(bucket.protocolMap.values())).map((p) => ({ ...p, totalCostUsd: roundUsd4(p.totalCostUsd) })),
        codebookVersion: collapseDistinct(bucket.codebookVersions),
        firstCallDate,
        lastCallDate,
        numberOfCalls,
        inputTokens,
        outputTokens,
        thinkingTokens,
        totalCostUsd: roundUsd4(totalCostUsd),
        priceListDate: collapseDistinct(bucket.priceListDates),
      };
    });

  const formattedMethodsLog: MethodsLogEntry[] = entries.map((e) => ({
    ...e,
    totalCostUsd: roundUsd4(e.totalCostUsd),
    ...(e.tiersUsed ? { tiersUsed: e.tiersUsed.map((t) => ({ ...t, totalCostUsd: roundUsd4(t.totalCostUsd) })) } : {}),
  }));

  const sanitizedRemediation =
    technicalErrorRemediation && technicalErrorRemediation.length > 0
      ? (sanitizeLocalPathsDeep(technicalErrorRemediation) as ReadonlyArray<Record<string, unknown>>)
      : undefined;
  const sanitizedPdfOpts =
    pdfOptimizations && pdfOptimizations.length > 0
      ? (sanitizeLocalPathsDeep(pdfOptimizations) as ReadonlyArray<MethodsLogPdfOptimizationEntry>)
      : undefined;

  const payload = {
    stages,
    methodsLog: formattedMethodsLog,
    ...(sanitizedRemediation ? { technicalErrorRemediation: sanitizedRemediation } : {}),
    ...(sanitizedPdfOpts ? { pdfOptimizations: sanitizedPdfOpts } : {}),
    ...(independentCoreCheckAudit ? { independentCoreCheckAudit } : {}),
    ...(prismaFlow ? { prismaFlow } : {}),
  };

  return JSON.stringify(payload, null, 2);
}
