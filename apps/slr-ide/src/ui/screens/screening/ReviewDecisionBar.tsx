'use client';

import * as React from 'react';
import { Check, X, Flag } from 'lucide-react';
import type {
  ExclusionCode,
  HumanDecision,
  ScreeningDecision,
} from '@/domain/screening/types';
import type { EligibilityCriterion } from '@/domain/protocol/protocol-version';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { findCriterionByCode } from '@/ui/lib/protocol-criteria';
import { formatEnumLabel } from '@/ui/lib/enum-labels';

export interface ReviewDecisionBarProps {
  readonly humanDecision?: HumanDecision | null;
  readonly protocolSemver?: string | null;
  readonly draftDecision: ScreeningDecision;
  readonly draftCodes: ReadonlyArray<ExclusionCode>;
  readonly draftRationale: string;
  readonly stageCodes: ReadonlyArray<ExclusionCode>;
  readonly protocolCriteria: ReadonlyArray<EligibilityCriterion>;
  readonly busy: boolean;
  readonly onSelectDecision: (decision: ScreeningDecision) => void;
  readonly onToggleCode: (code: ExclusionCode) => void;
  readonly onChangeRationale: (rationale: string) => void;
  readonly onSaveDecision: () => Promise<void>;
}

export function ReviewDecisionBar({
  humanDecision,
  protocolSemver,
  draftDecision,
  draftCodes,
  draftRationale,
  stageCodes,
  protocolCriteria,
  busy,
  onSelectDecision,
  onToggleCode,
  onChangeRationale,
  onSaveDecision,
}: ReviewDecisionBarProps): React.ReactElement {
  const isFlagged = draftRationale.includes('[FLAGGED]');

  return (
    <div className="border-t border-default bg-subtle p-3 flex flex-col gap-2.5 shrink-0 select-none">
      <div className="flex items-center justify-between text-xs text-muted">
        <span className="font-medium">Human Verification Decision</span>
        {humanDecision && (
          <span>
            Last: {formatEnumLabel(humanDecision.decision)}
            {humanDecision.primaryCode && humanDecision.primaryCode !== 'NONE'
              ? ` (${humanDecision.allCodes.join(', ')})`
              : ''}
            {protocolSemver ? ` (${protocolSemver.startsWith('v') ? protocolSemver : `v${protocolSemver}`})` : ''}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Two-option toggle for Include / Exclude */}
        <div className="flex items-center gap-1.5 p-0.5 rounded border border-default bg-surface shrink-0">
          <button
            type="button"
            onClick={() => onSelectDecision('INCLUDE')}
            aria-pressed={draftDecision === 'INCLUDE' && !isFlagged}
            className={`h-8 px-3 rounded text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap min-w-[105px] ${
              draftDecision === 'INCLUDE' && !isFlagged
                ? 'bg-status-include-bg text-status-include-fg border border-status-include-border'
                : 'text-muted hover:text-primary hover:bg-subtle'
            }`}
          >
            <Check className="h-3.5 w-3.5 shrink-0" />
            <span>Include (I)</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectDecision('EXCLUDE')}
            aria-pressed={draftDecision === 'EXCLUDE' && !isFlagged}
            className={`h-8 px-3 rounded text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap min-w-[105px] ${
              draftDecision === 'EXCLUDE' && !isFlagged
                ? 'bg-status-exclude-bg text-status-exclude-fg border border-status-exclude-border'
                : 'text-muted hover:text-primary hover:bg-subtle'
            }`}
          >
            <X className="h-3.5 w-3.5 shrink-0" />
            <span>Exclude (E)</span>
          </button>
        </div>

        <Button
          size="sm"
          variant={isFlagged ? 'secondary' : 'outline'}
          onClick={() => {
            const next = isFlagged
              ? draftRationale.replace('[FLAGGED]', '').trim()
              : `[FLAGGED] ${draftRationale}`.trim();
            onChangeRationale(next);
          }}
          aria-pressed={isFlagged}
          className="h-8 text-xs gap-1.5 shrink-0 whitespace-nowrap min-w-[130px]"
        >
          <Flag className="h-3.5 w-3.5 shrink-0" />
          <span>Flag for later (F)</span>
        </Button>
      </div>

      {/* Inline reason list when Exclude is selected */}
      {draftDecision === 'EXCLUDE' && !isFlagged && (
        <div className="p-2 rounded border border-status-exclude-border bg-surface flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted">
            Select primary exclusion criterion:
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-36 overflow-y-auto">
            {stageCodes.map((code) => {
              const active = draftCodes.includes(code);
              const pCrit = findCriterionByCode(protocolCriteria, code);
              const title = pCrit ? pCrit.title : code;
              const digit = code.replace(/\D/g, '');

              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => onToggleCode(code)}
                  aria-pressed={active}
                  title={`${code} · ${title}`}
                  className={`min-h-7 px-2 py-1 rounded text-xs text-left border transition-colors cursor-pointer break-words leading-tight ${
                    active
                      ? 'bg-status-exclude-bg text-status-exclude-text border-2 border-status-exclude-border font-bold ring-1 ring-status-exclude-border shadow-xs'
                      : 'bg-subtle text-primary border-default hover:bg-surface'
                  }`}
                >
                  <span className="font-semibold">{code} ({digit})</span> · {title}
                </button>
              );
            })}
          </div>
          {draftCodes.length === 0 && (
            <span className="text-xs text-muted">
              Select at least one exclusion criterion to save.
            </span>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1">
        <Input
          id="human-rationale-input"
          value={draftRationale}
          onChange={(e) => onChangeRationale(e.target.value)}
          placeholder="Reviewer rationale / notes (optional)..."
          className="h-7 text-xs bg-surface"
          aria-label="Reviewer rationale / notes (optional)"
        />
      </div>

      <Button
        size="sm"
        disabled={busy || (draftDecision === 'EXCLUDE' && !isFlagged && draftCodes.length === 0)}
        onClick={() => void onSaveDecision()}
        className="w-full text-xs font-semibold h-8 whitespace-nowrap"
      >
        Save Human Decision{' '}
        <span className="font-mono text-xs ml-1">(Ctrl+Enter)</span>
      </Button>
    </div>
  );
}
