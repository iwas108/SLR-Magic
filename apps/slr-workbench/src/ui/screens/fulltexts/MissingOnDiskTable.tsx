'use client';

import React from 'react';
import { FileQuestion } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/Card';
import type { MissingOnDiskFile } from '@/domain/fulltext/retrieval-progress';

interface MissingOnDiskTableProps {
  readonly missingFiles: ReadonlyArray<MissingOnDiskFile>;
  readonly rescanRunningId: string | null;
  readonly onReattach: (recordId: string) => void;
  readonly onRescan: (recordId: string) => void;
}

export function MissingOnDiskTable({
  missingFiles,
  rescanRunningId,
  onReattach,
  onRescan,
}: MissingOnDiskTableProps): React.ReactElement | null {
  if (missingFiles.length === 0) return null;

  return (
    <Card className="border-destructive/30">
      <CardHeader className="py-2.5 px-3.5 bg-destructive/5 flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <FileQuestion className="w-4 h-4 text-destructive" />
          <CardTitle className="text-xs font-semibold text-destructive">
            Files Missing on Disk ({missingFiles.length})
          </CardTitle>
        </div>
        <span className="text-[11px] text-muted">A file row exists in the database but the PDF file is absent on disk</span>
      </CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-muted/50 border-b text-muted font-medium text-left">
            <tr>
              <th className="py-2 px-3">Record ID</th>
              <th className="py-2 px-3">Title</th>
              <th className="py-2 px-3">File Name</th>
              <th className="py-2 px-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {missingFiles.map((m) => (
              <tr key={m.recordId} className="hover:bg-muted/20">
                <td className="py-2 px-3 font-mono text-[11px]">{m.shortId}</td>
                <td className="py-2 px-3 truncate max-w-xs">{m.title}</td>
                <td className="py-2 px-3 font-mono text-[11px] truncate max-w-xs">{m.fileName}</td>
                <td className="py-2 px-3 flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onReattach(m.recordId)}
                  >
                    Re-attach
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={rescanRunningId === m.recordId}
                    onClick={() => onRescan(m.recordId)}
                  >
                    {rescanRunningId === m.recordId ? 'Scanning...' : 'Rescan'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
