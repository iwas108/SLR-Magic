'use client';

import React from 'react';
import type { RunCallDetailDto, RunCallDetailQuoteDto } from '@/domain/screening/run-call-detail';
import { Badge } from '@/ui/components/Badge';

interface RunCallResultTabProps {
  readonly detail: RunCallDetailDto;
}

function QuoteVerificationBadge({ verified }: { readonly verified: boolean }): React.JSX.Element {
  return (
    <Badge variant={verified ? 'include' : 'review'} className="text-[10px]">
      {verified ? 'Verified quote' : 'Unverified quote'}
    </Badge>
  );
}

function findQuoteVerified(quoteText: string | undefined | null, quotes: readonly RunCallDetailQuoteDto[]): boolean | null {
  if (!quoteText || quoteText.trim().length === 0) return null;
  const trimmed = quoteText.trim();
  const match = quotes.find((q) => q.quote === trimmed || q.quote.includes(trimmed) || trimmed.includes(q.quote));
  return match ? match.verified : false;
}

function Stage1And2CriteriaSection({
  payload, quotes,
}: {
  readonly payload: Record<string, unknown>;
  readonly quotes: readonly RunCallDetailQuoteDto[];
}): React.JSX.Element | null {
  const rawCriteria = payload.criteria;
  if (!rawCriteria || typeof rawCriteria !== 'object') return null;
  const entries: Array<{ code: string; status: string; reasoning: string; quote: string }> = [];

  if (Array.isArray(rawCriteria)) {
    for (const item of rawCriteria) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        entries.push({ code: String(rec.code ?? rec.criterion ?? '—'), status: String(rec.status ?? '—'), reasoning: String(rec.reasoning ?? rec.justification ?? ''), quote: String(rec.quote ?? '') });
      }
    }
  } else {
    for (const [code, val] of Object.entries(rawCriteria as Record<string, unknown>)) {
      if (val && typeof val === 'object') {
        const rec = val as Record<string, unknown>;
        entries.push({ code, status: String(rec.status ?? '—'), reasoning: String(rec.reasoning ?? rec.justification ?? ''), quote: String(rec.quote ?? '') });
      }
    }
  }
  if (entries.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Per-Criterion Evaluation ({entries.length})</div>
      <div className="overflow-x-auto rounded border border-[var(--border-default)] bg-[var(--bg-surface)]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border-default)] bg-[var(--bg-elevated)] text-[11px] uppercase text-[var(--text-secondary)]">
            <tr><th className="px-3 py-2 font-semibold">Criterion</th><th className="px-3 py-2 font-semibold">Status</th><th className="px-3 py-2 font-semibold">Reasoning & Quote</th></tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {entries.map((entry) => {
              const verified = findQuoteVerified(entry.quote, quotes);
              const isViolated = entry.status === 'VIOLATED' || entry.status === 'FAILED' || entry.status === 'NOT_MET';
              return (
                <tr key={entry.code} className="align-top">
                  <td data-identifier="criterion-code" className="px-3 py-2.5 font-mono font-semibold text-[var(--text-primary)] whitespace-nowrap">{entry.code}</td>
                  <td data-identifier="criterion-status" className="px-3 py-2.5 whitespace-nowrap">
                    <Badge variant={isViolated ? 'exclude' : entry.status === 'UNCERTAIN' ? 'review' : 'include'}>{entry.status}</Badge>
                  </td>
                  <td className="px-3 py-2.5 space-y-1.5 text-[var(--text-primary)]">
                    <p className="leading-relaxed">{entry.reasoning || '—'}</p>
                    {entry.quote && (
                      <div className="flex flex-wrap items-start gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                        <span className="italic flex-1">&ldquo;{entry.quote}&rdquo;</span>
                        {verified !== null && <QuoteVerificationBadge verified={verified} />}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stage3ItemsSection({
  payload, quotes,
}: {
  readonly payload: Record<string, unknown>;
  readonly quotes: readonly RunCallDetailQuoteDto[];
}): React.JSX.Element | null {
  const rawItems = payload.items ?? payload.qa_items;
  if (!rawItems || typeof rawItems !== 'object' || Array.isArray(rawItems)) return null;
  const entries = Object.entries(rawItems as Record<string, unknown>);
  if (entries.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Quality Assessment Items ({entries.length})</div>
      <div className="overflow-x-auto rounded border border-[var(--border-default)] bg-[var(--bg-surface)]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border-default)] bg-[var(--bg-elevated)] text-[11px] uppercase text-[var(--text-secondary)]">
            <tr><th className="px-3 py-2 font-semibold">Item</th><th className="px-3 py-2 font-semibold">Score</th><th className="px-3 py-2 font-semibold">Reasoning & Quote</th></tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {entries.map(([key, val]) => {
              const rec = (val && typeof val === 'object' ? val : {}) as Record<string, unknown>;
              const score = String(rec.score ?? rec.rating ?? '—');
              const reasoning = String(rec.reasoning ?? rec.justification ?? '');
              const quote = String(rec.quote ?? '');
              const verified = findQuoteVerified(quote, quotes);
              return (
                <tr key={key} className="align-top">
                  <td className="px-3 py-2.5 font-mono font-semibold text-[var(--text-primary)]">{key}</td>
                  <td className="px-3 py-2.5 font-mono font-semibold text-[var(--text-primary)]">{score}</td>
                  <td className="px-3 py-2.5 space-y-1.5 text-[var(--text-primary)]">
                    <p className="leading-relaxed">{reasoning || '—'}</p>
                    {quote && (
                      <div className="flex flex-wrap items-start gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                        <span className="italic flex-1">&ldquo;{quote}&rdquo;</span>
                        {verified !== null && <QuoteVerificationBadge verified={verified} />}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stage4FieldsSection({ detail }: { readonly detail: RunCallDetailDto }): React.JSX.Element {
  const payload = detail.parsedPayload ?? {};
  const rawFields = payload.fields && typeof payload.fields === 'object' && !Array.isArray(payload.fields)
    ? (payload.fields as Record<string, unknown>) : {};
  const fieldEntries = Object.entries(rawFields);

  return (
    <div className="space-y-4">
      {detail.codingValidationFlags.length > 0 && (
        <div className="rounded border border-[var(--status-warning)] bg-[var(--bg-elevated)] p-3 space-y-1">
          <div className="text-xs font-semibold text-[var(--status-warning)]">Validation Flags ({detail.codingValidationFlags.length})</div>
          <ul data-identifier="validation-flags" className="list-disc pl-4 text-xs text-[var(--text-primary)] space-y-0.5">
            {detail.codingValidationFlags.map((flag, idx) => (
              <li key={`${flag.rule}-${idx}`}><span className="font-mono font-semibold">{flag.rule}</span>{flag.fieldId ? ` (${flag.fieldId})` : ''}: {flag.message}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Coded Fields ({fieldEntries.length})</div>
        {fieldEntries.length === 0 ? (
          <div className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-muted)]">No coded fields present in this response.</div>
        ) : (
          <div className="overflow-x-auto rounded border border-[var(--border-default)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-elevated)] text-[11px] uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Field</th>
                  <th className="px-3 py-2 font-semibold">Codes / Value</th>
                  <th className="px-3 py-2 font-semibold">Confidence</th>
                  <th className="px-3 py-2 font-semibold">Needs Review</th>
                  <th className="px-3 py-2 font-semibold">Evidence IDs</th>
                </tr>
              </thead>
              <tbody data-identifier="stage4-fields" className="divide-y divide-[var(--border-subtle)]">
                {fieldEntries.map(([fieldId, rawVal]) => {
                  const f = (rawVal && typeof rawVal === 'object' ? rawVal : {}) as Record<string, unknown>;
                  const codes = Array.isArray(f.codes) ? (f.codes as string[]).join(', ') : null;
                  const items = Array.isArray(f.items) ? (f.items as Array<Record<string, unknown>>) : null;
                  const statusStr = typeof f.status === 'string' ? f.status : null;
                  const displayVal = codes ?? (items ? `${statusStr ?? 'CODED'} (${items.length} item${items.length === 1 ? '' : 's'})` : null) ?? (f.value !== undefined ? `${String(f.value)} ${String(f.unit ?? '')}`.trim() : statusStr ?? '—');
                  const directEvIds = Array.isArray(f.evidence_ids) ? (f.evidence_ids as string[]) : [];
                  const itemEvIds = items ? items.flatMap((it) => (Array.isArray(it.evidence_ids) ? (it.evidence_ids as string[]) : [])) : [];
                  const allEvIds = Array.from(new Set([...directEvIds, ...itemEvIds]));
                  return (
                    <tr key={fieldId} className="align-top">
                      <td className="px-3 py-2 font-mono font-medium text-[var(--text-primary)]">{fieldId}</td>
                      <td className="px-3 py-2 font-mono text-[var(--text-primary)]">{displayVal}</td>
                      <td className="px-3 py-2 font-mono text-[var(--text-secondary)]">{typeof f.confidence === 'string' ? f.confidence : '—'}</td>
                      <td className="px-3 py-2">{f.needs_review ? <Badge variant="review">Yes</Badge> : <span className="text-[var(--text-muted)]">No</span>}</td>
                      <td className="px-3 py-2 font-mono text-[var(--text-secondary)]">{allEvIds.length > 0 ? allEvIds.join(', ') : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function RunCallResultTab({ detail }: RunCallResultTabProps): React.JSX.Element {
  const isStage4 = detail.stage === 'STAGE_4';
  const payload = detail.parsedPayload ?? {};

  return (
    <div className="space-y-5" data-testid="call-detail-result-tab">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 text-xs">
        <div>
          <div className="text-[11px] uppercase text-[var(--text-muted)]">{isStage4 ? 'Coding Status' : 'Decision'}</div>
          <div className="mt-1 flex items-center gap-1.5">
            {isStage4 ? (
              <Badge variant={detail.codingStatus === 'VALID' ? 'include' : detail.codingStatus === 'CUTOFF' ? 'review' : 'exclude'}>
                {detail.codingStatus === 'CUTOFF' ? 'Cut-off' : detail.codingStatus === 'INVALID' ? 'Invalid' : 'Valid'}
              </Badge>
            ) : (
              <Badge variant={detail.decision === 'INCLUDE' ? 'include' : detail.decision === 'EXCLUDE' ? 'exclude' : 'review'}>
                {detail.decision === 'INCLUDE' ? 'Include' : detail.decision === 'EXCLUDE' ? 'Exclude' : 'Needs review'}
              </Badge>
            )}
            {detail.segments > 1 && <Badge variant="secondary">{detail.segments} segments</Badge>}
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase text-[var(--text-muted)]">{isStage4 ? 'Segments' : 'Primary / All Codes'}</div>
          <div data-identifier="result-codes" className="mt-1 font-mono font-semibold text-[var(--text-primary)]">
            {isStage4 ? `${detail.segments} segment${detail.segments === 1 ? '' : 's'}` : detail.primaryCode ? `${detail.primaryCode}${detail.allCodes.length > 1 ? ` (${detail.allCodes.join(', ')})` : ''}` : '—'}
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase text-[var(--text-muted)]">Quotes Verified</div>
          <div className="mt-1 font-mono font-semibold text-[var(--text-primary)]">
            {detail.verifiedQuotesCount.toLocaleString('en-US')} / {detail.totalQuotesCount.toLocaleString('en-US')}
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase text-[var(--text-muted)]">{detail.stage === 'STAGE_3' ? 'QA Score / Band' : 'Needs Review'}</div>
          <div data-identifier="result-review-flag" className="mt-1 font-mono font-semibold text-[var(--text-primary)]">
            {detail.stage === 'STAGE_3' && detail.qaTotal !== null ? `${detail.qaTotal} (${detail.qaBand ?? '—'})` : detail.needsHuman ? `Yes (${detail.needsHumanReasons.join(', ') || 'Flagged'})` : 'No'}
          </div>
        </div>
      </div>

      {detail.outcomeStatus === 'NOT_ASSESSED' && (detail.errorCode || detail.errorMessage) && (
        <div data-testid="call-detail-not-assessed-error" className="rounded border border-[var(--status-review-border)] bg-[var(--bg-elevated)] p-3 text-xs space-y-1">
          <div className="font-semibold text-[var(--status-warning)]">Not assessed{detail.errorCode ? ` (${detail.errorCode})` : ''}</div>
          <p className="text-[var(--text-primary)] font-mono break-words">{detail.errorMessage ?? 'No validation detail recorded.'}</p>
        </div>
      )}

      {detail.outcomeStatus !== 'NOT_ASSESSED' && detail.quoteLengthWarnings && detail.quoteLengthWarnings.length > 0 && (
        <div data-testid="call-detail-quote-over-limit" className="rounded border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 text-xs space-y-1">
          <div className="font-semibold text-[var(--text-primary)]">Quote word-limit notes ({detail.quoteLengthWarnings.length}, non-blocking)</div>
          <ul className="list-disc pl-4 text-[var(--text-secondary)] space-y-0.5">
            {detail.quoteLengthWarnings.map((w, idx) => (
              <li key={`${w.itemKey}-${w.quoteIndex}-${idx}`}>
                <span className="font-mono font-semibold">{w.itemKey}</span> quote #{w.quoteIndex + 1}: {w.wordCount} words (schema note: max {w.maxQuoteWords} words; verbatim quote preserved, not routed to review).
              </li>
            ))}
          </ul>
        </div>
      )}

      {detail.outcomeStatus === 'NOT_ASSESSED' ? null : isStage4 ? <Stage4FieldsSection detail={detail} /> : (
        <>
          <Stage1And2CriteriaSection payload={payload} quotes={detail.quotes} />
          <Stage3ItemsSection payload={payload} quotes={detail.quotes} />
        </>
      )}

      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Evidence Quotes ({detail.quotes.length})</div>
        {detail.quotes.length === 0 ? (
          <div className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-muted)]">No quotes extracted for this call.</div>
        ) : (
          <div className="space-y-2">
            {detail.quotes.map((q, idx) => (
              <div key={`${q.id ?? idx}`} className="flex flex-wrap items-start justify-between gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-xs">
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] font-mono">
                    <span className="font-semibold text-[var(--text-primary)]">{q.id ?? `Q${idx + 1}`}</span>
                    {q.criterionCode && q.criterionCode !== 'NONE' && <span>• {q.criterionCode}</span>}
                    {q.location && <span>• {q.location}</span>}
                  </div>
                  <p className="italic text-[var(--text-primary)] break-words">&ldquo;{q.quote}&rdquo;</p>
                </div>
                <QuoteVerificationBadge verified={q.verified} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
