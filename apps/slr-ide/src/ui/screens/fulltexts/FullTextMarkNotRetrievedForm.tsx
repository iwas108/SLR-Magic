'use client';

import React from 'react';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { NotRetrievedReason } from '@/domain/fulltext/fulltext-rules';
import { VALID_NOT_RETRIEVED_REASONS } from '@/domain/fulltext/fulltext-rules';

interface FullTextMarkNotRetrievedFormProps {
  readonly busy: boolean;
  readonly notRetrievedReason: NotRetrievedReason;
  readonly notRetrievedNote: string;
  readonly onChangeNotRetrievedReason: (val: NotRetrievedReason) => void;
  readonly onChangeNotRetrievedNote: (val: string) => void;
  readonly onMarkNotRetrieved: (e: React.FormEvent) => void;
}

export function FullTextMarkNotRetrievedForm({
  busy,
  notRetrievedReason,
  notRetrievedNote,
  onChangeNotRetrievedReason,
  onChangeNotRetrievedNote,
  onMarkNotRetrieved,
}: FullTextMarkNotRetrievedFormProps) {
  return (
    <form onSubmit={(e) => void onMarkNotRetrieved(e)} className="space-y-2 border-b border-default pb-4">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Record Report Not Retrieved</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label htmlFor="ft-not-retrieved-reason" className="block text-xs font-medium mb-1 text-primary">Not-Retrieved Reason</label>
          <select
            id="ft-not-retrieved-reason"
            aria-label="Not-Retrieved Reason"
            value={notRetrievedReason}
            onChange={(e) => onChangeNotRetrievedReason(e.target.value as NotRetrievedReason)}
            className="w-full h-8 px-2 rounded border border-default bg-surface text-xs text-primary"
          >
            {VALID_NOT_RETRIEVED_REASONS.map((r) => (
              <option key={r} value={r}>{formatEnumLabel(r)}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ft-not-retrieved-note" className="block text-xs font-medium mb-1 text-primary">Note (optional)</label>
          <Input
            id="ft-not-retrieved-note"
            type="text"
            value={notRetrievedNote}
            onChange={(e) => onChangeNotRetrievedNote(e.target.value)}
            placeholder="e.g. Institutional access unavailable"
            className="h-8 text-xs bg-surface"
          />
        </div>
      </div>
      <div className="flex justify-end">
        <Button size="sm" variant="outline" type="submit" disabled={busy} className="text-xs h-7">
          Mark Not Retrieved
        </Button>
      </div>
    </form>
  );
}
