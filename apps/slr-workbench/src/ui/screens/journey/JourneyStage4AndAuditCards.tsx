'use client';

import React from 'react';
import { Badge } from '@/ui/components/Badge';
import { WorkbenchLink } from '@/ui/lib/workbench-mode';
import { labelJourneyEnum as labelEnum } from './JourneyScreeningProofSection';
import { JourneyStage4AnatomyStrip } from './JourneyStage4AnatomyStrip';
import type { RecordJourneyDetailDto } from './journey-types';
import { quoteMatchVariant, rmnDimVariant, stage4StatusVariant } from './journey-ui-helpers';

export function JourneyStage4AndAuditCards({
  detail,
  focusStage = null,
  renderRecordLink,
}: {
  readonly detail: RecordJourneyDetailDto;
  readonly focusStage?: 'stage3' | 'stage4' | null;
  readonly renderRecordLink: (id: string, label?: string) => React.ReactNode;
}): React.ReactElement {
  const hasEdgeDtMeta = Boolean(detail.stage4.rmnDimensions || detail.stage4.hostTier || detail.stage4.topology);
  const hitlList = detail.hitlProvenance ?? [];

  return (
    <>
      <div
        id="journey-proof-stage4"
        className={`border-t border-default pt-3.5 flex flex-col gap-2 text-xs ${focusStage === 'stage4' ? 'rounded-md p-2.5 ring-1 ring-[var(--accent-primary)] bg-surface' : ''}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-primary">Stage 4 — Structured Coding</span>
          {detail.stage4.status === 'NA' ? (
            <span className="text-xs text-muted">Not applicable</span>
          ) : (
            <Badge variant={stage4StatusVariant(detail.stage4.status)} className="text-xs">
              {labelEnum(detail.stage4.status)}
            </Badge>
          )}
        </div>
        {detail.stage4.status === 'WITHHELD_D38' && (
          <div className="rounded-md border border-[var(--status-review-border)] bg-[var(--status-review-bg)] p-2.5 text-[var(--status-review-text)]">
            Independent Core Blind Lock (D38): Stage 4 coding fields are withheld until blind independent coding completes.
          </div>
        )}
        {detail.stage4.status === 'COMPANION_D23' && detail.stage4.primaryStudyRecordId && (
          <div className="rounded-md border border-default bg-subtle p-4 text-secondary flex items-center gap-1">
            <span>Companion report (D23) linked to primary study</span>
            {renderRecordLink(detail.stage4.primaryStudyRecordId, detail.stage4.primaryStudyRecordId)}
          </div>
        )}
        {detail.stage4.status === 'CODED' && (
          <div className="rounded-md border border-default bg-surface p-4 flex flex-col gap-2.5">
            <div className="text-muted font-mono text-xs tabular-nums">
              Coder: {detail.stage4.coderType ? labelEnum(detail.stage4.coderType) : 'Unknown'} · Codebook {detail.stage4.codebookVersion ? `v${detail.stage4.codebookVersion}` : '—'}
              {detail.stage4.rmnDimensions ? ` · R:${detail.stage4.rCount} M:${detail.stage4.mCount} N:${detail.stage4.nCount}` : ''}
              {` · Supersessions: ${detail.stage4.supersessionCount}`}
            </div>
            {detail.stage4.rmnDimensions && (
              <div className="flex flex-wrap gap-1">
                {Object.entries(detail.stage4.rmnDimensions).map(([dim, st]) => (
                  <Badge key={dim} variant={rmnDimVariant(st)} className="text-xs px-1.5 py-0 font-mono">
                    {labelEnum(dim)}: {st}
                  </Badge>
                ))}
              </div>
            )}
            {detail.stage4.validationFlags.length > 0 && (
              <div className="text-[var(--status-review-text)]">Flags: {detail.stage4.validationFlags.join('; ')}</div>
            )}
            {detail.stage4.humanNote && <div className="text-secondary">Note: {detail.stage4.humanNote}</div>}
            {hasEdgeDtMeta && <JourneyStage4AnatomyStrip recordId={detail.recordId} stage4={detail.stage4} />}
            {(detail.stage4.extractedFields?.length ?? 0) > 0 && (
              <div className="rounded-md border border-default bg-subtle/40 divide-y divide-default overflow-hidden">
                {detail.stage4.extractedFields!.map((f) => (
                  <div key={f.key} className="px-3 py-2 flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-primary">{f.label}</span>
                      <span data-identifier="true" className="font-mono text-xs text-secondary text-right">{f.value}</span>
                    </div>
                    {f.quotes.map((q) => (
                      <div key={q.id} className="rounded-r border-l-2 border-[var(--accent-primary)] bg-surface px-2.5 py-1 text-muted flex flex-col gap-0.5">
                        <span className="italic text-primary">&ldquo;{q.text}&rdquo;</span>
                        <div className="flex items-center gap-2">
                          <Badge variant={quoteMatchVariant(q.matchStatus)} className="text-xs px-1.5 py-0">
                            {labelEnum(q.matchStatus)}{q.page ? `, p.${q.page}` : ''}
                          </Badge>
                          <WorkbenchLink
                            href={`/?screen=coding&record=${encodeURIComponent(detail.recordId)}${q.page ? `&page=${q.page}` : ''}&quote=${encodeURIComponent(q.text)}`}
                            className="text-xs underline text-[var(--accent-primary)] hover:opacity-80"
                          >
                            Verify in PDF
                          </WorkbenchLink>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {hitlList.length > 0 && (
        <div id="journey-proof-hitl" className="border-t border-default pt-3.5 flex flex-col gap-1.5 text-xs">
          <span className="text-[13px] font-semibold text-primary">HITL Provenance ({hitlList.length})</span>
          <div className="rounded-md border border-default bg-surface divide-y divide-default overflow-hidden">
            {hitlList.map((h) => (
              <div key={h.id} className="px-3 py-2 flex flex-col gap-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-primary">
                    Stage {h.stage} · {labelEnum(h.track)} · Reviewer <span className="font-mono">{h.reviewerId}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="include" className="text-xs px-1.5 py-0">{labelEnum(h.provenanceBadge)}</Badge>
                    <Badge variant="secondary" className="text-xs px-1.5 py-0">{labelEnum(h.decision)}</Badge>
                  </div>
                </div>
                {h.rationale && <div className="text-secondary">{h.rationale}</div>}
                <div className="text-muted font-mono text-xs">{h.signedAt.slice(0, 19).replace('T', ' ')}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {detail.auditEvents.length > 0 && (
        <div className="border-t border-default pt-3.5 flex flex-col gap-1.5 text-xs">
          <span className="text-[13px] font-semibold text-primary">Audit Trail ({detail.auditEvents.length})</span>
          <div className="rounded-md border border-default bg-surface divide-y divide-default overflow-hidden">
            {detail.auditEvents.slice(0, 12).map((ev) => (
              <details key={ev.id} className="px-3 py-1.5 text-xs">
                <summary className="text-muted font-mono tabular-nums flex items-center justify-between gap-2 cursor-pointer list-none">
                  <span data-identifier="true">{ev.createdAt.slice(0, 19).replace('T', ' ')}</span>
                  <span className="text-secondary font-sans">{labelEnum(ev.eventType)}</span>
                </summary>
                {ev.payload && (
                  <pre className="mt-1.5 p-2 rounded bg-subtle text-xs font-mono overflow-x-auto text-secondary">
                    {JSON.stringify(ev.payload, null, 2)}
                  </pre>
                )}
              </details>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
