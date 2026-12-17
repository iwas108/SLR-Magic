'use client';

import * as React from 'react';
import type { Table } from '@tanstack/react-table';
import { SlidersHorizontal, Eye } from 'lucide-react';
import { Button } from './Button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './DropdownMenu';
import { cn } from '@/ui/lib/utils';
import type { TableDensity } from './DataTable';

export interface TableToolbarProps<TData> {
  readonly caption?: string;
  readonly rowCount: number;
  readonly showDensityToggle?: boolean;
  readonly showColumnChooser?: boolean;
  readonly density: TableDensity;
  readonly onDensityChange: (d: TableDensity) => void;
  readonly table: Table<TData>;
}

export function TableToolbar<TData>({
  caption,
  rowCount,
  showDensityToggle,
  showColumnChooser,
  density,
  onDensityChange,
  table,
}: TableToolbarProps<TData>): React.ReactElement {
  return (
    <div className="flex items-center justify-between px-3 py-1.5 border-b border-default bg-subtle text-xs">
      <div className="flex items-center gap-3">
        {caption && <span className="font-medium text-primary">{caption}</span>}
        <span className="text-xs text-muted font-mono">
          {rowCount.toLocaleString()} rows
        </span>
      </div>
      <div className="flex items-center gap-2">
        {showDensityToggle && (
          <div className="inline-flex rounded border border-default p-0.5 bg-surface text-xs">
            {(['compact', 'comfortable'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onDensityChange(d)}
                className={cn(
                  'px-2 py-0.5 rounded-xs transition-colors cursor-pointer capitalize',
                  density === d ? 'bg-subtle font-medium text-primary' : 'text-muted hover:text-primary'
                )}
                title={`${d} row height (${d === 'compact' ? '28px' : '36px'})`}
              >
                {d}
              </button>
            ))}
          </div>
        )}

        {showColumnChooser && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Columns</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel className="flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5" /> Toggle Columns
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {table
                .getAllLeafColumns()
                .filter((column) => typeof column.accessorFn !== 'undefined' || column.id)
                .map((column) => (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    className="capitalize text-xs"
                    checked={column.getIsVisible()}
                    onCheckedChange={(value) => column.toggleVisibility(!!value)}
                  >
                    {column.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}
