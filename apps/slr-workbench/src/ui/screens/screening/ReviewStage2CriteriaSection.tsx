'use client';

import * as React from 'react';
import { Info } from 'lucide-react';
import type {
  Stage2CriterionKey,
  Stage2Payload,
  StageResult,
} from '@/domain/screening/types';
import { mapStage2KeyToExclusionCode } from '@/domain/screening/types';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/ui/components/Popover';
import {
  getProtocolCriteria,
  findCriterionByCode,
  formatCriterionLabel,
} from '@/ui/lib/protocol-criteria';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { ProtocolVersionUiDto } from '@/ui/types';
import type { PdfHighlightSpan } from '@/ui/components/PdfCanvasViewer';

export interface ReviewStage2CriteriaSectionProps {
  readonly stageResult: StageResult | null;
  readonly payload: Stage2Payload | null;
  readonly activeProtocol?: ProtocolVersionUiDto | null;
  readonly hideAiForBlindMode: boolean;
  readonly onShowInPdf?: (highlight: PdfHighlightSpan) => void;
  readonly onJumpToPage?: (pageNum: number) => void;
}

const STAGE2_KEYS: readonly Stage2CriterionKey[] = [
  'EC1',
  'EC4',
  'EC5',
  'EC6',
  'EC7',
  'EC8',
  'EC9',
];

export function ReviewStage2CriteriaSection({
  stageResult,
  payload,
  activeProtocol,
  hideAiForBlindMode,
  onShowInPdf,
  onJumpToPage,
}: ReviewStage2CriteriaSectionProps): React.ReactElement {
  const protocolCriteria = React.useMemo(
    () => getProtocolCriteria(activeProtocol),
    [activeProtocol]
  );
  const stage2Keys = React.useMemo<readonly Stage2CriterionKey[]>(() => {
    const dynamic = protocolCriteria
      .filter((c) => !c.stage || c.stage === 'STAGE_2_FT' || c.stage === 'STAGE_1_2_BOTH')
      .map((c) => c.code.replace(/-/g, ''));
    return dynamic.length > 0 ? dynamic : STAGE2_KEYS;
  }, [protocolCriteria]);

  if (protocolCriteria.length === 0) {
    return (
      <div className="p-3 rounded border border-status-exclude-border bg-status-exclude-bg text-status-exclude-fg text-xs">
        This protocol version has no criteria.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!hideAiForBlindMode && stageResult && payload && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted mb-2">
          <div>
            <strong>AI Derived:</strong>{' '}
            <span className="font-semibold text-primary">
              {formatEnumLabel(stageResult.decision)}
              {stageResult.primaryCode !== 'NONE'
                ? ` (${stageResult.primaryCode})`
                : ''}
            </span>
            {payload.twin_label ? (
              <>
                {' '}· <strong>Twin label:</strong>{' '}
                <span>{formatEnumLabel(payload.twin_label)}</span>
              </>
            ) : null}
          </div>
          {stageResult.needsHumanReasons.length > 0 && (
            <div className="text-status-review-fg">
              Flags:{' '}
              {stageResult.needsHumanReasons.map(formatEnumLabel).join(', ')}
            </div>
          )}
        </div>
      )}
      {!hideAiForBlindMode && stageResult && !payload && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted mb-2">
          <div>
            <strong>AI:</strong>{' '}
            <span className="font-semibold text-primary">No model decision</span>
          </div>
          {stageResult.needsHumanReasons.length > 0 && (
            <div className="text-status-review-fg">
              Flags:{' '}
              {stageResult.needsHumanReasons.map(formatEnumLabel).join(', ')}
            </div>
          )}
        </div>
      )}

      <div
        tabIndex={0}
        role="region"
        aria-label="Criterion evaluations"
        className="space-y-2 pr-1"
      >
        {stage2Keys.map((key) => {
          const code = mapStage2KeyToExclusionCode(key);
          const crit = payload ? payload.criteria[key] : null;
          const protocolCrit = findCriterionByCode(protocolCriteria, code);
          const qCheck = stageResult?.quoteChecks.find(
            (q) => q.criterionCode === code
          );
          const displayLabel = protocolCrit
            ? formatCriterionLabel(protocolCrit)
            : code;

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
              className="p-3 rounded border border-default bg-subtle space-y-1.5"
            >
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-1.5 w-full">
                  <span className="text-xs font-semibold text-primary break-words leading-snug">
                    {displayLabel}
                  </span>
                  {protocolCrit && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Show definition for ${protocolCrit.code}`}
                          className="text-muted hover:text-primary transition-colors p-0.5 rounded cursor-pointer shrink-0"
                        >
                          <Info className="h-3.5 w-3.5" />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        className="w-80 p-3 text-xs flex flex-col gap-1.5"
                        align="start"
                      >
                        <span className="font-semibold text-primary">
                          {formatCriterionLabel(protocolCrit)}
                        </span>
                        <span className="text-muted leading-relaxed">
                          <strong>Exclude if:</strong> {protocolCrit.excludeIf}
                        </span>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>

                {!hideAiForBlindMode && crit && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {qCheck && qCheck.matchType !== 'NOT_REQUIRED' && (
                      <StatusBadge
                        status={
                          qCheck.quoteVerified ? 'include' : 'needs_review'
                        }
                        label={quoteLabel}
                      />
                    )}
                    <StatusBadge
                      status={crit.status === 'VIOLATED' ? 'exclude' : 'include'}
                      label={crit.status === 'VIOLATED' ? 'Not met' : 'Met'}
                    />
                  </div>
                )}
              </div>

              {!hideAiForBlindMode && crit && (
                <>
                  <p className="text-xs text-muted leading-relaxed">
                    {crit.reasoning}
                  </p>
                  {crit.quotes && crit.quotes.map((q, idx) => {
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
                        {q.location && (
                          <span className="text-muted font-mono">({q.location})</span>
                        )}
                        {verifiedPage && (
                          <button
                            type="button"
                            onClick={() => {
                              if (onJumpToPage) onJumpToPage(verifiedPage);
                              else document.getElementById(`pdf-page-${verifiedPage}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
                              label: protocolCrit?.title
                                ? `${code} · ${protocolCrit.title}`
                                : code,
                            });
                          }}
                          className="text-accent hover:underline ml-2 text-xs font-medium cursor-pointer"
                        >
                          Show in PDF
                        </button>
                      </blockquote>
                    );
                  })}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
