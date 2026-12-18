import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { themeTokens } from '@/ui/theme/tokens';
import { matchesRecordSearchQuery } from '@/domain/shared/record-search';
import type { SnowballDirection, SnowballLinkDto } from '@/domain/snowballing/types';

interface SnowballLinksTableProps {
  readonly projectId?: string;
  readonly links: ReadonlyArray<SnowballLinkDto>;
}

export function SnowballLinksTable({
  links,
}: SnowballLinksTableProps): React.ReactElement {
  const [filterText, setFilterText] = useState('');
  const [directionFilter, setDirectionFilter] = useState<'ALL' | SnowballDirection>('ALL');

  const filteredLinks = useMemo(() => {
    return links.filter((link) => {
      if (directionFilter !== 'ALL' && link.direction !== directionFilter) {
        return false;
      }
      if (!filterText.trim()) return true;
      return (
        matchesRecordSearchQuery(
          {
            id: link.foundRecordId,
            title: link.foundTitle,
            authors: link.foundAuthors,
            doi: link.foundDoi,
            year: link.foundYear,
          },
          filterText
        ) ||
        matchesRecordSearchQuery(
          {
            id: link.seedRecordId,
            title: link.seedTitle,
          },
          filterText
        )
      );
    });
  }, [links, directionFilter, filterText]);

  return (
    <div className={themeTokens.classes.surfaceCard}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Snowball Citation Links ({filteredLinks.length} of {links.length})
          </h3>
          <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
            Explicit provenance link graph from seed studies to discovered records
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-3">
        <input
          type="text"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter by ID, title, author, DOI, year..."
          className={`${themeTokens.classes.input} text-xs w-64`}
        />

        <div className="flex items-center gap-1 rounded border border-[var(--border-default)] p-0.5 bg-[var(--bg-subtle)] text-xs">
          <button
            type="button"
            onClick={() => setDirectionFilter('ALL')}
            className={`px-2 py-0.5 rounded font-medium ${
              directionFilter === 'ALL'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            All ({links.length})
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('BACKWARD')}
            className={`px-2 py-0.5 rounded font-medium ${
              directionFilter === 'BACKWARD'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            Backward
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('FORWARD')}
            className={`px-2 py-0.5 rounded font-medium ${
              directionFilter === 'FORWARD'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            Forward
          </button>
        </div>
      </div>

      {filteredLinks.length === 0 ? (
        <div className="p-6 text-center text-xs text-[var(--text-tertiary)]">
          {links.length === 0
            ? 'No citation links created yet. Import references or cited-by records above.'
            : 'No citation links match your filter.'}
        </div>
      ) : (
        <div tabIndex={0} role="region" aria-label="Snowball citation links table" className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
                <th className="py-2 px-3 font-semibold">Direction</th>
                <th className="py-2 px-3 font-semibold">Seed Study</th>
                <th className="py-2 px-3 font-semibold">Discovered Citation</th>
                <th className="py-2 px-3 font-semibold">Discovered Metadata</th>
                <th className="py-2 px-3 font-semibold">Status</th>
                <th className="py-2 px-3 font-semibold">Actions</th>
                <th className="py-2 px-3 font-semibold">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filteredLinks.map((link) => (
                <tr key={link.id} className="hover:bg-[var(--bg-subtle)] transition-colors">
                  <td className="py-2 px-3 whitespace-nowrap">
                    <span
                      className={`inline-block text-xs font-medium px-2 py-0.5 rounded border ${
                        link.direction === 'BACKWARD'
                          ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--accent-primary)]'
                          : 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                      }`}
                    >
                      {link.direction === 'BACKWARD' ? 'Backward' : 'Forward'}
                    </span>
                  </td>
                  <td className="py-2 px-3 max-w-[200px] truncate text-[var(--text-primary)] font-medium">
                    {link.seedTitle}
                  </td>
                  <td className="py-2 px-3 max-w-[280px]">
                    <div className="font-medium text-[var(--text-primary)] line-clamp-2">
                      {link.foundTitle}
                    </div>
                    {link.foundDoi && (
                      <div data-identifier="doi" className="text-xs font-mono text-[var(--text-tertiary)] truncate mt-0.5">
                        DOI: {link.foundDoi}
                      </div>
                    )}
                  </td>
                  <td className="py-2 px-3 max-w-[200px] text-[var(--text-secondary)]">
                    <div className="truncate">{link.foundAuthors ?? 'Unknown authors'}</div>
                    <div className="text-xs text-[var(--text-tertiary)]">
                      {link.foundYear ?? '—'}
                    </div>
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    <span
                      className={`inline-block text-xs font-medium px-2 py-0.5 rounded border ${
                        link.isNewRecord
                          ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)] font-semibold'
                          : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {link.isNewRecord ? 'New queued' : 'Existing'}
                    </span>
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap space-x-2">
                    <Link href={`/?screen=journey&record=${link.foundRecordId}`} className="text-xs text-[var(--accent-primary)] hover:underline">
                      Journey ↗
                    </Link>
                    <Link href="/?screen=review&stage=STAGE_1" className="text-xs text-[var(--text-secondary)] hover:underline">
                      Review ↗
                    </Link>
                  </td>
                  <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                    {link.createdAt.slice(0, 10)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
