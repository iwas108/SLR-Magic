'use client';

import React from 'react';
import { formatProviderDisplayLabel } from '@/domain/llm/model-profile-policy';
import { ConfirmDialog } from '@/ui/primitives/ConfirmDialog';
import type { LlmProviderName, ServiceTier } from '@/domain/screening/types';
import type { Stage1RunPreviewUiDto } from '@/ui/types';

export interface NewRunConfirmDialogProps {
  readonly open: boolean;
  readonly provider?: LlmProviderName;
  readonly modelId: string;
  readonly serviceTier: ServiceTier;
  readonly thinkingLevel?: string;
  readonly temperature: string;
  readonly maxOutputTokens: string;
  readonly stream?: boolean;
  readonly targetScope: string;
  readonly maxRecords: string;
  readonly budgetCapUsd?: string;
  readonly preview: Stage1RunPreviewUiDto | null;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function NewRunConfirmDialog({
  open,
  provider = 'GEMINI',
  modelId,
  serviceTier,
  thinkingLevel = 'HIGH',
  temperature,
  maxOutputTokens,
  stream,
  targetScope,
  maxRecords,
  budgetCapUsd = '2.00',
  preview,
  onConfirm,
  onCancel,
}: NewRunConfirmDialogProps): React.ReactElement {
  const providerLabel = provider === 'GEMINI' ? 'Gemini' : formatProviderDisplayLabel(provider);
  const targetCount =
    preview?.targetRecordCount ??
    (targetScope === 'CUSTOM_LIMIT' || targetScope === 'RANDOM_SAMPLE' ? maxRecords : 'eligible');
  const inTokens = preview?.estimatedInputTokens ?? 8500;
  const outAllowance = preview?.outputAllowanceTokens ?? 1000;
  const thinkingAllowance = preview?.thinkingAllowanceTokens ?? (thinkingLevel === 'HIGH' ? 3000 : 500);
  const estimateSourceLabel = preview?.estimateSourceLabel ?? 'from text length';
  const cost = (preview?.estimatedCostUsd ?? 0.0014).toFixed(4);
  const worstCaseDesc = preview?.worstCaseCostUsd != null && preview.worstCaseCostUsd > (preview?.estimatedCostUsd ?? 0)
    ? ` (worst case: $${preview.worstCaseCostUsd.toFixed(4)} USD)`
    : '';

  return (
    <ConfirmDialog
      open={open}
      title={`Confirm ${providerLabel} Run Cost`}
      description={[
        `Start live ${providerLabel} screening run on ${targetCount} records?`,
        `• Model: ${modelId} | Tier: ${serviceTier} | Thinking: ${thinkingLevel}`,
        `• Temperature: ${temperature} | Max output tokens: ${Number(maxOutputTokens || 0).toLocaleString('en-US')} | Streaming: ${stream ? 'On (streamed)' : 'Off'}`,
        `• Records: ${targetCount} | Estimated input tokens (rough estimate, ${estimateSourceLabel}): ${inTokens.toLocaleString()}`,
        `• Assumptions: output allowance ${outAllowance} tokens/record, thinking allowance ${thinkingAllowance} tokens/record`,
        `• PDF token density assumption: 560 tokens per page`,
        `• Rough estimated total cost (${estimateSourceLabel}): $${cost} USD${worstCaseDesc} | Budget cap: $${budgetCapUsd} USD`,
        `This will invoke the ${providerLabel} API and consume actual project quota.`,
      ].join('\n')}
      confirmLabel={`Start ${providerLabel} run ($${cost})`}
      tone="danger"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
