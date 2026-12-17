import type { ContextTier } from '@slr-magic/contracts';
import type { LlmGenerateResponse } from '@/application/ports/screening-ports';
import type { CanonicalRecord } from '@/domain/identification/types';
import { isRealLlmProvider } from '@/domain/llm/model-profile-policy';
import { buildContextShards, estimateTokenCount } from '@/domain/screening/context-sharding';
import type { InteractionsPdfInput } from '@/domain/screening/interactions-request-builder';
import { renderStage2Or3UserPrompt } from '@/domain/screening/prompt-and-cost';
import type { RunRecord, ScreeningStage, ServiceTier } from '@/domain/screening/types';
import { buildStageLlmRequest, resolveActiveProfileForCall } from './run-profile-helper';
import { findLatestEligibleFileByRecord } from './run-stage-helper';
import type { ScreeningUseCaseDeps } from './screening-dto';

const MAX_SHARD_MAP_CALLS = 6;

export interface PreparedShardedContext {
  readonly handled: boolean;
  readonly userPrompt?: string;
  readonly pdfDocument?: InteractionsPdfInput | null;
  readonly contextTier?: ContextTier;
  readonly vaultLockedResponse?: LlmGenerateResponse;
}

/**
 * Applies 3-tier context sharding for local or text-only providers when a paper's
 * extracted text exceeds the configured model profile `contextWindowTokens`.
 */
export async function prepareShardedContextForRunStep(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly projectId: string;
  readonly run: RunRecord;
  readonly stage: ScreeningStage;
  readonly stageCfg: { readonly systemPrompt: string; readonly userPromptTemplate: string };
  readonly record: CanonicalRecord;
  readonly pdfDocument: InteractionsPdfInput | null;
  readonly serviceTier: ServiceTier;
}): Promise<PreparedShardedContext> {
  const { deps, projectId, run, stage, stageCfg, record, pdfDocument, serviceTier } = params;
  if (stage === 'STAGE_1' || run.provider === 'GEMINI' || !isRealLlmProvider(run.provider)) {
    return { handled: false };
  }
  const profile = resolveActiveProfileForCall(deps.appSettings, run.id, run.provider, run.modelId);
  if (!profile?.contextWindowTokens) return { handled: false };

  const file = findLatestEligibleFileByRecord(deps, projectId, record.id);
  if (!file) return { handled: false };
  const pageRows = deps.fulltexts.listFileTextsByFile(projectId, file.id);
  if (pageRows.length === 0) return { handled: false };

  const reservedOutput = run.maxOutputTokens ?? (stage === 'STAGE_4' ? 8192 : 2048);
  const templateShell = renderStage2Or3UserPrompt(stageCfg.userPromptTemplate, record, '');
  const reservedPrompt = estimateTokenCount(stageCfg.systemPrompt) + estimateTokenCount(templateShell) + 256;

  const shards = buildContextShards({
    pages: pageRows.map((p) => ({ pageNumber: p.pageNumber, text: p.textRaw })),
    contextWindowTokens: profile.contextWindowTokens,
    reservedPromptTokens: reservedPrompt,
    reservedOutputTokens: reservedOutput,
  });

  if (shards.length === 1) {
    const shardText = shards[0]!.text;
    return {
      handled: true,
      userPrompt: renderStage2Or3UserPrompt(stageCfg.userPromptTemplate, record, shardText),
      pdfDocument: pdfDocument ? { ...pdfDocument, extractedText: shardText } : null,
      contextTier: shards[0]!.tier,
    };
  }

  const summaries: string[] = [];
  for (const shard of shards.slice(0, MAX_SHARD_MAP_CALLS)) {
    const mapReq = buildStageLlmRequest({
      appSettings: deps.appSettings,
      run,
      stage,
      systemPrompt:
        'Extract key empirical facts, methods, outcomes, and verbatim quotes with [Page N] markers from this paper excerpt. Respond in concise bullet points.',
      userPrompt: `Paper: ${record.title}\nExcerpt ${shard.shardIndex + 1}/${shard.totalShards} (Pages ${shard.pageNumbers.join(', ')}):\n\n${shard.text}`,
      responseSchema: {},
      recordId: record.id,
      attemptNumber: 1,
      serviceTier,
      pdfDocument: null,
    });
    const res = await deps.llmProvider.generate({ ...mapReq, jsonMode: undefined, responseSchema: {} });
    if (res.errorCode === 'VAULT_LOCKED' || res.errorCode === 'MISSING_API_KEY') {
      return { handled: true, vaultLockedResponse: res };
    }
    if (res.rawResponseText.trim()) {
      summaries.push(`[Shard ${shard.shardIndex + 1} — Pages ${shard.pageNumbers.join(', ')}]\n${res.rawResponseText.trim()}`);
    }
  }

  const dossier = summaries.join('\n\n') || shards[0]!.text;
  return {
    handled: true,
    userPrompt: renderStage2Or3UserPrompt(stageCfg.userPromptTemplate, record, dossier),
    pdfDocument: pdfDocument ? { ...pdfDocument, extractedText: dossier } : null,
    contextTier: 'RELEVANT_PAGE_SHARDS',
  };
}
