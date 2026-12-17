import React from 'react';
import { Plus, Trash2 } from 'lucide-react';

export function FieldQuoteGroundingBox({ fieldLabel, quote, onPatchQuote, onJumpToPdf }) {
  return (
    <div className="p-4 rounded-md bg-background border border-border space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
          [Page N] Verbatim Quote Grounding *
        </span>
        <div className="flex items-center gap-1.5">
          {onJumpToPdf && quote.quoteText && (
            <button
              type="button"
              onClick={() => onJumpToPdf(quote.pageNumber || 1, quote.quoteText)}
              className="px-2 py-0.5 bg-primary/10 text-primary rounded text-xs font-semibold cursor-pointer hover:bg-primary/20"
            >
              Jump to PDF
            </button>
          )}
          <span className="text-xs text-muted-foreground font-semibold">Page #</span>
          <input
            type="number"
            min={1}
            value={quote.pageNumber || 1}
            onChange={(e) =>
              onPatchQuote({
                pageNumber: Math.max(1, parseInt(e.target.value || '1', 10)),
              })
            }
            className="w-16 px-2 py-1 border border-border bg-muted/40 rounded-md text-xs font-mono text-center"
          />
        </div>
      </div>
      <textarea
        rows={2}
        value={quote.quoteText || ''}
        onChange={(e) => onPatchQuote({ quoteText: e.target.value })}
        placeholder={`Verbatim quote supporting ${fieldLabel}...`}
        className="w-full px-2.5 py-1.5 border border-border bg-muted/20 rounded-md text-xs outline-none"
      />
    </div>
  );
}

export function QuoteAnchorsEditor({
  quotes,
  handleAddQuoteSpan,
  handleQuoteSpanChange,
  handleRemoveQuoteSpan,
  onJumpToPdf,
}) {
  return (
    <div className="bg-muted/30 p-3.5 rounded-lg border border-border space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-foreground">
          Full-Text [Page N] Quote Evidence
        </span>
        <button
          type="button"
          onClick={() =>
            handleAddQuoteSpan({
              fieldKey: 'eligibility',
              pageNumber: 1,
              quoteText: '',
              verified: true,
            })
          }
          className="inline-flex items-center gap-1 px-2.5 py-1 bg-primary/10 text-primary rounded-md text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          Add Quote Span
        </button>
      </div>
      {quotes.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Optional: attach verbatim full-text quote spans with page numbers to support eligibility.
        </p>
      ) : (
        <div className="space-y-2">
          {quotes.map((q, idx) => (
            <div key={idx} className="p-4 bg-background border border-border rounded-lg space-y-2">
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={q.fieldKey || 'eligibility'}
                  onChange={(e) => handleQuoteSpanChange(idx, { fieldKey: e.target.value })}
                  className="px-2 py-1 border border-border bg-muted/30 rounded text-xs font-mono w-32"
                  placeholder="fieldKey"
                />
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">Page</span>
                  <input
                    type="number"
                    min={1}
                    value={q.pageNumber || 1}
                    onChange={(e) =>
                      handleQuoteSpanChange(idx, {
                        pageNumber: Math.max(1, parseInt(e.target.value || '1', 10)),
                      })
                    }
                    className="w-16 px-2 py-1 border border-border bg-muted/30 rounded text-xs font-mono text-center"
                  />
                  {onJumpToPdf && q.quoteText && (
                    <button
                      type="button"
                      onClick={() => onJumpToPdf(q.pageNumber || 1, q.quoteText)}
                      className="px-2 py-0.5 bg-primary/10 text-primary rounded text-xs font-semibold cursor-pointer hover:bg-primary/20"
                    >
                      Jump to PDF
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveQuoteSpan(idx)}
                    className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                    title="Remove quote"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <textarea
                rows={2}
                value={q.quoteText || ''}
                onChange={(e) => handleQuoteSpanChange(idx, { quoteText: e.target.value })}
                placeholder="Verbatim quote from PDF..."
                className="w-full px-2.5 py-1.5 border border-border bg-muted/20 rounded-md text-xs outline-none"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
