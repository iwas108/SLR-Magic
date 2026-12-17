'use client';

import React, { useEffect, useState } from 'react';
import { isLocalLlmProvider } from '@/domain/llm/model-profile-policy';
import type { LlmProviderName } from '@/domain/screening/types';
import type { RunStageUi, Stage1RunPreviewUiDto, VaultStatusUiDto } from '@/ui/types';
import { themeTokens } from '@/ui/theme/tokens';
import { formatStageNumber, getProviderVaultMissingReason } from './newRunFormHelpers';

export interface NewRunPreviewCardProps {
  readonly projectId?: string | null;
  readonly preview: Stage1RunPreviewUiDto | null;
  readonly busy: boolean;
  readonly stage: RunStageUi;
  readonly provider?: LlmProviderName;
  readonly modelId?: string;
  readonly serviceTier?: string;
  readonly thinkingLevel?: string;
  readonly temperature?: string;
  readonly maxOutputTokens?: string;
  readonly stream?: boolean;
  readonly budgetCapUsd?: string;
  readonly workerOnline?: boolean;
  readonly workerHasKey?: boolean;
  readonly workerVaultUnlocked?: boolean;
  readonly vaultSecrets?: VaultStatusUiDto['secrets'];
  readonly isInheritedStage?: boolean;
  readonly inheritedReason?: string | null;
  readonly onEstimate: () => void;
}

export function NewRunPreviewCard({
  projectId,
  preview,
  busy,
  stage,
  provider,
  modelId,
  serviceTier,
  thinkingLevel,
  temperature,
  maxOutputTokens,
  stream,
  budgetCapUsd,
  workerOnline,
  workerHasKey,
  workerVaultUnlocked,
  vaultSecrets,
  isInheritedStage,
  inheritedReason,
  onEstimate,
}: NewRunPreviewCardProps): React.ReactElement {
  const isGemini = provider === 'GEMINI';
  const lockedKeyMessage = provider
    ? getProviderVaultMissingReason({ provider, workerOnline, workerHasKey, workerVaultUnlocked, vaultSecrets })
    : null;
  const outAllowance = preview?.outputAllowanceTokens ?? 1000;
  const thinkingAllowance = preview?.thinkingAllowanceTokens ?? (thinkingLevel === 'HIGH' ? 3000 : 500);
  const estimateSourceLabel = preview?.estimateSourceLabel ?? 'from text length';

  const [projectFilesNeedingV2, setProjectFilesNeedingV2] = useState<number>(0);

  useEffect(() => {
    if (!projectId || stage === 'STAGE_1') {
      setProjectFilesNeedingV2(0);
      return;
    }
    let active = true;
    void fetch(`/api/projects/${projectId}/fulltexts/re-extract-v2`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { filesNeedingV2?: number; preview?: { filesNeedingV2?: number } } | null) => {
        const count = data?.preview?.filesNeedingV2 ?? data?.filesNeedingV2;
        if (active && typeof count === 'number') {
          setProjectFilesNeedingV2(count);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [projectId, stage]);

  const v1FilesInScope =
    stage === 'STAGE_1'
      ? 0
      : typeof preview?.extractorV1FilesCount === 'number'
        ? preview.extractorV1FilesCount
        : projectFilesNeedingV2;

  return (
    <div className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] space-y-2">
      {stage !== 'STAGE_1' && v1FilesInScope > 0 && (
        <div
          data-testid="v1-extractor-warning"
          className="p-2.5 rounded border border-[var(--status-review-border)] bg-[var(--status-review-bg)]/20 text-xs text-[var(--text-primary)] space-y-1"
        >
          <div className="font-semibold text-[var(--status-review-fg)]">
            {v1FilesInScope} file{v1FilesInScope === 1 ? '' : 's'} in scope only ha{v1FilesInScope === 1 ? 's' : 've'} v1 extracted text
          </div>
          <p className="text-[var(--text-secondary)]">
            Stage 2–4 runs fall back to v1 text when v2 text is missing. Run{' '}
            <a href="/?screen=fulltexts" className="underline font-medium text-[var(--text-primary)]">
              Re-extract full texts (v2)
            </a>{' '}
            before starting so every full text uses geometry-aware v2 extraction.
          </p>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Pre-Run Estimate &amp; Protocol Hashes
        </span>
        <button
          type="button"
          disabled={busy || Boolean(isInheritedStage) || Boolean(lockedKeyMessage)}
          onClick={onEstimate}
          className={themeTokens.classes.buttonSecondary}
        >
          Estimate Cost &amp; Preview
        </button>
      </div>
      {inheritedReason && (
        <p data-testid="preview-inherited-stage-reason" className="text-xs text-[var(--status-warning-text)]">
          {inheritedReason}
        </p>
      )}
      {lockedKeyMessage && (
        <p data-testid="preview-locked-key-reason" className="text-xs text-[var(--status-warning-text)]">
          {lockedKeyMessage}
        </p>
      )}
      {preview ? (
        <>
          {(preview.missingPdfSkippedCount ?? 0) > 0 && (
            <div
              data-testid="preview-missing-pdf-skipped"
              className="p-2.5 rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/10 text-xs text-[var(--text-primary)] space-y-1"
            >
              <div className="font-semibold text-[var(--status-warning-text)]">
                {preview.missingPdfSkippedCount} eligible records skipped: PDF missing on disk
              </div>
              <p className="text-[var(--text-secondary)]">
                Review missing files in the{' '}
                <a
                  href="/?screen=fulltexts&filter=RETRIEVED&view=progress"
                  className="underline font-medium text-[var(--text-primary)]"
                >
                  Full texts filter
                </a>
                .
              </p>
            </div>
          )}
          {preview.skippedRecords && preview.skippedRecords.length > 0 && (
            <div
              data-testid="preview-skipped-records"
              className="p-2.5 rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/10 text-xs text-[var(--text-primary)] space-y-1"
            >
              <div className="font-semibold text-[var(--status-warning-text)]">
                {preview.skippedRecords.length} pilot sample record{preview.skippedRecords.length === 1 ? '' : 's'} skipped
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-[var(--text-secondary)]">
                {preview.skippedRecords.map((s) => (
                  <li key={s.recordId}>
                    <span className="font-mono">{s.recordId.slice(-8)}</span> ({s.title}): {s.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <dl className="grid grid-cols-2 gap-2 text-xs pt-1">
            <div>
              <dt className="text-[var(--text-secondary)]">
                Target records ({formatStageNumber(preview.stage ?? stage)})
              </dt>
              <dd className="font-semibold">{preview.targetRecordCount}</dd>
            </div>
            {(preview.extractorV1FilesCount != null || preview.extractorV2FilesCount != null) && (
              <div>
                <dt className="text-[var(--text-secondary)]">Extractor text coverage</dt>
                <dd className="font-semibold" data-testid="preview-extractor-counts">
                  Extractor: v2 ({preview.extractorV2FilesCount ?? 0} files), v1 ({preview.extractorV1FilesCount ?? 0} files)
                </dd>
              </div>
            )}
            {preview.primaryRunId && (
              <div>
                <dt className="text-[var(--text-secondary)]">Repeats primary run</dt>
                <dd className="font-mono text-xs font-semibold" data-identifier="preview-primary-run-id">
                  {preview.primaryRunId.slice(-8)}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-[var(--text-secondary)]">
                Estimated cost (rough estimate) / Cap
              </dt>
              <dd className="font-semibold">
                {provider && isLocalLlmProvider(provider) ? (
                  <span>$0.0000 (Local)</span>
                ) : (
                  <>
                    ${preview.estimatedCostUsd.toFixed(4)}
                    {preview.worstCaseCostUsd != null && preview.worstCaseCostUsd > preview.estimatedCostUsd ? (
                      <span className="ml-1 font-normal text-[11px] text-[var(--text-secondary)]" data-testid="worst-case-cost">
                        (worst case: ${preview.worstCaseCostUsd.toFixed(4)})
                      </span>
                    ) : null}{' '}
                    {budgetCapUsd ? `/ $${budgetCapUsd}` : ''}
                  </>
                )}
                {serviceTier === 'batch' && stage === 'STAGE_4' && preview.batchFallbackTier ? (
                  <span className="block text-[11px] font-normal text-[var(--text-secondary)]" data-testid="batch-fallback-tier-preview">
                    Stage 4 cutoff fallback: {preview.batchFallbackTier === 'standard' ? 'Standard' : 'Flex'} (live streaming)
                  </span>
                ) : null}
                <span className="ml-1 font-normal text-[11px] text-[var(--text-secondary)]">
                  ({estimateSourceLabel})
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-secondary)]">
                Est. tokens (in / out — {estimateSourceLabel})
              </dt>
              <dd>
                {preview.estimatedInputTokens} / {preview.estimatedOutputTokens}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-secondary)]">Prompt / Schema</dt>
              <dd data-identifier="prompt-sha">
                <span className="font-mono">{preview.promptSha256.slice(0, 8)}</span> /{' '}
                <span className="font-mono">{preview.schemaSha256.slice(0, 8)}</span>
              </dd>
            </div>
            {isGemini && (
              <>
                <div>
                  <dt className="text-[var(--text-secondary)]">Model &amp; Tier</dt>
                  <dd className="font-mono text-xs truncate" title={modelId}>
                    {modelId} ({serviceTier}, {thinkingLevel})
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-secondary)]">Temp &amp; Max Tokens</dt>
                  <dd className="font-mono text-xs">
                    temp {temperature ?? '1.0'}, max {maxOutputTokens ? Number(maxOutputTokens).toLocaleString('en-US') : '—'}
                    {preview.stream ?? stream ? ', streamed' : ''}
                  </dd>
                </div>
                <div className="col-span-2 text-xs text-[var(--text-secondary)] border-t border-[var(--border-default)] pt-1">
                  <span>
                    {preview.estimateSource === 'PAST_USAGE' ? (
                      stage === 'STAGE_2' || stage === 'STAGE_3' || stage === 'STAGE_4' ? (
                        <>Measured pilot usage ({preview.pastCallCount} calls): {preview.assumedPdfTokensPerPage} tokens/page, output: {outAllowance} tokens/call, thinking: {thinkingAllowance} tokens/call</>
                      ) : (
                        <>Measured usage ({preview.pastCallCount} calls): {preview.estimatedInputTokens ? Math.round(preview.estimatedInputTokens / (preview.targetRecordCount || 1)) : 0} in/call, output: {outAllowance} tokens/call, thinking: {thinkingAllowance} tokens/call</>
                      )
                    ) : (
                      <>Rough estimate ({estimateSourceLabel}): output allowance {outAllowance} tokens/call, thinking allowance {thinkingAllowance} tokens/call, rough default (~560 tokens/page)</>
                    )}
                  </span>
                  {(preview.repairCallRate ?? 0) > 0 && serviceTier !== 'batch' && (
                    <span className="block mt-0.5 text-[var(--status-review-fg)]" data-testid="preview-repair-overhead">
                      Includes est. +{(preview.repairCallRate! * 100).toFixed(1)}% repair-call overhead (~{(preview.estimatedRepairCalls ?? 0).toLocaleString('en-US')} calls) from past usage
                    </span>
                  )}
                </div>
              </>
            )}
          </dl>
        </>
      ) : (
        <p className="text-xs text-[var(--text-secondary)]">
          Click &ldquo;Estimate Cost &amp; Preview&rdquo; to inspect record count and rough token cost before starting.
        </p>
      )}
    </div>
  );
}

