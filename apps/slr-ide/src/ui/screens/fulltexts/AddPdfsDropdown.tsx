'use client';

import React from 'react';
import { ChevronDown, FolderSync, Globe, Plus, Server, Upload } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/ui/components/DropdownMenu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/ui/components/Tooltip';

export interface AddPdfsDropdownProps {
  readonly onOpenImportDrawer: () => void;
  readonly onOpenPdfishImport?: () => void;
  readonly onUploadForSelectedRecord?: () => void;
  readonly onCheckUnpaywall: () => void;
  readonly unpaywallEnabled: boolean;
  readonly unpaywallEmail?: string | null;
  readonly unpaywallRunning?: boolean;
  readonly className?: string;
}

export function AddPdfsDropdown({
  onOpenImportDrawer,
  onOpenPdfishImport,
  onUploadForSelectedRecord,
  onCheckUnpaywall,
  unpaywallEnabled,
  unpaywallEmail,
  unpaywallRunning,
  className = '',
}: AddPdfsDropdownProps): React.ReactElement {
  const isUnpaywallConfigured = Boolean(unpaywallEnabled && unpaywallEmail?.trim());

  return (
    <div className={`inline-flex items-center ${className}`}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            data-testid="add-pdfs-split-button"
            className="text-xs h-8 font-semibold gap-1.5 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add PDFs</span>
            <ChevronDown className="h-3.5 w-3.5 opacity-70 ml-0.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem
            data-testid="add-pdfs-import-library"
            onClick={onOpenImportDrawer}
            className="flex items-center gap-2 cursor-pointer text-xs py-2"
          >
            <FolderSync className="h-4 w-4 text-[var(--accent-primary)]" />
            <div className="flex flex-col">
              <span className="font-semibold">Import from pdf_library</span>
              <span className="text-[10px] text-[var(--text-secondary)]">
                Scan and attach PDFs named &lt;record_id&gt;.pdf
              </span>
            </div>
          </DropdownMenuItem>

          {onOpenPdfishImport && (
            <DropdownMenuItem
              data-testid="add-pdfs-import-pdfish"
              onClick={onOpenPdfishImport}
              className="flex items-center gap-2 cursor-pointer text-xs py-2"
            >
              <Server className="h-4 w-4 text-[var(--accent-primary)]" />
              <div className="flex flex-col">
                <span className="font-semibold">Import from PDFish (LAN)</span>
                <span className="text-[10px] text-[var(--text-secondary)]">
                  Bulk query and import from local/network PDF service
                </span>
              </div>
            </DropdownMenuItem>
          )}

          {onUploadForSelectedRecord && (
            <DropdownMenuItem
              data-testid="add-pdfs-upload-selected"
              onClick={onUploadForSelectedRecord}
              className="flex items-center gap-2 cursor-pointer text-xs py-2"
            >
              <Upload className="h-4 w-4 text-[var(--text-secondary)]" />
              <div className="flex flex-col">
                <span className="font-semibold">Upload PDF for selected record</span>
                <span className="text-[10px] text-[var(--text-secondary)]">
                  Attach local PDF file directly
                </span>
              </div>
            </DropdownMenuItem>
          )}

          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <div>
                  <DropdownMenuItem
                    data-testid="add-pdfs-check-unpaywall"
                    disabled={!isUnpaywallConfigured || Boolean(unpaywallRunning)}
                    onClick={() => {
                      if (isUnpaywallConfigured && !unpaywallRunning) {
                        onCheckUnpaywall();
                      }
                    }}
                    className="flex items-center gap-2 cursor-pointer text-xs py-2"
                  >
                    <Globe className="h-4 w-4 text-[var(--status-include-text)]" />
                    <div className="flex flex-col">
                      <span className="font-semibold">
                        {unpaywallRunning ? 'Checking Unpaywall…' : 'Check Unpaywall for all still-to-retrieve'}
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        Bulk open-access resolution by DOI
                      </span>
                    </div>
                  </DropdownMenuItem>
                </div>
              </TooltipTrigger>
              {!isUnpaywallConfigured && (
                <TooltipContent side="left" className="text-xs">
                  Configure Unpaywall in Settings → Retrieval first
                </TooltipContent>
              )}
            </Tooltip>
          </TooltipProvider>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
