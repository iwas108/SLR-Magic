'use client';

import React, { useState } from 'react';
import { Copy, Check, ChevronDown, FileSpreadsheet, FileText, Code } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/ui/components/DropdownMenu';
import { toast } from '@/ui/components/Sonner';
import type { DuplicateCandidateUiDto } from '@/ui/types';
import {
  generatePairJson,
  generatePairTextSummary,
  generatePairTsv,
} from './pair-copy-utils';

export interface PairCopyButtonProps {
  readonly candidate: DuplicateCandidateUiDto;
}

export function PairCopyButton({
  candidate,
}: PairCopyButtonProps): React.ReactElement {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (
    format: 'tsv' | 'text' | 'json',
    label: string
  ): Promise<void> => {
    let payload = '';
    if (format === 'tsv') {
      payload = generatePairTsv(candidate);
    } else if (format === 'json') {
      payload = generatePairJson(candidate);
    } else {
      payload = generatePairTextSummary(candidate);
    }

    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      toast.success(`Pair data copied to clipboard (${label})`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Failed to copy to clipboard.');
    }
  };

  return (
    <div className="inline-flex items-center gap-1">
      <Button
        size="sm"
        variant="outline"
        onClick={() => void handleCopy('tsv', 'TSV for Excel/Sheets')}
        title="Copy candidate pair as TSV for spreadsheet analysis"
        className="h-7 text-xs px-2.5 gap-1.5"
      >
        {copied ? (
          <Check className="h-3 w-3 text-success" />
        ) : (
          <Copy className="h-3 w-3" />
        )}
        <span>{copied ? 'Copied' : 'Copy Pair (TSV)'}</span>
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="outline"
            aria-label="More copy formats"
            className="h-7 px-1.5 text-xs"
          >
            <ChevronDown className="h-3 w-3 text-muted" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem
            onClick={() => void handleCopy('tsv', 'TSV for Excel/Sheets')}
            className="text-xs flex items-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-muted" />
            <span>Copy as TSV (Excel / Sheets)</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => void handleCopy('text', 'Formatted Text')}
            className="text-xs flex items-center gap-2 cursor-pointer"
          >
            <FileText className="h-3.5 w-3.5 text-muted" />
            <span>Copy as Formatted Text</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => void handleCopy('json', 'JSON')}
            className="text-xs flex items-center gap-2 cursor-pointer"
          >
            <Code className="h-3.5 w-3.5 text-muted" />
            <span>Copy as JSON</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
