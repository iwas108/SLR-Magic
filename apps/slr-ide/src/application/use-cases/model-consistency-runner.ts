import type { GroundingStatus, ModelProfile, QuoteSpan } from '@slr-magic/contracts';
import type { ClockPort, LlmProviderPort } from '@/application/ports';
import type { LlmProposalRepositoryPort, StoredLlmProposal } from '@/application/ports/model-consistency-ports';
import { verifyProposalQuotesAgainstPages } from '@/domain/fulltext/pdf-layout-v3';
import { buildContextShards, computeLocalFirstTelemetry } from '@/domain/screening/context-sharding';
import { extractJsonPayload } from '@/domain/screening/reasoning-hygiene';
import { generateUlid } from '@/domain/shared/ulid';
import type { PeerModelProposalInput } from '@/domain/validation/model-consistency';

interface RawEmittedQuote {
  readonly fieldKey: string;
  readonly pageNumber: number | null;
  readonly quoteText: string;
}

function parseEmittedQuotes(parsed: Record<string, unknown>): RawEmittedQuote[] {
  if (!Array.isArray(parsed.quotes)) return [];
  const out: RawEmittedQuote[] = [];
  for (const item of parsed.quotes) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const quoteText = typeof obj.quoteText === 'string' ? obj.quoteText : typeof obj.quote === 'string' ? obj.quote : '';
    if (!quoteText.trim()) continue;
    const fieldKey = typeof obj.fieldKey === 'string' && obj.fieldKey.trim()
      ? obj.fieldKey.trim()
      : typeof obj.criterionCode === 'string' && obj.criterionCode.trim() ? obj.criterionCode.trim() : 'general';
    const rawPage = typeof obj.pageNumber === 'number' ? obj.pageNumber : typeof obj.page === 'number' ? obj.page : null;
    out.push({ fieldKey, pageNumber: rawPage !== null && Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : null, quoteText });
  }
  return out;
}

export async function runBoundedConsistencyQueue<T>(tasks: readonly (() => Promise<T>)[], concurrency: number): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let nextIdx = 0;
  const worker = async (): Promise<void> => {
    while (nextIdx < tasks.length) {
      const idx = nextIdx;
      nextIdx += 1;
      results[idx] = await tasks[idx]!();
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
  return results;
}

async function runPeerShards(params: {
  shardsToRun: ReturnType<typeof buildContextShards>;
  paperId: string;
  profile: ModelProfile;
  systemPrompt: string;
  responseSchema: Record<string, unknown>;
  llmProvider: LlmProviderPort;
}) {
  const { shardsToRun, paperId, profile, systemPrompt, responseSchema, llmProvider } = params;
  let totalIn = 0, totalOut = 0, totalThink = 0, totalDuration = 0, totalStripped = 0;
  let decision: string | null = null, anySchemaValid = false;
  let extractedObj: Record<string, unknown> = {}, qualityObj: Record<string, unknown> = {};
  const allEmittedQuotes: RawEmittedQuote[] = [], rationaleParts: string[] = [];

  for (let sIdx = 0; sIdx < shardsToRun.length; sIdx += 1) {
    const shard = shardsToRun[sIdx]!;
    const shardHeader = shardsToRun.length > 1 ? `[Shard ${sIdx + 1}/${shardsToRun.length}]\n` : '';
    const userPrompt = shard.text ? `${shardHeader}Paper ID: ${paperId}\n\n${shard.text}` : `Paper ID: ${paperId}\n[No extracted text available]`;

    let rawRes;
    let callFailed = false;
    try {
      rawRes = await llmProvider.generate({
        provider: profile.provider, modelId: profile.modelId, thinkingLevel: 'LOW',
        systemPrompt, userPrompt, responseSchema, recordId: paperId, attemptNumber: 1,
        temperature: 0, maxOutputTokens: profile.maxOutputTokens, baseUrl: profile.baseUrl,
        numCtx: profile.contextWindowTokens, keepAlive: profile.keepAlive, stream: false,
      });
      if (rawRes.status === 'error') callFailed = true;
    } catch (error) {
      callFailed = true;
      rawRes = {
        status: 'error' as const, rawResponseText: '', inputTokens: null, outputTokens: null,
        thinkingTokens: null, durationMs: 0, errorMessage: error instanceof Error ? error.message : String(error),
      };
    }

    if (typeof rawRes.inputTokens === 'number') totalIn += rawRes.inputTokens;
    if (typeof rawRes.outputTokens === 'number') totalOut += rawRes.outputTokens;
    if (typeof rawRes.thinkingTokens === 'number') totalThink += rawRes.thinkingTokens;
    if (typeof rawRes.durationMs === 'number') totalDuration += rawRes.durationMs;

    const extractedJson = callFailed
      ? { ok: false as const, error: rawRes.errorMessage ?? 'Adapter failure', reasoningTrace: '', strippedChars: 0 }
      : extractJsonPayload(rawRes.rawResponseText);
    totalStripped += extractedJson.strippedChars;

    if (extractedJson.ok) {
      const val = extractedJson.value;
      const d = typeof val.decision === 'string' && val.decision.trim() ? val.decision.trim() : null;
      if (d) {
        if (!decision || (d === 'INCLUDE' && decision !== 'EXCLUDE')) decision = d;
        anySchemaValid = true;
      }
      if (val.extracted && typeof val.extracted === 'object' && !Array.isArray(val.extracted)) extractedObj = { ...extractedObj, ...(val.extracted as Record<string, unknown>) };
      if (val.quality && typeof val.quality === 'object' && !Array.isArray(val.quality)) qualityObj = { ...qualityObj, ...(val.quality as Record<string, unknown>) };
      allEmittedQuotes.push(...parseEmittedQuotes(val));
      if (typeof val.rationale === 'string' && val.rationale.trim()) rationaleParts.push(val.rationale);
    } else {
      rationaleParts.push(extractedJson.error);
    }
    if (rawRes.reasoningTrace?.trim()) rationaleParts.push(rawRes.reasoningTrace);
    if (extractedJson.reasoningTrace?.trim()) rationaleParts.push(extractedJson.reasoningTrace);
  }

  return {
    totalIn, totalOut, totalThink, totalDuration, totalStripped,
    decision, anySchemaValid, extractedObj, qualityObj, allEmittedQuotes, rationaleParts,
    tierUsed: shardsToRun[shardsToRun.length - 1]!.tier,
  };
}

export async function evaluateSinglePeerProposal(params: {
  readonly projectId: string; readonly protocolVersionId: string; readonly stage: number; readonly runGroupId: string;
  readonly paperId: string; readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly text: string }>;
  readonly profile: ModelProfile; readonly systemPrompt: string; readonly responseSchema: Record<string, unknown>;
  readonly llmProvider: LlmProviderPort; readonly llmProposals: LlmProposalRepositoryPort; readonly clock: ClockPort;
}): Promise<{ readonly stored: StoredLlmProposal; readonly metric: PeerModelProposalInput }> {
  const { profile, paperId, pages } = params;
  const shardsToRun = buildContextShards({
    pages, contextWindowTokens: profile.contextWindowTokens, reservedPromptTokens: 600, reservedOutputTokens: profile.maxOutputTokens,
  }).slice(0, 6);

  const agg = await runPeerShards({
    shardsToRun, paperId, profile, systemPrompt: params.systemPrompt, responseSchema: params.responseSchema, llmProvider: params.llmProvider,
  });

  const grounding = verifyProposalQuotesAgainstPages({ quotes: agg.allEmittedQuotes, pages });
  const quoteSpans: readonly QuoteSpan[] = grounding.quoteSpans;
  const groundingStatus: GroundingStatus = grounding.groundingStatus;
  const schemaValid = agg.anySchemaValid && agg.decision !== null;

  const telemetry = computeLocalFirstTelemetry({
    provider: profile.provider, inputTokens: agg.totalIn, outputTokens: agg.totalOut, thinkingTokens: agg.totalThink,
    durationMs: agg.totalDuration, contextTier: agg.tierUsed, strippedReasoningChars: agg.totalStripped,
    inputUsdPerMtok: profile.inputUsdPerMtok, outputUsdPerMtok: profile.outputUsdPerMtok,
  });

  const stored: StoredLlmProposal = {
    id: generateUlid(params.clock.nowMs(), params.clock.randomBytes(10)),
    projectId: params.projectId, paperId, protocolVersionId: params.protocolVersionId, stage: params.stage,
    modelProfileId: profile.id, runGroupId: params.runGroupId, authority: 'PROPOSAL', decision: agg.decision,
    rationale: agg.rationaleParts.join('\n\n'), extracted: agg.extractedObj, quality: agg.qualityObj,
    quoteSpans: [...quoteSpans], groundingStatus, schemaValid, tokenUsageJson: JSON.stringify(telemetry),
    costUsd: telemetry.costUsd, createdAt: params.clock.nowIso(),
  };
  params.llmProposals.insertProposal(params.projectId, stored);

  return {
    stored,
    metric: {
      paperId, modelProfileId: profile.id, decision: agg.decision, schemaValid, groundingStatus,
      verifiedQuoteCount: grounding.verifiedCount, totalQuoteCount: grounding.totalCount,
      costUsd: telemetry.costUsd, durationMs: telemetry.durationMs,
    },
  };
}
