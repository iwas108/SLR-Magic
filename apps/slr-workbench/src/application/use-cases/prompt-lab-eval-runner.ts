import type { ModelProfile } from '@slr-magic/contracts';
import { isLocalLlmProvider } from '@/domain/llm/model-profile-policy';
import type { PromptLabCandidateVersion } from '@/domain/prompt-lab/critic-loop-policy';
import type { GroundTruthDataset } from '@/domain/prompt-lab/ground-truth-types';
import {
  buildStageEvaluationSchema,
  parseModelDecisionOutput,
  scorePromptLabPredictions,
  splitGroundTruthItems,
  type GroundTruthSplitMode,
  type PromptLabPredictionItem,
} from '@/domain/prompt-lab/prompt-lab-evaluator';
import { renderStage4SystemPrompt } from '@/domain/protocol/codebook-renderer';
import type { ProtocolVersion } from '@/domain/protocol/protocol-version';
import { renderStage1UserPrompt, renderStage2Or3UserPrompt } from '@/domain/screening/prompt-and-cost';
import type { PromptLabUseCaseDeps } from './prompt-lab-use-cases';

export function renderItemPrompt(ds: GroundTruthDataset, itemIdx: number, template: string): string {
  const item = ds.items[itemIdx]!;
  const yearText = item.year !== null && item.year !== undefined ? String(item.year) : 'Not reported';
  const base = ds.stage === 'STAGE_1'
    ? renderStage1UserPrompt(template, {
        title: item.title,
        year: item.year ?? null,
        authorKeywords: item.authors ?? '',
        indexTerms: '',
        abstract: item.abstract,
      })
    : renderStage2Or3UserPrompt(
        template,
        { id: item.recordId ?? item.id, title: item.title },
        item.fullTextExcerpt || item.abstract || item.title
      );
  return base
    .replaceAll('{{title}}', item.title.trim() || '(Untitled)')
    .replaceAll('{{authors}}', item.authors?.trim() || 'Unknown')
    .replaceAll('{{year}}', yearText)
    .replaceAll('{{abstract}}', item.abstract.trim() || '(Abstract missing)')
    .replaceAll('{{full_text}}', (item.fullTextExcerpt || item.abstract || item.title).trim());
}

export async function runEvaluationPass(
  deps: PromptLabUseCaseDeps,
  ds: GroundTruthDataset,
  candidate: PromptLabCandidateVersion,
  profile: ModelProfile,
  protocol: ProtocolVersion | null,
  maxItems?: number,
  splitMode: GroundTruthSplitMode = 'ALL'
): Promise<PromptLabCandidateVersion> {
  const runner = deps.modelRunner!;
  const splitItems = splitGroundTruthItems(ds.items, splitMode);
  const items = maxItems && maxItems > 0 ? splitItems.slice(0, maxItems) : splitItems;
  const predictions: PromptLabPredictionItem[] = [];
  const effectiveSystemPrompt =
    ds.stage === 'STAGE_4' && protocol
      ? renderStage4SystemPrompt(candidate.systemPrompt, protocol.codebook)
      : candidate.systemPrompt;
  const evalSchema = buildStageEvaluationSchema(ds.stage);

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const itemIdx = ds.items.indexOf(item);
    const userPrompt = renderItemPrompt(ds, itemIdx >= 0 ? itemIdx : i, candidate.userPrompt);
    const res = await runner.generateWithProfile({
      profile,
      systemPrompt: effectiveSystemPrompt,
      userPrompt,
      responseSchema: evalSchema,
      recordId: item.recordId ?? item.id,
      timeoutMs: isLocalLlmProvider(profile.provider) ? 300_000 : 60_000,
    });
    const parsed = res.ok
      ? parseModelDecisionOutput(res.responseText)
      : { decision: 'UNPARSEABLE' as const, exclusionCodes: [], rationale: res.errorMessage ?? 'Model call failed' };
    const matched = parsed.decision === item.expectedDecision;
    const errorType: PromptLabPredictionItem['errorType'] =
      parsed.decision === 'UNPARSEABLE' ? 'PARSE_ERROR'
        : matched ? 'NONE'
          : item.expectedDecision === 'INCLUDE' ? 'FALSE_NEGATIVE'
            : 'FALSE_POSITIVE';
    predictions.push({
      itemId: item.id,
      title: item.title,
      expectedDecision: item.expectedDecision,
      predictedDecision: parsed.decision,
      matched,
      errorType,
      predictedExclusionCodes: parsed.exclusionCodes,
      expectedExclusionCodes: item.expectedExclusionCodes ?? [],
      modelRationale: parsed.rationale,
      rawResponsePreview: res.responseText.slice(0, 320),
      durationMs: res.durationMs,
      costUsd: res.costUsd,
    });
  }

  return {
    ...candidate,
    modelProfileId: profile.id,
    metrics: scorePromptLabPredictions(predictions),
    predictions,
  };
}
