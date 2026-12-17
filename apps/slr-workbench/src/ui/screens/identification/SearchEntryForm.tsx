'use client';

import React, { useState } from 'react';
import { SOURCE_DATABASES, type SearchArm, type SourceDatabase } from '@/domain/identification/types';
import { themeTokens } from '@/ui/theme/tokens';
import type { CreateSearchInputUiDto } from '@/ui/types';

const SOURCE_DBS = SOURCE_DATABASES;

const SEARCH_ARMS: readonly SearchArm[] = [
  'S1',
  'S2',
  'GS1',
  'GS2',
  'REVIEW_SEEDS',
  'BACKWARD_CITATION',
  'FORWARD_CITATION',
  'MANUAL',
  'OTHER',
];

export interface SearchEntryFormProps {
  readonly busy: boolean;
  readonly onCreateSearch: (input: CreateSearchInputUiDto) => Promise<boolean>;
}

export function SearchEntryForm({
  busy,
  onCreateSearch,
}: SearchEntryFormProps): React.ReactElement {
  const [sourceDb, setSourceDb] = useState<SourceDatabase>('Scopus');
  const [searchArm, setSearchArm] = useState<SearchArm>('S1');
  const [platformInterface, setPlatformInterface] = useState('Elsevier Scopus');
  const [searchDate, setSearchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [hitsReported, setHitsReported] = useState('');
  const [searchString, setSearchString] = useState('');
  const [seedTag, setSeedTag] = useState('');
  const [filters, setFilters] = useState('');
  const [notes, setNotes] = useState('');

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const hits = hitsReported.trim() ? Number.parseInt(hitsReported.trim(), 10) : null;
    const finalNotes = [seedTag.trim() ? `Seed study: ${seedTag.trim()}` : '', notes.trim()]
      .filter(Boolean)
      .join(' | ');
    const ok = await onCreateSearch({
      sourceDb,
      searchArm,
      platformInterface,
      searchDate,
      searchString,
      filters,
      hitsReported: Number.isNaN(hits) ? null : hits,
      notes: finalNotes,
    });
    if (ok) {
      setSearchString('');
      setSeedTag('');
      setNotes('');
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      aria-label="Create PRISMA-S search entry"
      className="p-5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col gap-4"
    >
      <h3 className="text-sm font-semibold">Record PRISMA-S Search Entry</h3>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Source Database
          <select
            aria-label="Source Database"
            value={sourceDb}
            onChange={(e) => {
              const next = e.target.value as SourceDatabase;
              setSourceDb(next);
              const interfaceMap: Record<string, string> = {
                Scopus: 'Elsevier Scopus',
                'IEEE Xplore': 'IEEE Xplore',
                'Web of Science': 'Clarivate Web of Science',
                'Google Scholar': 'Google Scholar',
                PubMed: 'NCBI PubMed',
                Embase: 'Elsevier Embase',
                'ACM Digital Library': 'ACM Digital Library',
                SpringerLink: 'SpringerLink',
              };
              if (interfaceMap[next]) setPlatformInterface(interfaceMap[next]!);
              if (next === 'Google Scholar' && searchArm === 'S1') setSearchArm('GS1');
            }}
            className={themeTokens.classes.input}
          >
            {SOURCE_DBS.map((db) => (
              <option key={db} value={db}>
                {db}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Search Arm
          <select
            aria-label="Search Arm"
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

        <label className="flex flex-col gap-1 text-xs font-medium">
          Platform / Interface
          <input
            type="text"
            aria-label="Platform / Interface"
            value={platformInterface}
            onChange={(e) => setPlatformInterface(e.target.value)}
            className={themeTokens.classes.input}
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Date Run
          <input
            type="date"
            aria-label="Date Run"
            value={searchDate}
            onChange={(e) => setSearchDate(e.target.value)}
            className={themeTokens.classes.input}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <label className="flex flex-col gap-1 text-xs font-medium md:col-span-2">
          Boolean Search String
          <textarea
            aria-label="Boolean Search String"
            rows={3}
            value={searchString}
            onChange={(e) => setSearchString(e.target.value)}
            placeholder='TITLE-ABS-KEY("digital twin" AND agriculture)...'
            className={`${themeTokens.classes.input} font-mono`}
          />
        </label>

        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Hits Reported
            <input
              type="number"
              aria-label="Hits Reported"
              value={hitsReported}
              onChange={(e) => setHitsReported(e.target.value)}
              placeholder="e.g. 1420"
              className={themeTokens.classes.input}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Seed Study (for citation chasing / snowballing)
            <input
              type="text"
              aria-label="Seed Study (for citation chasing / snowballing)"
              value={seedTag}
              onChange={(e) => setSeedTag(e.target.value)}
              placeholder="e.g. Bennett 1984 (Seed)"
              className={themeTokens.classes.input}
            />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Filters / Limits Applied
          <input
            type="text"
            aria-label="Filters / Limits Applied"
            value={filters}
            onChange={(e) => setFilters(e.target.value)}
            placeholder="English only, 2015-2026, Article/Conference"
            className={themeTokens.classes.input}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Notes
          <input
            type="text"
            aria-label="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Exported as RIS from institutional proxy..."
            className={themeTokens.classes.input}
          />
        </label>
      </div>

      <div className="flex justify-end pt-2">
        <button
          type="submit"
          disabled={busy}
          className={themeTokens.classes.buttonPrimary}
        >
          {busy ? 'Saving...' : 'Add Search Log Entry'}
        </button>
      </div>
    </form>
  );
}
