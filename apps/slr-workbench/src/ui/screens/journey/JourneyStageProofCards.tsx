'use client';

import React from 'react';
import { Badge } from '@/ui/components/Badge';
import { useWorkbenchMode, WorkbenchLink } from '@/ui/lib/workbench-mode';
import { JourneyScreeningProofSection, labelJourneyEnum } from './JourneyScreeningProofSection';
import { JourneyStage4AnatomyStrip } from './JourneyStage4AnatomyStrip';
import type { RecordJourneyDetailDto } from './journey-types';
import {
  qaBandVariant,
  qaScoreVariant,
  retrievalStatusVariant,
  rmnDimVariant,
  sourceRowStatusVariant,
  stage4StatusVariant,
} from './journey-ui-helpers';

const labelEnum = labelJourneyEnum;

export function JourneyStageProofCards({
  detail,
  focusStage = null,
  onSelectRecord,
}: {
  readonly detail: RecordJourneyDetailDto;
  readonly focusStage?: 'stage3' | 'stage4' | null;
  readonly onSelectRecord?: (recordId: string) => void;
}): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const retStep = detail.steps.find((s) => s.stage === 'RET');
  const retrievalSkipped =
    retStep?.status === 'SKIPPED' && detail.retrieval.files.length === 0 && detail.retrieval.derivatives.length === 0;

  const renderRecordLink = (id: string, label?: string) =>
    onSelectRecord ? (
      <button
        key={id}
        type="button"
        onClick={() => onSelectRecord(id)}
        data-identifier="true"
        className="font-mono font-semibold underline cursor-pointer text-[var(--accent-primary)] hover:opacity-80"
      >
        {label ?? id.slice(-8)}
      </button>
    ) : (
      <span key={id} data-identifier="true" className="font-mono font-semibold">{label ?? id.slice(-8)}</span>
    );

  return (
    <div className="flex flex-col gap-3.5">
      <div id="journey-proof-stage0" className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold text-primary">Stage 0 — Raw Import Provenance</span>
        {detail.stage0Sources.length === 0 && detail.snowballLinks.length === 0 ? (
          <div className="text-xs text-muted">No raw import rows recorded.</div>
        ) : (
          <div className="rounded-md border border-default bg-surface divide-y divide-default overflow-hidden">
            {detail.stage0Sources.map((src) => (
              <div key={src.sourceRowId} className="px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-primary">
                    {src.sourceDb} ({labelEnum(src.prismaColumn)})
                  </span>
                  <Badge variant={sourceRowStatusVariant(src.status)} className="text-xs px-1.5 py-0">
                    {labelEnum(src.status)}{src.matchedBy ? ` · ${labelEnum(src.matchedBy)}` : ''}
                  </Badge>
                </div>
                <div data-identifier="true" className="text-muted font-mono text-xs mt-0.5 truncate" title={src.batchFileName}>
                  {src.batchFileName} · row #{src.rowIndex} · sha256:{src.batchFileSha256.slice(0, 10)}
                </div>
              </div>
            ))}
          </div>
        )}
        {detail.snowballLinks.map((sb) => (
          <div key={sb.id} className="text-xs text-secondary flex items-center gap-1">
            <span>Snowball ({labelEnum(sb.direction)}) from seed</span>
            {renderRecordLink(sb.seedRecordId)}
          </div>
        ))}
      </div>

      {(detail.dedupe.canonicalTargetId ||
        detail.dedupe.mergedChildren.length > 0 ||
        detail.dedupe.companionRecords.length > 0 ||
        detail.dedupe.decisions.length > 0) && (
        <div id="journey-proof-dedup" className="border-t border-default pt-3.5 flex flex-col gap-1.5 text-xs">
          <span className="text-[13px] font-semibold text-primary">Deduplication &amp; Study Lineage</span>
          {detail.dedupe.canonicalTargetId && (
            <div className="text-secondary flex items-center gap-1">
              <span>Merged into canonical record:</span>
              {renderRecordLink(detail.dedupe.canonicalTargetId, detail.dedupe.canonicalTargetId)}
            </div>
          )}
          {detail.dedupe.mergedChildren.length > 0 && (
            <div className="text-secondary flex flex-wrap items-center gap-1.5">
              <span>Absorbed duplicate records ({detail.dedupe.mergedChildren.length}):</span>
              {detail.dedupe.mergedChildren.map((c) => renderRecordLink(c.id, c.shortId))}
            </div>
          )}
          {detail.dedupe.companionRecords.length > 0 && (
            <div className="text-secondary flex flex-wrap items-center gap-1.5">
              <span>Companion reports (D23):</span>
              {detail.dedupe.companionRecords.map((c) => renderRecordLink(c.id, c.shortId))}
            </div>
          )}
          {detail.dedupe.decisions.map((d) => (
            <div key={d.id} className="text-muted">
              {labelEnum(d.action)} by {labelEnum(d.actor)}{d.similarityScore !== null ? ` (sim ${d.similarityScore.toFixed(2)})` : ''}
            </div>
          ))}
        </div>
      )}

      <JourneyScreeningProofSection id="journey-proof-stage1" title="Stage 1 — Title & Abstract Screening" proof={detail.stage1} />

      <div id="journey-proof-retrieval" className="border-t border-default pt-3.5 flex flex-col gap-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-primary">Full-Text Retrieval &amp; PDF Ladder</span>
          {retrievalSkipped ? (
            <span className="text-xs text-muted">Not reached</span>
          ) : (
            <Badge variant={retrievalStatusVariant(detail.retrieval.effectiveStatus)} className="text-xs">
              {labelEnum(detail.retrieval.effectiveStatus)}
              {detail.retrieval.notRetrievedReason ? ` (${labelEnum(detail.retrieval.notRetrievedReason)})` : ''}
            </Badge>
          )}
        </div>
        {detail.retrieval.files.length > 0 && (
          <div className="rounded-md border border-default bg-surface divide-y divide-default overflow-hidden">
            {detail.retrieval.files.map((f) => (
              <div key={f.id} className="px-3 py-2">
                <div data-identifier="true" className="font-medium text-primary truncate" title={f.fileName}>{f.fileName}</div>
                <div className="text-muted font-mono text-xs mt-0.5">
                  <span data-identifier="true">sha256:{f.fileSha256.slice(0, 12)}</span> · {f.pageCount ?? '?'} pages · {labelEnum(f.matchedBy)}
                  {f.latestDecision ? ` · ${labelEnum(f.latestDecision)}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}
        {detail.retrieval.derivatives.map((d) => (
          <div key={d.id} className="text-muted font-mono text-xs">
            Derivative rung {d.ladderRung}: {labelEnum(d.status)}
          </div>
        ))}
      </div>

      <JourneyScreeningProofSection id="journey-proof-stage2" title="Stage 2 — Full-Text Eligibility" proof={detail.stage2} recordId={detail.recordId} stage="STAGE_2" />

      <div
        id="journey-proof-stage3"
        className={`border-t border-default pt-3.5 flex flex-col gap-2 text-xs ${focusStage === 'stage3' ? 'rounded-md p-2.5 ring-1 ring-[var(--accent-primary)] bg-surface' : ''}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-primary">Stage 3 — Quality Appraisal</span>
          {detail.stage3 ? (
            <Badge
              variant={detail.stage3.status === 'ASSESSED' ? qaBandVariant(detail.stage3.qaBand) : 'neutral'}
              className="text-xs"
            >
              {detail.stage3.status === 'COMPANION_D23'
                ? 'Companion (D23)'
                : detail.stage3.status === 'PENDING'
                  ? 'Pending (not assessed)'
                  : `${detail.stage3.qaBand ? labelEnum(detail.stage3.qaBand) : 'Not reported'} (${detail.stage3.qaTotal ?? '-'}/8) · ${labelEnum(detail.stage3.actor)}`}
            </Badge>
          ) : (
            <span className="text-xs text-muted">Not reached</span>
          )}
        </div>
        {detail.stage3 && detail.stage3.items.length > 0 && (
          <div className="rounded-md border border-default bg-surface divide-y divide-default overflow-hidden">
            {detail.stage3.items.map((it) => (
              <div key={it.code} className="px-3 py-2 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span data-identifier="true" className="font-mono font-semibold text-primary">{it.code}</span>
                  <Badge variant={qaScoreVariant(it.score)} className="text-xs px-1.5 py-0 tabular-nums">{it.score}</Badge>
                </div>
                {it.reasoning && <p className="text-secondary leading-relaxed">{it.reasoning}</p>}
                {it.quote && (
                  <div className="rounded-r border-l-2 border-[var(--accent-primary)] bg-subtle/60 px-2.5 py-1.5 text-muted italic">
                    <span className="text-primary">&ldquo;{it.quote}&rdquo;</span>
                    {it.page ? <span className="not-italic ml-1">(p.{it.page})</span> : ''}
                    {isReadOnly && (
                      <WorkbenchLink
                        href={`/?screen=review&stage=STAGE_3&filter=ALL_SCREENED&record=${encodeURIComponent(detail.recordId)}&view=pdf${it.page ? `&page=${it.page}` : ''}&quote=${encodeURIComponent(it.quote)}`}
                        className="ml-2 not-italic underline text-[var(--accent-primary)] hover:opacity-80"
                      >
                        Verify in PDF
                      </WorkbenchLink>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {detail.stage3?.humanRationale && (
          <div className="border-l-2 border-[var(--accent-primary)] bg-subtle/80 px-3 py-2 rounded-r text-secondary">
            <span className="font-semibold text-primary">Human rationale: </span>
            {detail.stage3.humanRationale}
          </div>
        )}
      </div>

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
          <div className="rounded-md border border-default bg-surface p-4 flex flex-col gap-2">
            <div className="text-muted font-mono text-xs tabular-nums">
              Coder: {detail.stage4.coderType ? labelEnum(detail.stage4.coderType) : 'Unknown'} · Codebook {detail.stage4.codebookVersion ? `v${detail.stage4.codebookVersion}` : '—'} · R:{detail.stage4.rCount} M:{detail.stage4.mCount} N:{detail.stage4.nCount} · Supersessions: {detail.stage4.supersessionCount}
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
            <JourneyStage4AnatomyStrip recordId={detail.recordId} stage4={detail.stage4} />
          </div>
        )}
      </div>

      {detail.auditEvents.length > 0 && (
        <div className="border-t border-default pt-3.5 flex flex-col gap-1.5 text-xs">
          <span className="text-[13px] font-semibold text-primary">Audit Trail ({detail.auditEvents.length})</span>
          <div className="rounded-md border border-default bg-surface divide-y divide-default overflow-hidden">
            {detail.auditEvents.slice(-8).map((ev) => (
              <div key={ev.id} className="px-3 py-1.5 text-muted font-mono text-xs tabular-nums flex items-center justify-between gap-2">
                <span data-identifier="true">{ev.createdAt.slice(0, 19).replace('T', ' ')}</span>
                <span className="text-secondary font-sans">{labelEnum(ev.eventType)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
