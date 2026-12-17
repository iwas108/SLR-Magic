import React, { useMemo, useState } from 'react';
import { X, CheckCircle2, Clock } from 'lucide-react';
import { isPaperCompleteV2 } from '../../lib/slrReviewV2';

export function PaperNavigatorDrawer({
  isOpen,
  onClose,
  papers,
  currentIndex,
  sessionMetadata,
  onJumpToIndex,
}) {
  const [query, setQuery] = useState('');
  const [unreviewedOnly, setUnreviewedOnly] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return papers
      .map((p, idx) => ({
        paper: p,
        idx,
        complete: sessionMetadata?.format === 'slr-review'
          ? isPaperCompleteV2(p, sessionMetadata)
          : Boolean(p.appraisal?.Human_Decision || p.appraisal?.Reviewer_Decision),
      }))
      .filter((entry) => {
        if (unreviewedOnly && entry.complete) return false;
        if (!q) return true;
        const title = String(entry.paper.standard_metadata?.Title || '').toLowerCase();
        const pid = String(entry.paper.Paper_ID || '').toLowerCase();
        return title.includes(q) || pid.includes(q);
      });
  }, [papers, query, unreviewedOnly, sessionMetadata]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex justify-end" onClick={onClose}>
      <aside
        className="w-full max-w-md bg-card border-l border-border h-full flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-3.5 border-b border-border flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider">Paper Navigator ({papers.length})</h3>
          <button type="button" onClick={onClose} className="p-1 hover:bg-secondary rounded cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-3 border-b border-border space-y-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by title or Paper ID..."
            className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs outline-none"
          />
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={unreviewedOnly}
              onChange={(e) => setUnreviewedOnly(e.target.checked)}
            />
            <span>Unreviewed only</span>
          </label>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-border">
          {filtered.map(({ paper, idx, complete }) => (
            <button
              key={paper.Paper_ID}
              type="button"
              onClick={() => {
                onJumpToIndex(idx);
                onClose();
              }}
              className={`w-full text-left p-3 hover:bg-secondary/50 transition-colors flex items-start gap-2.5 cursor-pointer ${
                idx === currentIndex ? 'bg-primary/10' : ''
              }`}
            >
              {complete ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <Clock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                  <span>#{idx + 1} · {paper.Paper_ID}</span>
                  <span>{complete ? 'Done' : 'Pending'}</span>
                </div>
                <div className="text-xs font-semibold text-foreground line-clamp-2 mt-0.5">
                  {paper.standard_metadata?.Title || 'Untitled'}
                </div>
              </div>
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
