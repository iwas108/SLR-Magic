'use client';

import React, { useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { toast } from '@/ui/components/Sonner';
import type { FullTextQueueItemUiDto } from '@/ui/types';

export interface BatchPdfDropzoneBarProps {
  readonly projectId: string;
  readonly items: readonly FullTextQueueItemUiDto[];
  readonly busy: boolean;
  readonly onUploaded: () => Promise<void>;
}

function normalizeMatchToken(s: string): string {
  return s.toLowerCase().replace(/\.pdf$/i, '').replace(/[^a-z0-9]+/g, '');
}

function matchFileToRecord(fileName: string, items: readonly FullTextQueueItemUiDto[]): FullTextQueueItemUiDto | null {
  const token = normalizeMatchToken(fileName);
  if (!token) return null;
  for (const item of items) {
    const idTail = item.record.id.slice(-8).toLowerCase();
    if (fileName.toLowerCase().includes(idTail)) return item;
    if (item.record.doiNorm) {
      const doiToken = normalizeMatchToken(item.record.doiNorm);
      if (doiToken && token.includes(doiToken)) return item;
    }
    const titleToken = normalizeMatchToken(item.record.title).slice(0, 24);
    if (titleToken.length >= 10 && token.includes(titleToken)) return item;
  }
  return null;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function BatchPdfDropzoneBar({
  projectId,
  items,
  busy,
  onUploaded,
}: BatchPdfDropzoneBarProps): React.ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const handleFiles = async (fileList: FileList | null): Promise<void> => {
    if (!fileList || fileList.length === 0) return;
    const pdfs = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.pdf'));
    if (pdfs.length === 0) {
      toast.error('Select one or more .pdf files.');
      return;
    }
    setUploading(true);
    let attached = 0;
    let unmatched = 0;
    try {
      for (const file of pdfs) {
        const match = matchFileToRecord(file.name, items);
        if (!match) {
          unmatched += 1;
          continue;
        }
        const rawContent = await readAsDataUrl(file);
        const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/fulltexts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'attach_manual',
            recordId: match.record.id,
            fileName: file.name,
            rawContent,
          }),
        });
        if (res.ok) attached += 1;
        else unmatched += 1;
      }
      toast.success(`Batch PDF drop: ${attached} attached${unmatched > 0 ? `, ${unmatched} unmatched/failed` : ''}.`);
      await onUploaded();
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void handleFiles(e.dataTransfer.files);
      }}
      className="px-3 py-1.5 border-b border-default bg-subtle/60 flex items-center justify-between gap-2 text-xs"
    >
      <span className="text-muted">
        Drop multiple PDFs here (matches record ID, DOI, or title)
      </span>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf"
        multiple
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={busy || uploading}
        onClick={() => inputRef.current?.click()}
        className="h-7 text-xs gap-1.5 shrink-0"
      >
        <UploadCloud className="h-3.5 w-3.5" />
        <span>{uploading ? 'Uploading…' : 'Batch Drop PDFs'}</span>
      </Button>
    </div>
  );
}
