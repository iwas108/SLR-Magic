import type { ContextTier, LlmCallTelemetry } from '@slr-magic/contracts';
import type { LlmProviderName } from './types';

export interface ContextShardPageInput {
  readonly pageNumber: number;
  readonly text: string;
}

export interface BuiltContextShard {
  readonly tier: ContextTier;
  readonly shardIndex: number;
  readonly totalShards: number;
  readonly pageNumbers: readonly number[];
  readonly text: string;
  readonly estimatedTokens: number;
}

const REFERENCE_ONLY_HEADER_RE = /^(?:references|bibliography|acknowledg(?:e)?ments)\b/im;
const CORE_SECTION_HEADER_RE = /\b(?:abstract|introduction|methods?|methodology|experiments?|results?|evaluation|discussion|conclusion|table\s+\d+)\b/i;

/** Approximates token count using ~4 characters per token. */
export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/** Returns true for local-first execution engines (Ollama, llama-server, LM Studio, vLLM). */
export function isLocalProvider(provider: LlmProviderName): boolean {
  return provider === 'OLLAMA' || provider === 'LOCAL_OPENAI';
}

function isTrailingReferencePage(pageNumber: number, text: string): boolean {
  if (pageNumber <= 1) return false;
  return REFERENCE_ONLY_HEADER_RE.test(text) && !/\b(?:methods?|results?|evaluation)\b/i.test(text);
}

function scorePageRelevance(
  pageNumber: number,
  text: string,
  keywords: readonly string[]
): number {
  let score = pageNumber === 1 ? 4 : 1;
  if (CORE_SECTION_HEADER_RE.test(text)) score += 3;
  const lower = text.toLowerCase();
  for (const kw of keywords) {
    const cleanKw = kw.trim().toLowerCase();
    if (cleanKw && lower.includes(cleanKw)) score += 2;
  }
  return score;
}

function clampPageToBudget(
  formatted: string,
  budgetTokens: number
): { readonly text: string; readonly tokens: number } {
  const maxChars = budgetTokens * 4;
  if (formatted.length <= maxChars) {
    return { text: formatted, tokens: estimateTokenCount(formatted) };
  }
  const suffix = '\n...[truncated]';
  const sliceLen = Math.max(32, maxChars - suffix.length);
  const clamped = formatted.slice(0, sliceLen) + suffix;
  return { text: clamped, tokens: estimateTokenCount(clamped) };
}

/**
 * Packs `[Page N]` formatted pages into 3-tier context shards:
 * 1) `FULL_TEXT`, 2) `SECTION_PRIORITIZED` (drops standalone bibliography pages),
 * 3) `RELEVANT_PAGE_SHARDS` (multi-shard packing within `budgetTokens`).
 */
export function buildContextShards(input: {
  readonly pages: readonly ContextShardPageInput[];
  readonly contextWindowTokens: number;
  readonly reservedPromptTokens: number;
  readonly reservedOutputTokens: number;
  readonly keywords?: readonly string[];
}): readonly BuiltContextShard[] {
  const budgetTokens = Math.max(
    256,
    input.contextWindowTokens - input.reservedPromptTokens - input.reservedOutputTokens
  );
  const sorted = [...input.pages]
    .filter((p) => p.text.trim().length > 0)
    .sort((a, b) => a.pageNumber - b.pageNumber);

  if (sorted.length === 0) {
    return [
      {
        tier: 'FULL_TEXT',
        shardIndex: 0,
        totalShards: 1,
        pageNumbers: [],
        text: '',
        estimatedTokens: 0,
      },
    ];
  }

  const formattedPages = sorted.map((p) => ({
    pageNumber: p.pageNumber,
    rawText: p.text.trim(),
    formatted: `[Page ${p.pageNumber}]\n${p.text.trim()}`,
  }));

  const fullText = formattedPages.map((p) => p.formatted).join('\n\n');
  const fullTokens = estimateTokenCount(fullText);
  if (fullTokens <= budgetTokens) {
    return [
      {
        tier: 'FULL_TEXT',
        shardIndex: 0,
        totalShards: 1,
        pageNumbers: formattedPages.map((p) => p.pageNumber),
        text: fullText,
        estimatedTokens: fullTokens,
      },
    ];
  }

  const prioritized = formattedPages.filter(
    (p) => !isTrailingReferencePage(p.pageNumber, p.rawText)
  );
  const workingSet = prioritized.length > 0 ? prioritized : formattedPages;
  const prioritizedText = workingSet.map((p) => p.formatted).join('\n\n');
  const prioritizedTokens = estimateTokenCount(prioritizedText);
  if (prioritizedTokens <= budgetTokens) {
    return [
      {
        tier: 'SECTION_PRIORITIZED',
        shardIndex: 0,
        totalShards: 1,
        pageNumbers: workingSet.map((p) => p.pageNumber),
        text: prioritizedText,
        estimatedTokens: prioritizedTokens,
      },
    ];
  }

  const keywords = input.keywords ?? [];
  const scored = [...workingSet].sort((a, b) => {
    const diff =
      scorePageRelevance(b.pageNumber, b.rawText, keywords) -
      scorePageRelevance(a.pageNumber, a.rawText, keywords);
    return diff !== 0 ? diff : a.pageNumber - b.pageNumber;
  });
  const orderedForSharding = [...scored].sort((a, b) => a.pageNumber - b.pageNumber);

  const buckets: Array<{ pageNumbers: number[]; chunks: string[]; tokens: number }> = [];
  for (const page of orderedForSharding) {
    const clamped = clampPageToBudget(page.formatted, budgetTokens);
    const current = buckets[buckets.length - 1];
    const separatorTokens = current ? 1 : 0;
    if (!current || current.tokens + separatorTokens + clamped.tokens > budgetTokens) {
      buckets.push({
        pageNumbers: [page.pageNumber],
        chunks: [clamped.text],
        tokens: clamped.tokens,
      });
    } else {
      current.pageNumbers.push(page.pageNumber);
      current.chunks.push(clamped.text);
      current.tokens += separatorTokens + clamped.tokens;
    }
  }

  const totalShards = buckets.length;
  return buckets.map((b, idx) => {
    const text = b.chunks.join('\n\n');
    return {
      tier: 'RELEVANT_PAGE_SHARDS' as const,
      shardIndex: idx,
      totalShards,
      pageNumbers: b.pageNumbers,
      text,
      estimatedTokens: estimateTokenCount(text),
    };
  });
}

/** Computes wall-clock tok/s telemetry and enforces `$0.00` cost for local engines. */
export function computeLocalFirstTelemetry(input: {
  readonly provider: LlmProviderName;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly thinkingTokens: number | null;
  readonly durationMs: number;
  readonly contextTier?: ContextTier;
  readonly strippedReasoningChars?: number;
  readonly inputUsdPerMtok?: number;
  readonly outputUsdPerMtok?: number;
}): LlmCallTelemetry {
  const local = isLocalProvider(input.provider);
  const inTok = input.inputTokens !== null ? Math.max(0, input.inputTokens) : 0;
  const outTok = input.outputTokens !== null ? Math.max(0, input.outputTokens) : 0;
  const thinkTok = input.thinkingTokens !== null ? Math.max(0, input.thinkingTokens) : 0;
  const outTotal = outTok + thinkTok;
  const safeDuration = Math.max(0, input.durationMs);
  const tokensPerSecond =
    safeDuration > 0 && outTotal > 0
      ? Math.round((outTotal / (safeDuration / 1000)) * 100) / 100
      : 0;

  let costUsd = 0;
  if (!local && input.provider !== 'MOCK') {
    const inRate = input.inputUsdPerMtok !== undefined ? Math.max(0, input.inputUsdPerMtok) : 0;
    const outRate = input.outputUsdPerMtok !== undefined ? Math.max(0, input.outputUsdPerMtok) : 0;
    costUsd = Math.round(((inTok / 1_000_000) * inRate + (outTotal / 1_000_000) * outRate) * 1e6) / 1e6;
  }

  return {
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    thinkingTokens: input.thinkingTokens,
    durationMs: safeDuration,
    tokensPerSecond,
    costUsd,
    isLocal: local,
    contextTier: input.contextTier ?? 'FULL_TEXT',
    strippedReasoningChars:
      input.strippedReasoningChars !== undefined ? Math.max(0, input.strippedReasoningChars) : 0,
  };
}
