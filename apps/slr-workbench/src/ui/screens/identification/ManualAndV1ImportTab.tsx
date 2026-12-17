'use client';

import React, { useState } from 'react';
import type { SearchArm, SearchEntry } from '@/domain/identification/types';
import { themeTokens } from '@/ui/theme/tokens';
import type { ManualRecordInputUiDto } from '@/ui/types';

export interface ManualAndV1ImportTabProps {
  readonly busy: boolean;
  readonly searches?: readonly SearchEntry[];
  readonly onCreateManualRecord: (
    input: ManualRecordInputUiDto
  ) => Promise<boolean>;
}

const SEARCH_ARMS: readonly SearchArm[] = [
  'MANUAL',
  'REVIEW_SEEDS',
  'BACKWARD_CITATION',
  'FORWARD_CITATION',
  'S1',
  'S2',
  'OTHER',
];

export function ManualAndV1ImportTab({
  busy,
  searches = [],
  onCreateManualRecord,
}: ManualAndV1ImportTabProps): React.ReactElement {
  const [title, setTitle] = useState('');
  const [authors, setAuthors] = useState('');
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [doi, setDoi] = useState('');
  const [venue, setVenue] = useState('');
  const [documentType, setDocumentType] = useState('Article');
  const [authorKeywords, setAuthorKeywords] = useState('');
  const [searchId, setSearchId] = useState('');
  const [searchArm, setSearchArm] = useState<SearchArm>('MANUAL');
  const [abstract, setAbstract] = useState('');

  const handleManualSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const ok = await onCreateManualRecord({
      ...(searchId ? { searchId } : {}),
      searchArm,
      title,
      authors,
      year,
      doi,
      venue,
      documentType,
      ...(authorKeywords.trim() ? { authorKeywords: authorKeywords.trim() } : {}),
      abstract,
    });
    if (ok) {
      setTitle('');
      setAuthors('');
      setDoi('');
      setAuthorKeywords('');
      setAbstract('');
    }
  };

  return (
    <div className="max-w-2xl">
      <form
        onSubmit={(e) => void handleManualSubmit(e)}
        aria-label="Manual single-record entry"
        className="p-5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col gap-4"
      >
        <h3 className="text-sm font-semibold">Manual Single-Record Entry</h3>
        <p className="text-xs text-[var(--text-secondary)]">
          Add an individual record identified via citation chasing, review seeds,
          or hand-searching. Automatic DOI and Title+Year deduplication still
          applies.
        </p>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Record Title (Required)
          <input
            type="text"
            aria-label="Manual Record Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={themeTokens.classes.input}
            required
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Authors
            <input
              type="text"
              aria-label="Manual Record Authors"
              value={authors}
              onChange={(e) => setAuthors(e.target.value)}
              className={themeTokens.classes.input}
              placeholder="Suranata, A.; Rossi, M."
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Year
            <input
              type="text"
              aria-label="Manual Record Year"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className={themeTokens.classes.input}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium">
            DOI
            <input
              type="text"
              aria-label="Manual Record DOI"
              value={doi}
              onChange={(e) => setDoi(e.target.value)}
              className={themeTokens.classes.input}
              placeholder="10.1016/j.compag.2025.001"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Search Arm
            <select
              aria-label="Manual Record Search Arm"
              value={searchArm}
              onChange={(e) => setSearchArm(e.target.value as SearchArm)}
              className={themeTokens.classes.input}
            >
              {SEARCH_ARMS.map((arm) => (
                <option key={arm} value={arm}>
                  {arm}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Venue / Journal
            <input
              type="text"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              className={themeTokens.classes.input}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Document Type
            <input
              type="text"
              value={documentType}
              onChange={(e) => setDocumentType(e.target.value)}
              className={themeTokens.classes.input}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {searches.length > 0 && (
            <label className="flex flex-col gap-1 text-xs font-medium">
              Link to Search Entry (Optional)
              <select
                aria-label="Manual Record Search Entry"
                value={searchId}
                onChange={(e) => setSearchId(e.target.value)}
                className={themeTokens.classes.input}
              >
                <option value="">Auto-create manual search</option>
                {searches.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sourceDb} ({s.searchArm} · {s.searchDate})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-xs font-medium">
            Author Keywords
            <input
              type="text"
              aria-label="Manual Record Author Keywords"
              value={authorKeywords}
              onChange={(e) => setAuthorKeywords(e.target.value)}
              className={themeTokens.classes.input}
              placeholder="keyword1; keyword2"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Abstract
          <textarea
            rows={3}
            value={abstract}
            onChange={(e) => setAbstract(e.target.value)}
            className={themeTokens.classes.input}
          />
        </label>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busy || !title.trim()}
            className={themeTokens.classes.buttonPrimary}
          >
            Add Manual Record
          </button>
        </div>
      </form>
    </div>
  );
}
