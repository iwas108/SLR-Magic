'use client';

import React from 'react';
import { Badge } from '@/ui/components/Badge';
import { ENUM_DISPLAY_LABELS, formatEnumLabel } from '@/ui/lib/enum-labels';
import { useWorkbenchMode, WorkbenchLink } from '@/ui/lib/workbench-mode';
import type { JourneyStageScreeningProof } from './journey-types';
import {
  criterionStatusVariant,
  decisionBadgeVariant,
  isNotRequiredQuote,
  quoteMatchVariant,
} from './journey-ui-helpers';

export function labelJourneyEnum(raw: string | null | undefined): string {
  if (!raw) return '—';
  const clean = raw.trim();
  if (ENUM_DISPLAY_LABELS[clean]) return formatEnumLabel(clean);
  const cleaned = clean.replace(/[_-]+/g, ' ').toLowerCase();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : clean;
}

const leftAccentBorder = (variant: ReturnType<typeof criterionStatusVariant>): string => {
  switch (variant) {
    case 'include':
      return 'border-l-[var(--status-include-border)]';
    case 'exclude':
      return 'border-l-[var(--status-exclude-border)]';
    case 'review':
      return 'border-l-[var(--status-review-border)]';
    default:
      return 'border-l-transparent';
  }
};

export function JourneyScreeningProofSection({
  id,
  title,
  proof,
  recordId,
  stage,
}: {
  readonly id?: string;
  readonly title: string;
  readonly proof: JourneyStageScreeningProof | null;
  readonly recordId?: string;
  readonly stage?: 'STAGE_1' | 'STAGE_2';
}): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  return (
    <div id={id} className="border-t border-default pt-3.5 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-primary">{title}</span>
        {proof ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={decisionBadgeVariant(proof.effectiveDecision)} className="text-xs">
              {labelJourneyEnum(proof.effectiveDecision)}
            </Badge>
            <Badge variant="secondary" className="text-xs">
              {labelJourneyEnum(proof.actor)}
            </Badge>
            {proof.primaryReason && proof.primaryReason !== 'NONE' && (
              <span data-identifier="true" className="text-xs font-mono text-muted px-1.5 py-0.5 rounded bg-subtle border border-default">
                {proof.primaryReason}
              </span>
            )}
          </div>
        ) : (
          <span className="text-xs text-muted">Not reached</span>
        )}
      </div>

      {proof?.aiRun && (
        <div className="text-xs text-muted font-mono bg-subtle/70 px-2.5 py-1.5 rounded-md flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span>
            Run <span data-identifier="true">{proof.aiRun.runId.slice(-8)}</span>
          </span>
          <span>·</span>
          <span data-identifier="true">v{proof.aiRun.protocolSemver}</span>
          <span>·</span>
          <span data-identifier="true">
            {proof.aiRun.modelId} ({labelJourneyEnum(proof.aiRun.thinkingLevel)})
          </span>
        </div>
      )}

      {proof && proof.criteria.length > 0 && (
        <div className="rounded-md border border-default bg-surface divide-y divide-default overflow-hidden">
          {proof.criteria.map((c) => {
            const statusVar = criterionStatusVariant(c.status);
            return (
              <div key={c.code} className={`px-3 py-2 text-xs border-l-2 ${leftAccentBorder(statusVar)}`}>
                <div className="flex items-center justify-between gap-2">
                  <span data-identifier="true" className="font-mono font-semibold text-primary">{c.code}</span>
                  <Badge variant={statusVar} className="text-xs px-1.5 py-0">
                    {labelJourneyEnum(c.status)}
                  </Badge>
                </div>
                {c.reasoning && <p className="text-secondary leading-relaxed whitespace-pre-wrap mt-1">{c.reasoning}</p>}
                {c.quotes.map((q, idx) =>
                  isNotRequiredQuote(q) ? (
                    <div key={idx} className="mt-1 text-xs text-muted">
                      No quote required
                    </div>
                  ) : (
                    <div
                      key={idx}
                      className="mt-1.5 rounded-r border-l-2 border-[var(--accent-primary)] bg-subtle/60 px-2.5 py-1.5 text-xs flex flex-col gap-1"
                    >
                      <span className="italic text-primary">&ldquo;{q.text}&rdquo;</span>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={quoteMatchVariant(q.matchStatus)} className="text-xs px-1.5 py-0">
                          {labelJourneyEnum(q.matchStatus)}{q.page ? `, p.${q.page}` : ''}
                        </Badge>
                        {isReadOnly && recordId && stage === 'STAGE_2' && q.text && (
                          <WorkbenchLink
                            href={`/?screen=review&stage=STAGE_2&filter=ALL_SCREENED&record=${encodeURIComponent(recordId)}&view=pdf${q.page ? `&page=${q.page}` : ''}&quote=${encodeURIComponent(q.text)}`}
                            className="text-xs underline text-[var(--accent-primary)] hover:opacity-80"
                          >
                            Verify in PDF
                          </WorkbenchLink>
                        )}
                      </div>
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}

      {proof?.humanDecision && (
        <div className="border-l-2 border-[var(--accent-primary)] bg-subtle/80 px-3 py-2 rounded-r text-xs flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-primary">
            <span>Human decision:</span>
            <Badge variant={decisionBadgeVariant(proof.humanDecision.decision)} className="text-xs px-1.5 py-0">
              {labelJourneyEnum(proof.humanDecision.decision)}
            </Badge>
            {proof.humanDecision.primaryReason && proof.humanDecision.primaryReason !== 'NONE' && (
              <span data-identifier="true" className="font-mono text-muted font-normal">
                ({proof.humanDecision.primaryReason})
              </span>
            )}
          </div>
          {proof.humanDecision.rationale && <div className="text-secondary">{proof.humanDecision.rationale}</div>}
        </div>
      )}

      {proof?.v1Reference && (
        <div className="text-xs text-muted px-1">
          v1 reference: <strong className="text-secondary">{labelJourneyEnum(proof.v1Reference.decision)}</strong>
          {proof.v1Reference.reason ? ` (${proof.v1Reference.reason})` : ''}
          {proof.v1Reference.notes ? ` — ${proof.v1Reference.notes}` : ''}
        </div>
      )}
    </div>
  );
}
