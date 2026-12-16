'use client';

import * as React from 'react';
import { Info } from 'lucide-react';
import type {
  Stage1CriterionKey,
  Stage1Payload,
  StageResult,
} from '@/domain/screening/types';
import { mapStage1KeyToExclusionCode } from '@/domain/screening/types';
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

export interface ReviewStage1CriteriaSectionProps {
  readonly stageResult?: StageResult | null;
  readonly activeProtocol?: ProtocolVersionUiDto | null;
  readonly hideAiForBlindMode: boolean;
}

const STAGE1_KEYS: readonly Stage1CriterionKey[] = ['EC1', 'EC2', 'EC3'];

function isStage1Payload(payload: unknown): payload is Stage1Payload {
  return Boolean(
    payload &&
      typeof payload === 'object' &&
      'criteria' in payload &&
      payload.criteria &&
      typeof payload.criteria === 'object'
  );
}

export function ReviewStage1CriteriaSection({
  stageResult,
  activeProtocol,
  hideAiForBlindMode,
}: ReviewStage1CriteriaSectionProps): React.ReactElement {
  const protocolCriteria = React.useMemo(
    () => getProtocolCriteria(activeProtocol),
    [activeProtocol]
  );

  const stage1Keys = React.useMemo<readonly Stage1CriterionKey[]>(() => {
    const dynamic = protocolCriteria
      .filter((c) => !c.stage || c.stage === 'STAGE_1_TA' || c.stage === 'STAGE_1_2_BOTH')
      .map((c) => c.code.replace(/-/g, ''));
    return dynamic.length > 0 ? dynamic : STAGE1_KEYS;
  }, [protocolCriteria]);

  const s1Payload =
    stageResult && isStage1Payload(stageResult.payload)
      ? stageResult.payload
      : null;

  if (protocolCriteria.length === 0) {
    return (
      <div className="p-3 rounded border border-status-exclude-border bg-status-exclude-bg text-status-exclude-fg text-xs">
        This protocol version has no criteria.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!hideAiForBlindMode && stageResult && s1Payload && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted mb-2">
          <div>
            <strong>AI Derived:</strong>{' '}
            <span className="font-semibold text-primary">
              {formatEnumLabel(stageResult.decision)}
              {stageResult.primaryCode !== 'NONE'
                ? ` (${stageResult.primaryCode})`
                : ''}
            </span>
            {s1Payload.twin_label ? (
              <>
                {' '}· <strong>Twin:</strong> <span>{formatEnumLabel(s1Payload.twin_label)}</span>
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
      {!hideAiForBlindMode && stageResult && !s1Payload && (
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
        aria-label="Stage 1 criterion evaluations"
        className="space-y-2"
      >
        {stage1Keys.map((key) => {
          const code = mapStage1KeyToExclusionCode(key);
          const crit = s1Payload ? s1Payload.criteria[key] : null;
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
                  {crit.quote && (
                    <blockquote className="text-xs pl-2.5 border-l-2 border-accent text-primary leading-relaxed bg-surface/50 p-1.5 rounded">
                      &ldquo;{crit.quote}&rdquo;
                    </blockquote>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
