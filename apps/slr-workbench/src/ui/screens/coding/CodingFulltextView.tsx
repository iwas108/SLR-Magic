'use client';

import React, { useState, useEffect } from 'react';
import type { CodebookFieldDef } from '@/domain/coding/validate';
import { Button } from '@/ui/components/Button';
import type { CodingWorkbenchItem } from './types';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';

export function CodingFulltextView(props: {
  readonly item: CodingWorkbenchItem;
  readonly loading?: boolean;
  readonly codebookFields?: readonly CodebookFieldDef[];
  readonly onCiteSelectedQuote?: (fieldId: string, quote: string, pageNumber: number) => void;
}): React.ReactElement {
  const { item, loading = false, codebookFields = [], onCiteSelectedQuote } = props;
  const { isReadOnly } = useWorkbenchMode();
  const [selectionBar, setSelectionBar] = useState<{ quote: string; pageNumber: number } | null>(null);
  const [targetFieldId, setTargetFieldId] = useState<string>(() => codebookFields[0]?.id ?? '');

  useEffect(() => {
    setSelectionBar(null);
  }, [item.record.id]);

  useEffect(() => {
    if (codebookFields.length > 0 && !codebookFields.some((f) => f.id === targetFieldId)) {
      setTargetFieldId(codebookFields[0]!.id);
    }
  }, [codebookFields, targetFieldId]);

  const handleMouseUp = (pageNumber: number) => {
    if (isReadOnly || !onCiteSelectedQuote || codebookFields.length === 0) return;
    const text = window.getSelection()?.toString().trim() ?? '';
    if (text.length >= 3 && text.length <= 600) {
      setSelectionBar({ quote: text, pageNumber });
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-muted">
        <span className="font-semibold uppercase tracking-wider">
          Full-Text Document
        </span>
        <span>{item.hasFullText ? 'Stored full-text content' : 'No full-text attached'}</span>
      </div>

      {selectionBar && !isReadOnly && onCiteSelectedQuote && codebookFields.length > 0 && (
        <div
          data-testid="coding-select-to-cite-bar"
          className="sticky top-0 z-10 p-2.5 rounded border border-accent bg-subtle shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="text-primary font-medium truncate max-w-[260px]">
            Cite from Page {selectionBar.pageNumber}: &ldquo;{selectionBar.quote}&rdquo;
          </span>
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Target field for selected quote"
              value={targetFieldId}
              onChange={(e) => setTargetFieldId(e.target.value)}
              className="h-7 px-2 rounded border border-default bg-surface text-xs text-primary max-w-[180px]"
            >
              {codebookFields.map((f) => (
                <option key={f.id} value={f.id}>{f.id}</option>
              ))}
            </select>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (targetFieldId) {
                  onCiteSelectedQuote(targetFieldId, selectionBar.quote, selectionBar.pageNumber);
                  setSelectionBar(null);
                  window.getSelection()?.removeAllRanges();
                }
              }}
              className="h-7 text-xs"
            >
              Add Quote
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setSelectionBar(null)} className="h-7 text-xs">
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {loading && (!item.pages || item.pages.length === 0) && !item.fullTextSnippet ? (
        <div className="p-8 text-center text-xs text-muted italic">
          Loading extracted full text...
        </div>
      ) : item.pages && item.pages.length > 0 ? (
        <div className="space-y-4" data-identifier="document-pages">
          {item.pages.map((p) => (
            <div
              key={p.pageNumber}
              id={`coding-page-${p.pageNumber}`}
              data-page-number={p.pageNumber}
              onMouseUp={() => handleMouseUp(p.pageNumber)}
              className="p-4 rounded border border-default bg-surface space-y-2 shadow-xs"
            >
              <div className="font-mono text-xs font-semibold text-muted bg-subtle px-2 py-0.5 rounded inline-block">
                [Page {p.pageNumber}]
              </div>
              <div
                data-identifier="page-content"
                className="text-xs text-secondary leading-relaxed whitespace-pre-wrap font-serif"
              >
                {p.text}
              </div>
            </div>
          ))}
        </div>
      ) : item.fullTextSnippet ? (
        <div
          id="coding-page-1"
          data-page-number={1}
          data-identifier="document-snippet"
          onMouseUp={() => handleMouseUp(1)}
          className="p-4 rounded border border-default bg-surface space-y-2 shadow-xs text-xs text-secondary leading-relaxed whitespace-pre-wrap font-serif"
        >
          <div className="font-mono text-xs font-semibold text-muted bg-subtle px-2 py-0.5 rounded inline-block">
            [Page 1]
          </div>
          <div>{item.fullTextSnippet}</div>
        </div>
      ) : (
        <div className="p-8 text-center text-xs text-muted italic">
          {isReadOnly
            ? 'No full text stored in this snapshot. Attach local PDFs using the Local PDFs button in the top bar.'
            : 'No full text extracted for this record. Attach or inspect the file on the Full texts screen.'}
        </div>
      )}
    </div>
  );
}
