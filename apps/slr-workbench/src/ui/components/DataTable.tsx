'use client';

import * as React from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  type ColumnDef,
  flexRender,
  type VisibilityState,
  type SortingState,
  type OnChangeFn,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import { TableToolbar } from './TableToolbar';
import { cn } from '@/ui/lib/utils';

export type TableDensity = 'comfortable' | 'compact';

export interface VirtualizedDataTableProps<TData, TValue = unknown> {
  readonly data: ReadonlyArray<TData>;
  readonly columns: ColumnDef<TData, TValue>[];
  readonly getRowKey: (row: TData) => string;
  readonly selectedRowKey?: string | null;
  readonly onRowClick?: (row: TData) => void;
  readonly caption?: string;
  readonly emptyMessage?: string;
  readonly defaultDensity?: TableDensity;
  readonly showDensityToggle?: boolean;
  readonly showColumnChooser?: boolean;
  readonly className?: string;
  readonly sorting?: SortingState;
  readonly onSortingChange?: OnChangeFn<SortingState>;
  readonly manualSorting?: boolean;
}

export function VirtualizedDataTable<TData, TValue = unknown>({
  data,
  columns,
  getRowKey,
  selectedRowKey,
  onRowClick,
  caption,
  emptyMessage = 'No records found.',
  defaultDensity = 'comfortable',
  showDensityToggle = true,
  showColumnChooser = true,
  className,
  sorting,
  onSortingChange,
  manualSorting = false,
}: VirtualizedDataTableProps<TData, TValue>): React.ReactElement {
  const [columnVisibility, setColumnVisibility] =
    React.useState<VisibilityState>({});
  const [density, setDensity] = React.useState<TableDensity>(defaultDensity);
  const [internalSorting, setInternalSorting] = React.useState<SortingState>([]);

  const sortingState = sorting ?? internalSorting;
  const handleSortingChange = onSortingChange ?? setInternalSorting;

  const rowHeight = density === 'comfortable' ? 36 : 28;

  const table = useReactTable({
    data: data as TData[],
    columns,
    state: {
      columnVisibility,
      sorting: sortingState,
    },
    columnResizeMode: 'onChange',
    onColumnVisibilityChange: setColumnVisibility,
    onSortingChange: handleSortingChange,
    getCoreRowModel: getCoreRowModel(),
    ...(manualSorting ? { manualSorting: true } : { getSortedRowModel: getSortedRowModel() }),
  });

  const tableContainerRef = React.useRef<HTMLDivElement | null>(null);

  const { rows } = table.getRowModel();

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => rowHeight,
    overscan: 12,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();

  const paddingTop =
    virtualRows.length > 0 ? (virtualRows[0]?.start ?? 0) : 0;
  const paddingBottom =
    virtualRows.length > 0
      ? totalSize - (virtualRows[virtualRows.length - 1]?.end ?? 0)
      : 0;

  return (
    <div
      className={cn(
        'flex flex-col h-full w-full overflow-hidden border border-default rounded-lg bg-surface',
        className
      )}
    >
      <TableToolbar
        caption={caption}
        rowCount={rows.length}
        showDensityToggle={showDensityToggle}
        showColumnChooser={showColumnChooser}
        density={density}
        onDensityChange={setDensity}
        table={table}
      />

      <div
        ref={tableContainerRef}
        className="flex-1 overflow-auto outline-none focus-visible:ring-1 focus-visible:ring-accent"
        tabIndex={0}
        onKeyDown={(e) => {
          if (!onRowClick || rows.length === 0) return;
          const currentIndex = rows.findIndex(
            (r) => getRowKey(r.original) === selectedRowKey
          );
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            const nextIdx = Math.min(
              rows.length - 1,
              (currentIndex < 0 ? 0 : currentIndex) + 1
            );
            const targetRow = rows[nextIdx];
            if (targetRow) onRowClick(targetRow.original);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            const prevIdx = Math.max(
              0,
              (currentIndex < 0 ? 0 : currentIndex) - 1
            );
            const targetRow = rows[prevIdx];
            if (targetRow) onRowClick(targetRow.original);
          }
        }}
      >
        <table className="w-full border-collapse text-sm text-left table-fixed">
          <caption className="sr-only">{caption ?? 'Data table'}</caption>
          <thead className="sticky top-0 z-10 bg-subtle border-b border-default shadow-xs">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sortDir = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      className={cn(
                        'relative px-3 py-2 font-semibold text-primary text-xs uppercase tracking-wider select-none border-r border-default last:border-r-0 truncate',
                        canSort && 'cursor-pointer hover:bg-subtle/80'
                      )}
                      style={{
                        width:
                          header.getSize() !== 150 ? header.getSize() : undefined,
                      }}
                      onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate">
                          {header.isPlaceholder
                            ? null
                            : flexRender(
                                header.column.columnDef.header,
                                header.getContext()
                              )}
                        </span>
                        {canSort && (
                          <span className="shrink-0 text-muted">
                            {sortDir === 'asc' ? (
                              <ArrowUp className="h-3 w-3 text-primary" />
                            ) : sortDir === 'desc' ? (
                              <ArrowDown className="h-3 w-3 text-primary" />
                            ) : (
                              <ArrowUpDown className="h-3 w-3 opacity-30 hover:opacity-100" />
                            )}
                          </span>
                        )}
                      </div>
                      {header.column.getCanResize() && (
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            header.getResizeHandler()(e);
                          }}
                          onTouchStart={(e) => {
                            e.stopPropagation();
                            header.getResizeHandler()(e);
                          }}
                          className={cn(
                            'absolute right-0 top-0 h-full w-1 cursor-col-resize select-none touch-none hover:bg-accent',
                            header.column.getIsResizing()
                              ? 'bg-accent'
                              : 'bg-transparent'
                          )}
                          aria-hidden="true"
                        />
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-3 py-8 text-center text-muted text-xs"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              <>
                {paddingTop > 0 && (
                  <tr>
                    <td style={{ height: `${paddingTop}px` }} colSpan={columns.length} />
                  </tr>
                )}
                {virtualRows.map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  if (!row) return null;
                  const key = getRowKey(row.original);
                  const isSelected = selectedRowKey === key;

                  return (
                    <tr
                      key={key}
                      onClick={() => onRowClick?.(row.original)}
                      className={cn(
                        'border-b border-default transition-colors cursor-pointer',
                        isSelected
                          ? 'bg-subtle font-medium ring-1 ring-inset ring-accent'
                          : 'hover:bg-subtle/50',
                        density === 'compact' ? 'h-8' : 'h-11'
                      )}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td
                          key={cell.id}
                          className="px-3 py-1 text-sm border-r border-default last:border-r-0 truncate"
                          style={{
                            width:
                              cell.column.getSize() !== 150
                                ? cell.column.getSize()
                                : undefined,
                          }}
                        >
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext()
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {paddingBottom > 0 && (
                  <tr>
                    <td style={{ height: `${paddingBottom}px` }} colSpan={columns.length} />
                  </tr>
                )}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export { VirtualizedDataTable as DataTable };
