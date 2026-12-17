'use client';

import React from 'react';
import { Info } from 'lucide-react';
import type {
  QaScoreString,
  Stage3ItemKey,
  Stage3Payload,
  StageResult,
} from '@/domain/screening/types';
import { mapStage3KeyToQaCode } from '@/domain/screening/types';
import { computeQaBand } from '@/domain/screening/stage3-deriver';
import { DEFAULT_QA_THRESHOLDS } from '@/domain/protocol/protocol-version';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/ui/components/Popover';
import {
  parseQaItemsFromPrompt,
  formatQaItemLabel,
} from '@/ui/lib/protocol-criteria';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { ProtocolVersionUiDto } from '@/ui/types';
import type { PdfHighlightSpan } from '@/ui/components/PdfCanvasViewer';

export { ReviewStage2CriteriaSection } from './ReviewStage2CriteriaSection';

export interface ReviewStage3AssessmentSectionProps {
  readonly stageResult: StageResult | null;
  readonly hideAiForBlindMode: boolean;
  readonly draftQaScores: Readonly<Record<Stage3ItemKey, QaScoreString>>;
  readonly activeProtocol?: ProtocolVersionUiDto | null;
  readonly onSetQaItemScore: (key: Stage3ItemKey, score: QaScoreString) => void;
  readonly onShowInPdf?: (highlight: PdfHighlightSpan) => void;
}

const SCORE_OPTIONS: readonly QaScoreString[] = ['1.0', '0.5', '0.0'];
const STAGE3_ITEM_KEYS: readonly Stage3ItemKey[] = [
  'QA1',
  'QA2',
  'QA3',
  'QA4',
  'QA5',
  'QA6',
  'QA7',
  'QA8',
];

function isStage3Payload(payload: unknown): payload is Stage3Payload {
  return Boolean(payload && typeof payload === 'object' && 'items' in payload);
}

export function ReviewStage3AssessmentSection({
  stageResult,
  hideAiForBlindMode,
  draftQaScores,
  activeProtocol,
  onSetQaItemScore,
  onShowInPdf,
}: ReviewStage3AssessmentSectionProps): React.ReactElement {
  const payload =
    stageResult && isStage3Payload(stageResult.payload) ? stageResult.payload : null;

  const qaItems = React.useMemo(
    () => parseQaItemsFromPrompt(activeProtocol?.prompts.stage3.systemPrompt),
    [activeProtocol?.prompts.stage3.systemPrompt]
  );

  const stage3Keys = React.useMemo<readonly Stage3ItemKey[]>(
    () => (qaItems.length > 0 ? qaItems.map((q) => q.key) : STAGE3_ITEM_KEYS),
    [qaItems]
  );

  const maxTotal = React.useMemo(
    () =>
      qaItems.length > 0
        ? qaItems.reduce((sum, q) => sum + (q.maxScore ?? 1), 0)
        : 8,
    [qaItems]
  );

  const allScored = React.useMemo(
    () => stage3Keys.every((k) => Boolean(draftQaScores[k])),
    [draftQaScores, stage3Keys]
  );

  const humanTotal = React.useMemo(
    () =>
      allScored
        ? stage3Keys.reduce(
            (sum, k) => sum + parseFloat(draftQaScores[k] || '0.0'),
            0
          )
        : null,
    [draftQaScores, allScored, stage3Keys]
  );
  const thresholds = activeProtocol?.qaThresholds ?? DEFAULT_QA_THRESHOLDS;
  const humanBand = humanTotal != null ? computeQaBand(humanTotal, thresholds) : null;
  const aiTotal =
    !hideAiForBlindMode && stageResult?.qaTotal != null
      ? stageResult.qaTotal.toFixed(1)
      : '—';

  if (qaItems.length === 0) {
    return (
      <div className="p-3 rounded border border-status-exclude-border bg-status-exclude-bg text-status-exclude-fg text-xs">
        This protocol version has no QA items.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Sticky Running Total & Band Header */}
      <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur-xs border-b border-default p-2 text-xs font-semibold flex items-center justify-between text-primary">
        <span>
          {humanTotal != null && humanBand != null
            ? `Your total ${humanTotal.toFixed(1)} / ${maxTotal} · ${formatEnumLabel(humanBand)} · AI ${aiTotal}`
            : `Your total — · AI ${aiTotal}`}
        </span>
      </div>

      {!hideAiForBlindMode && !stageResult && (
        <div className="p-3 rounded border border-default bg-subtle text-xs text-muted">
          No Stage 3 AI quality appraisal recorded yet. You can score {stage3Keys[0] ?? 'QA-1'} to {stage3Keys[stage3Keys.length - 1] ?? 'QA-8'} directly below.
        </div>
      )}

      {/* QA Items: Definition in popover, AI score & quote above each item, human score buttons */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Quality appraisal evaluations"
        className="space-y-3 pr-1"
      >
        {stage3Keys.map((key) => {
          const code = mapStage3KeyToQaCode(key);
          const qaMeta = qaItems.find((q) => q.key === key);
          const displayLabel = qaMeta ? formatQaItemLabel(qaMeta) : code;
          const aiItem = payload?.items[key];
          const qCheck = stageResult?.quoteChecks.find((q) => q.criterionCode === code);

          const quoteLabel = qCheck
            ? qCheck.quoteVerified
              ? qCheck.matchType === 'FUZZY'
                ? 'Quote verified (near match)'
                : qCheck.matchType === 'ELLIPSIS'
                ? 'Quote verified (ellipsis)'
                : 'Quote verified'
              : qCheck.matchType === 'CHECK_IN_PDF_VISUAL'
                ? 'Check in PDF (visual)'
                : 'Quote not found'
            : '';

          return (
            <div
              key={key}
              className="p-3 rounded border border-default bg-subtle space-y-2"
            >
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-1.5 w-full">
                  <span className="text-xs font-semibold text-primary break-words leading-snug">
                    {displayLabel}
                  </span>
                  {qaMeta && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Show definition for ${qaMeta.code}`}
                          className="text-muted hover:text-primary transition-colors p-0.5 rounded cursor-pointer shrink-0"
                        >
                          <Info className="h-3.5 w-3.5" />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent className="w-80 p-3 text-xs flex flex-col gap-1.5" align="start">
                        <span className="font-semibold text-primary">
                          {formatQaItemLabel(qaMeta)}
                        </span>
                        <span className="text-muted leading-relaxed whitespace-pre-line">
                          {qaMeta.rubric}
                        </span>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>

                {!hideAiForBlindMode && aiItem && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {qCheck && qCheck.matchType !== 'NOT_REQUIRED' && (
                      <StatusBadge
                        status={qCheck.quoteVerified ? 'include' : 'needs_review'}
                        label={quoteLabel}
                      />
                    )}
                    <StatusBadge
                      status={
                        aiItem.score === '1.0'
                          ? 'include'
                          : aiItem.score === '0.5'
                            ? 'needs_review'
                            : 'exclude'
                      }
                      label={`AI: ${aiItem.score}`}
                    />
                  </div>
                )}
              </div>

              {/* AI Reasoning & Quotes shown above the scoring buttons */}
              {!hideAiForBlindMode && aiItem && (
                <div className="space-y-1.5">
                  {aiItem.reasoning && (
                    <p className="text-xs text-muted leading-relaxed">{aiItem.reasoning}</p>
                  )}
                  {aiItem.quotes.map((q, idx) => {
                    const matchedCheck = stageResult?.quoteChecks.find(
                      (qc) => qc.criterionCode === code && qc.quote === q.quote
                    );
                    const verifiedPage = matchedCheck?.page ?? null;
                    return (
                      <blockquote
                        key={`${key}-q-${idx}`}
                        className="text-xs pl-2.5 border-l-2 border-accent text-primary leading-relaxed bg-surface/50 p-1.5 rounded"
                      >
                        &ldquo;{q.quote}&rdquo;{' '}
                        {q.location && <span className="text-muted font-mono">({q.location})</span>}
                        {verifiedPage && (
                          <button
                            type="button"
                            onClick={() => {
                              document.getElementById(`pdf-page-${verifiedPage}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }}
                            className="text-accent underline ml-1.5 font-mono cursor-pointer"
                          >
                            [Page {verifiedPage}]
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid={`btn-show-in-pdf-${key}-${idx}`}
                          onClick={() => {
                            onShowInPdf?.({
                              pageNumber: verifiedPage ?? 1,
                              quote: q.quote,
                              matchStart: matchedCheck?.matchStart,
                              matchEnd: matchedCheck?.matchEnd,
                              matchType: matchedCheck?.matchType,
                              similarityScore: matchedCheck?.similarityScore,
                              criterionCode: code,
                              label: qaMeta ? `${code}: ${formatQaItemLabel(qaMeta)}` : code,
                            });
                          }}
                          className="text-accent hover:underline ml-2 text-xs font-medium cursor-pointer"
                        >
                          Show in PDF
                        </button>
                      </blockquote>
                    );
                  })}
                </div>
              )}

              {/* Human scoring row: 1.0, 0.5, 0.0 */}
              <div className="flex items-center justify-between pt-1 border-t border-default/50">
                <span className="text-xs font-medium text-muted">Human Score:</span>
                <div className="flex items-center gap-1.5">
                  {(qaMeta?.options?.length ? qaMeta.options.map((v) => String(v)) : SCORE_OPTIONS).map((score) => {
                    const active = draftQaScores[key] === score;
                    return (
                      <button
                        key={score}
                        type="button"
                        aria-label={`${key} score ${score}`}
                        aria-pressed={active}
                        onClick={() => onSetQaItemScore(key, score)}
                        className={`h-7 px-2.5 rounded text-xs transition-colors border cursor-pointer ${
                          active
                            ? 'bg-accent text-accent-contrast border-accent font-semibold'
                            : 'bg-surface text-primary border-default hover:bg-subtle'
                        }`}
                      >
                        {score}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
