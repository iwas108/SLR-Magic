'use client';

import React, { useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';

export interface DataTableColumn<T> {
  readonly id: string;
  readonly header: string;
  readonly stickyFirst?: boolean;
  readonly defaultVisible?: boolean;
  readonly render: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  readonly caption: string;
  readonly columns: ReadonlyArray<DataTableColumn<T>>;
  readonly rows: ReadonlyArray<T>;
  readonly getRowKey: (row: T) => string;
  readonly emptyMessage: string;
  readonly onRowClick?: (row: T) => void;
  readonly selectedRowKey?: string | null;
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  getRowKey,
  emptyMessage,
  onRowClick,
  selectedRowKey,
}: DataTableProps<T>): React.ReactElement {
  const [density, setDensity] = useState<'comfortable' | 'compact'>(
    'comfortable'
  );
  const [chooserOpen, setChooserOpen] = useState<boolean>(false);
  const [visibleColumnIds, setVisibleColumnIds] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const col of columns) {
      initial[col.id] = col.defaultVisible !== false;
    }
    return initial;
  });

  const activeColumns = columns.filter((col) => visibleColumnIds[col.id] !== false);
  const cellPadding =
    density === 'comfortable' ? 'px-4 py-3.5' : 'px-3 py-1.5';

  return (
    <div className="w-full flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-medium text-[var(--text-secondary)]">
          {caption} ({rows.length})
        </span>
        <div className="flex items-center gap-2 relative">
          <button
            type="button"
            onClick={() =>
              setDensity((d) =>
                d === 'comfortable' ? 'compact' : 'comfortable'
              )
            }
            className={themeTokens.classes.buttonSecondary}
          >
            Density: {density === 'comfortable' ? 'Comfortable' : 'Compact'}
          </button>
          <button
            type="button"
            onClick={() => setChooserOpen((o) => !o)}
            aria-expanded={chooserOpen}
            className={themeTokens.classes.buttonSecondary}
          >
            Columns ({activeColumns.length}/{columns.length})
          </button>
          {chooserOpen && (
            <div
              role="group"
              aria-label="Choose visible columns"
              className="absolute right-0 top-full mt-1 z-30 w-56 p-3 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded flex flex-col gap-2"
            >
              {columns.map((col) => {
                const isFirst = Boolean(col.stickyFirst);
                const checked = visibleColumnIds[col.id] !== false;
                return (
                  <label
                    key={col.id}
                    className="flex items-center gap-2 text-sm cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isFirst}
                      onChange={(e) =>
                        setVisibleColumnIds((prev) => ({
                          ...prev,
                          [col.id]: e.target.checked,
                        }))
                      }
                    />
                    <span>{col.header}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="p-8 text-center border border-[var(--border-default)] rounded bg-[var(--bg-surface)] text-sm text-[var(--text-secondary)]">
          {emptyMessage}
        </div>
      ) : (
        <div className="w-full overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 z-20 bg-[var(--bg-subtle)] border-b border-[var(--border-default)]">
              <tr>
                {activeColumns.map((col, idx) => {
                  const stickyClass =
                    idx === 0 || col.stickyFirst
                      ? 'sticky left-0 z-20 bg-[var(--bg-subtle)]'
                      : '';
                  return (
                    <th
                      key={col.id}
                      scope="col"
                      className={`${cellPadding} font-semibold text-[var(--text-primary)] ${stickyClass}`}
                    >
                      {col.header}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {rows.map((row) => {
                const rowKey = getRowKey(row);
                const isSelected = selectedRowKey === rowKey;
                return (
                  <tr
                    key={rowKey}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={`${
                      onRowClick ? 'cursor-pointer hover:bg-[var(--bg-subtle)]' : ''
                    } ${isSelected ? 'bg-[var(--bg-subtle)]' : ''}`}
                  >
                    {activeColumns.map((col, idx) => {
                      const stickyClass =
                        idx === 0 || col.stickyFirst
                          ? 'sticky left-0 z-10 bg-[var(--bg-surface)] font-medium'
                          : '';
                      return (
                        <td
                          key={col.id}
                          className={`${cellPadding} align-top ${stickyClass}`}
                        >
                          {col.render(row)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
