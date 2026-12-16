'use client';

import React from 'react';
import { Plus, X, ExternalLink } from 'lucide-react';
import type { Stage4EvidenceItem } from '@/domain/coding/types';
import { Input } from '@/ui/components/Input';
import { formatEnumLabel } from '@/ui/lib/enum-labels';

export interface CodingEvidenceEditorProps {
  readonly scopeLabel: string;
  readonly linkedIds: readonly string[];
  readonly allEvidence: readonly Stage4EvidenceItem[];
  readonly referenceCounts?: Readonly<Record<string, number>>;
  readonly readOnly?: boolean;
  readonly onAddNewQuote: () => void;
  readonly onLinkExisting: (evidenceId: string) => void;
  readonly onUnlink: (evidenceId: string) => void;
  readonly onUpdateQuote: (
    evidenceId: string,
    patch: { readonly quote?: string; readonly location?: string }
  ) => void;
  readonly onJumpToPage?: (pageNum: number) => void;
  readonly onShowInPdf?: (ev: Stage4EvidenceItem) => void;
}

export function CodingEvidenceEditor({
  scopeLabel,
  linkedIds,
  allEvidence,
  referenceCounts = {},
  readOnly = false,
  onAddNewQuote,
  onLinkExisting,
  onUnlink,
  onUpdateQuote,
  onJumpToPage,
  onShowInPdf,
}: CodingEvidenceEditorProps): React.ReactElement {
  const evidenceById = new Map(allEvidence.map((e) => [e.id, e]));
  const linkedItems = linkedIds
    .map((id) => evidenceById.get(id))
    .filter((e): e is Stage4EvidenceItem => Boolean(e));
  const linkableItems = allEvidence.filter((e) => !linkedIds.includes(e.id));

  return (
    <div className="space-y-1.5 pt-1 border-t border-default/50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
          Evidence Quotes ({linkedItems.length})
        </span>
        {!readOnly && (
          <div className="flex items-center gap-1.5">
            {linkableItems.length > 0 && (
              <select
                aria-label={`Cite existing evidence for ${scopeLabel}`}
                value=""
                onChange={(e) => {
                  if (e.target.value) onLinkExisting(e.target.value);
                }}
                className="h-6 px-1.5 rounded border border-default bg-surface text-xs text-primary max-w-[180px]"
              >
                <option value="">Cite existing…</option>
                {linkableItems.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.id}: {ev.quote.slice(0, 38) || '(empty)'}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              aria-label={`Add quote for ${scopeLabel}`}
              onClick={onAddNewQuote}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-default bg-surface hover:bg-subtle text-xs font-medium text-primary cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>Add quote</span>
            </button>
          </div>
        )}
      </div>

      {linkedItems.length > 0 && (
        <div className="space-y-1.5">
          {linkedItems.map((ev, qIdx) => {
            const refCount = referenceCounts[ev.id] ?? 1;
            return (
              <div
                key={ev.id}
                data-evidence-id={ev.id}
                className="p-2 rounded border border-default bg-surface space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <code
                      data-identifier="true"
                      className="text-xs font-mono font-semibold text-primary px-1.5 py-0.5 rounded bg-subtle border border-default"
                    >
                      {ev.id}
                    </code>
                    {refCount > 1 && (
                      <span className="text-xs text-muted">
                        Shared (×{refCount})
                      </span>
                    )}
                    {ev.quote_verified && (
                      <span className="text-xs text-muted">
                        · {formatEnumLabel(ev.quote_verified)}
                      </span>
                    )}
                    {ev.page && onJumpToPage && (
                      <button
                        type="button"
                        onClick={() => onJumpToPage(ev.page!)}
                        className="text-xs text-accent underline hover:opacity-80 inline-flex items-center gap-0.5 cursor-pointer font-mono"
                      >
                        <span>[Page {ev.page}]</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                    {onShowInPdf && ev.quote && (
                      <button
                        type="button"
                        onClick={() => onShowInPdf(ev)}
                        className="text-xs px-1.5 py-0.5 rounded border border-default bg-subtle hover:bg-surface text-primary cursor-pointer"
                      >
                        Show in PDF
                      </button>
                    )}
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      aria-label={`Remove quote ${ev.id} from ${scopeLabel}`}
                      onClick={() => onUnlink(ev.id)}
                      className="p-0.5 rounded text-muted hover:text-primary cursor-pointer"
                      title="Remove quote link"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="text"
                    aria-label={`Quote ${qIdx + 1} for ${scopeLabel}`}
                    value={ev.quote}
                    readOnly={readOnly}
                    onChange={(e) => !readOnly && onUpdateQuote(ev.id, { quote: e.target.value })}
                    placeholder="Verbatim quote from paper..."
                    className="flex-1 min-w-[200px] h-7 text-xs bg-surface"
                  />
                  <Input
                    type="text"
                    aria-label={`Quote location ${qIdx + 1} for ${scopeLabel}`}
                    value={ev.location}
                    readOnly={readOnly}
                    onChange={(e) => !readOnly && onUpdateQuote(ev.id, { location: e.target.value })}
                    placeholder="Section / Table / Fig."
                    className="w-40 shrink-0 h-7 text-xs bg-surface"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
