'use client';

import React from 'react';
import { EyeOff, Check, X } from 'lucide-react';
import type { ExclusionCode, ScreeningDecision } from '@/domain/screening/types';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type {
  EligibilityCriterion,
} from '@/domain/protocol/protocol-version';
import { findCriterionByCode } from '@/ui/lib/protocol-criteria';
import type { UiSampleMemberReviewItem } from '../validation-types';

export function ValidationBlindReaderPane(props: {
  readonly sampleId?: string | null;
  readonly sampleStage?: string | null;
  readonly activeItem: UiSampleMemberReviewItem | null;
  readonly activeIndex: number;
  readonly totalItems: number;
  readonly allowedCodes: readonly ExclusionCode[];
  readonly criteria?: ReadonlyArray<EligibilityCriterion>;
  readonly isAuditComplete?: boolean;
  readonly decision: ScreeningDecision;
  readonly codes: readonly ExclusionCode[];
  readonly rationale: string;
  readonly busy: boolean;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  readonly onChangeDecision: (decision: ScreeningDecision) => void;
  readonly onToggleCode: (code: ExclusionCode) => void;
  readonly onChangeRationale: (rationale: string) => void;
  readonly onSaveBlind: () => void;
  readonly onPromoteFalseNegative?: (recordId: string) => void | Promise<void>;
}): React.ReactElement {
  const { activeItem } = props;
  const [promotingRecordId, setPromotingRecordId] = React.useState<string | null>(null);
  const [promotedRecordIds, setPromotedRecordIds] = React.useState<ReadonlySet<string>>(() => new Set());

  React.useEffect(() => {
    setPromotedRecordIds(new Set());
  }, [props.sampleId]);

  if (!activeItem) {
    return (
      <div className="border border-default rounded p-6 bg-surface text-sm text-muted">
        No sample member selected. Enter a seed string and draw a sample on the
        left to start blind screening.
      </div>
    );
  }

  const isSaved = Boolean(activeItem.blindDecision);
  const isAlreadyPromoted = Boolean(activeItem.isPromoted) || promotedRecordIds.has(activeItem.recordId);
  const isPromotingCurrent = promotingRecordId === activeItem.recordId;

  const handlePromoteClick = async (recordId: string) => {
    if (!props.onPromoteFalseNegative || isAlreadyPromoted || isPromotingCurrent || props.busy) return;
    setPromotingRecordId(recordId);
    try {
      await props.onPromoteFalseNegative(recordId);
      setPromotedRecordIds((prev) => {
        const next = new Set(prev);
        next.add(recordId);
        return next;
      });
    } finally {
      setPromotingRecordId(null);
    }
  };

  return (
    <div
      tabIndex={0}
      aria-label="Blind audit review pane"
      className="border border-default rounded p-5 bg-surface flex flex-col gap-4 overflow-y-auto h-full focus:outline-none focus:ring-1 focus:ring-accent"
    >
      <div className="flex items-start justify-between gap-4 border-b border-default pb-3" data-identifier="blind-reader-paper">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-mono text-muted">
            Sample Order #{activeItem.sampleOrder} of {props.totalItems} • Record{' '}
            {activeItem.recordId.slice(-8)}
          </div>
          <h3 className="text-base font-semibold mt-1 text-primary break-words">
            {activeItem.title}
          </h3>
          <p className="text-xs text-muted mt-0.5">
            {activeItem.authors || 'Unknown authors'} ({activeItem.year ?? 'n.d.'})
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            size="sm"
            variant="outline"
            disabled={props.activeIndex <= 0}
            onClick={props.onPrev}
            className="text-xs h-7 px-2"
          >
            Prev
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={props.activeIndex + 1 >= props.totalItems}
            onClick={props.onNext}
            className="text-xs h-7 px-2"
          >
            Next
          </Button>
        </div>
      </div>

      <div
        data-identifier="paper-abstract"
        className="text-base leading-[1.6] max-w-[80ch] whitespace-pre-wrap bg-subtle p-4 rounded border border-default text-primary"
      >
        {activeItem.abstract || '(No abstract text recorded)'}
      </div>

      {/* Carry-over Rule 8: AI decision shielded until entire sample is completed */}
      {props.isAuditComplete && activeItem.aiDecisionRevealed !== null ? (
        <div className="text-xs p-3 rounded border border-default bg-subtle text-primary flex items-center justify-between">
          <div className="flex flex-col gap-1.5">
            <span>
              Unblinded AI decision:{' '}
              <strong>{formatEnumLabel(activeItem.aiDecisionRevealed)}</strong>
              {activeItem.aiDecisionRevealed === 'EXCLUDE' &&
              activeItem.aiPrimaryCodeRevealed &&
              activeItem.aiPrimaryCodeRevealed !== 'NONE'
                ? (() => {
                    const crit = props.criteria
                      ? findCriterionByCode(
                          props.criteria,
                          activeItem.aiPrimaryCodeRevealed
                        )
                      : null;
                    return ` — ${crit ? `${crit.code} ${crit.title}` : activeItem.aiPrimaryCodeRevealed}`;
                  })()
                : ''}
            </span>
            {activeItem.blindDecision === 'INCLUDE' &&
              activeItem.aiDecisionRevealed === 'EXCLUDE' &&
              props.onPromoteFalseNegative && (
                <div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={props.busy || isPromotingCurrent || isAlreadyPromoted}
                    onClick={() => void handlePromoteClick(activeItem.recordId)}
                    className="text-xs h-7 px-2 font-semibold border-status-include-border text-status-include-fg hover:bg-status-include-bg/30"
                  >
                    {isAlreadyPromoted
                      ? 'Promoted'
                      : `Promote to ${props.sampleStage === 'STAGE_2' ? 'Stage 2' : 'Stage 1'} Human Include`}
                  </Button>
                </div>
              )}
          </div>
          <StatusBadge
            status={
              activeItem.blindDecision === activeItem.aiDecisionRevealed
                ? 'include'
                : 'needs_review'
            }
            label={
              activeItem.blindDecision === activeItem.aiDecisionRevealed
                ? 'Agreement'
                : 'Disagreement'
            }
          />
        </div>
      ) : (
        <div
          data-testid="blind-mode-shield"
          className="text-xs p-3 rounded border border-default bg-subtle text-muted flex items-center gap-2"
        >
          <EyeOff className="h-4 w-4 shrink-0" />
          <span>
            {isSaved
              ? 'AI decision shielded until entire audit sample is completed (Carry-over Rule 8)'
              : 'AI decision hidden (blind audit mode) — save your decision below to record review'}
          </span>
        </div>
      )}

      <div className="border-t border-default pt-3 flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold text-primary">Blind Decision:</span>
          <div className="flex items-center gap-1.5 p-0.5 rounded border border-default bg-subtle">
            <button
              type="button"
              aria-label="INCLUDE"
              onClick={() => props.onChangeDecision('INCLUDE')}
              className={`h-7 px-3 rounded text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                props.decision === 'INCLUDE'
                  ? 'bg-status-include-bg text-status-include-fg border border-status-include-border'
                  : 'text-muted hover:text-primary'
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              <span>Include</span>
            </button>
            <button
              type="button"
              aria-label="EXCLUDE"
              onClick={() => props.onChangeDecision('EXCLUDE')}
              className={`h-7 px-3 rounded text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                props.decision === 'EXCLUDE'
                  ? 'bg-status-exclude-bg text-status-exclude-text border border-status-exclude-border ring-1 ring-status-exclude-border font-bold'
                  : 'text-muted hover:text-primary'
              }`}
            >
              <X className="h-3.5 w-3.5" />
              <span>Exclude</span>
            </button>
          </div>
        </div>

        {props.decision === 'EXCLUDE' && (
          <div className="flex flex-wrap items-center gap-1.5 p-2 rounded border border-status-exclude-border bg-subtle">
            <span className="text-xs font-semibold text-primary mr-1">
              Exclusion Reason(s):
            </span>
            {props.allowedCodes.map((code) => {
              const active = props.codes.includes(code);
              const crit = props.criteria
                ? findCriterionByCode(props.criteria, code)
                : null;
              const label = crit ? `${crit.code} ${crit.title}` : code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => props.onToggleCode(code)}
                  className={`px-2.5 py-1 rounded text-xs border transition-colors cursor-pointer ${
                    active
                      ? 'bg-status-exclude-bg text-status-exclude-text border-2 border-status-exclude-border font-bold ring-1 ring-status-exclude-border shadow-xs'
                      : 'bg-surface text-primary border-default hover:bg-subtle'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-2">
          <Input
            aria-label="Blind audit rationale"
            type="text"
            placeholder="Optional audit rationale or notes..."
            value={props.rationale}
            onChange={(e) => props.onChangeRationale(e.target.value)}
            className="flex-1 h-8 text-xs bg-surface"
          />
          <Button
            size="sm"
            disabled={props.busy}
            onClick={props.onSaveBlind}
            className="text-xs h-8 px-4 font-semibold"
          >
            Save Blind Decision
          </Button>
        </div>
      </div>
    </div>
  );
}
