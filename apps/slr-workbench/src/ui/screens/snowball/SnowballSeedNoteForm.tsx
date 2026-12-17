'use client';

import React, { useEffect, useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type { SnowballSeedSummary } from '@/domain/snowballing/types';

interface SnowballSeedNoteFormProps {
  readonly seed: SnowballSeedSummary;
  readonly busy: boolean;
  readonly onSaveNote: (seedRecordId: string, note: string) => Promise<boolean>;
}

export function SnowballSeedNoteForm({
  seed,
  busy,
  onSaveNote,
}: SnowballSeedNoteFormProps): React.ReactElement {
  const [noteText, setNoteText] = useState(seed.seedNote ?? '');

  useEffect(() => {
    setNoteText(seed.seedNote ?? '');
  }, [seed.recordId, seed.seedNote]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    await onSaveNote(seed.recordId, noteText.trim());
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--text-primary)]">
          Seed Note {!seed.doi ? '(No DOI — remains not chased)' : ''}
        </span>
        {seed.seedNoteUpdatedAt && (
          <span className="text-xs text-[var(--text-tertiary)]">
            Saved {seed.seedNoteUpdatedAt.slice(0, 10)}
          </span>
        )}
      </div>
      {!seed.doi && (
        <p className="text-xs text-[var(--text-secondary)]">
          This study has no DOI, so it is excluded from DOI bulk citation chasing and remains marked not chased. Record manual chasing status or reason here.
        </p>
      )}
      <div className="flex gap-2">
        <input
          type="text"
          aria-label="Seed note"
          value={noteText}
          onChange={(e) => setNoteText(e.target.value)}
          placeholder="e.g. No DOI; checked reference list manually / deferred"
          className={`${themeTokens.classes.input} flex-1 text-xs`}
        />
        <button
          type="submit"
          disabled={busy || !noteText.trim()}
          className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2.5 shrink-0`}
        >
          Save note
        </button>
      </div>
    </form>
  );
}
