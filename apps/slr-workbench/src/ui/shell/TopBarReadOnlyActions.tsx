'use client';

import * as React from 'react';
import { Download, FileUp, FolderSync, ShieldCheck } from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';

export interface TopBarReadOnlyActionsProps {
  readonly localPdfCount: number;
  readonly hasEmbeddedPdfs?: boolean;
  readonly onOpenLocalPdfLibrary?: () => void;
  readonly onOpenArchiveIntegrity?: () => void;
  readonly onExportSnapshot?: () => void;
  readonly onSwitchSnapshot?: () => void;
}

export function TopBarReadOnlyActions({
  localPdfCount,
  hasEmbeddedPdfs = false,
  onOpenLocalPdfLibrary,
  onOpenArchiveIntegrity,
  onExportSnapshot,
  onSwitchSnapshot,
}: TopBarReadOnlyActionsProps): React.ReactElement {
  return (
    <>
      <Badge variant="outline" className="text-xs font-medium">
        Read-Only Archive
      </Badge>
      {hasEmbeddedPdfs && (
        <Badge
          variant="outline"
          className="text-xs font-semibold border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
        >
          Internal (Embedded PDFs)
        </Badge>
      )}
      {onOpenLocalPdfLibrary && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="topbar-local-pdfs-btn"
          onClick={onOpenLocalPdfLibrary}
          className="h-8 text-xs gap-1.5"
        >
          <FileUp className="h-3.5 w-3.5" />
          <span>{localPdfCount > 0 ? `Local PDFs (${localPdfCount})` : 'Local PDFs'}</span>
        </Button>
      )}
      {onOpenArchiveIntegrity && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenArchiveIntegrity}
          className="h-8 text-xs gap-1.5"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Archive integrity</span>
        </Button>
      )}
      {onExportSnapshot && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="topbar-export-snapshot-btn"
          onClick={onExportSnapshot}
          className="h-8 text-xs gap-1.5"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{hasEmbeddedPdfs ? 'Re-export Without PDFs' : 'Export .slr-viewer'}</span>
        </Button>
      )}
      {onSwitchSnapshot && (
        <Button
          type="button"
          variant="default"
          size="sm"
          data-testid="topbar-switch-snapshot-btn"
          onClick={onSwitchSnapshot}
          className="h-8 text-xs gap-1.5"
        >
          <FolderSync className="h-3.5 w-3.5" />
          <span>Switch Snapshot</span>
        </Button>
      )}
    </>
  );
}
