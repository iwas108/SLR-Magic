'use client';

import React from 'react';
import { RefreshCw, ChevronDown } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/components/DropdownMenu';

export interface DuplicatesHeaderActionsProps {
  readonly isChecking: boolean;
  readonly onTriggerCheck: (threshold?: number) => void;
  readonly disabled?: boolean;
}

export function DuplicatesHeaderActions({
  isChecking,
  onTriggerCheck,
  disabled = false,
}: DuplicatesHeaderActionsProps): React.ReactElement {
  return (
    <div className="inline-flex items-center gap-1">
      <Button
        size="sm"
        variant="default"
        disabled={isChecking || disabled}
        onClick={() => onTriggerCheck(0.72)}
        className="h-7 text-xs px-2.5 gap-1.5"
      >
        <RefreshCw
          className={`h-3 w-3 ${isChecking ? 'animate-spin' : ''}`}
        />
        <span>{isChecking ? 'Scanning...' : 'Check in Batch'}</span>
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="default"
            disabled={isChecking || disabled}
            aria-label="Deduplication sensitivity options"
            className="h-7 px-1.5 text-xs"
          >
            <ChevronDown className="h-3 w-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-xs">
            Batch Check Sensitivity
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => onTriggerCheck(0.72)}
            className="text-xs flex items-center justify-between cursor-pointer"
          >
            <span>Standard (72% similarity)</span>
            <span className="text-[10px] text-muted font-mono">Default</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => onTriggerCheck(0.65)}
            className="text-xs flex items-center justify-between cursor-pointer"
          >
            <span>Sensitive (65% similarity)</span>
            <span className="text-[10px] text-muted font-mono">More pairs</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => onTriggerCheck(0.82)}
            className="text-xs flex items-center justify-between cursor-pointer"
          >
            <span>Strict (82% similarity)</span>
            <span className="text-[10px] text-muted font-mono">High confidence</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
