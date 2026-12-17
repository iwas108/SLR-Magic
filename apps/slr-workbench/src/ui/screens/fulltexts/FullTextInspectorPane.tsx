'use client';

import React, { useEffect, useRef, useState } from 'react';
import { UploadCloud, FileText, CheckCircle, Trash2 } from 'lucide-react';
import type { FilePageText, NotRetrievedReason } from '@/domain/fulltext/fulltext-rules';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { Button } from '@/ui/components/Button';
import { DoiAssistant } from '@/ui/components/DoiAssistant';
import { FullTextVerificationCard } from './FullTextVerificationCard';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { FullTextQueueItemUiDto, UnpaywallLookupResultUiDto } from '@/ui/types';
import { FullTextExternalLookupSection } from './FullTextExternalLookupSection';
import { FullTextMarkNotRetrievedForm } from './FullTextMarkNotRetrievedForm';
import { FullTextPagesInspectorSection } from './FullTextPagesInspectorSection';

export interface FullTextInspectorPaneProps {
  readonly projectId?: string | null;
  readonly item: FullTextQueueItemUiDto;
  readonly pages: ReadonlyArray<FilePageText>;
  readonly notRetrievedReason: NotRetrievedReason;
  readonly notRetrievedNote: string;
  readonly lastUnpaywallLookup: UnpaywallLookupResultUiDto | null;
  readonly busy: boolean;
  readonly onAttachFile: (fileName: string, rawContent: string) => Promise<boolean>;
  readonly onConfirmFile?: (fileId: string, note?: string) => Promise<void>;
  readonly onRejectFile?: (fileId: string, note?: string) => Promise<void>;
  readonly onDeleteFile?: (fileId: string) => Promise<void>;
  readonly onRunCheck?: (fileId: string) => Promise<void>;
  readonly onRescanRecord?: (recordId: string) => Promise<void>;
  readonly onChangeNotRetrievedReason: (reason: NotRetrievedReason) => void;
  readonly onChangeNotRetrievedNote: (note: string) => void;
  readonly onMarkNotRetrieved: (e: React.FormEvent) => Promise<void>;
  readonly onLookupUnpaywall: () => Promise<void>;
  readonly onDoiUpdated?: (newDoi: string | null) => void;
  readonly onAttached?: () => void;
  readonly showExtractedPagesList?: boolean;
}

export function FullTextInspectorPane(props: FullTextInspectorPaneProps): React.ReactElement {
  const {
    projectId, item, pages, notRetrievedReason, notRetrievedNote, lastUnpaywallLookup, busy,
    onAttachFile, onConfirmFile, onRejectFile, onDeleteFile, onRunCheck, onRescanRecord,
    onChangeNotRetrievedReason, onChangeNotRetrievedNote, onMarkNotRetrieved, onLookupUnpaywall,
    onDoiUpdated, onAttached, showExtractedPagesList = true,
  } = props;
  const { record, retrieval, fileCheck, fileDecision } = item;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<{ name: string; size: number; content: string } | null>(null);

  useEffect(() => {
    setSelectedFile(null);
  }, [record.id]);

  const totalExtractedChars = pages.reduce((sum, p) => sum + p.textRaw.trim().length, 0);
  const isScannedZeroText = Boolean(retrieval.activeFile) && totalExtractedChars < 80;

  const processFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => setSelectedFile({ name: file.name, size: file.size, content: String(event.target?.result ?? '') });
    reader.readAsDataURL(file);
  };

  const handleAttachSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    const ok = await onAttachFile(selectedFile.name, selectedFile.content);
    if (ok) setSelectedFile(null);
  };

  return (
    <div
      tabIndex={0}
      aria-label="Full-text inspector and report manager"
      className="p-5 flex flex-col gap-4 overflow-y-auto h-full focus:outline-none focus:ring-1 focus:ring-accent"
    >
      <div className="space-y-2 border-b border-default pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs text-muted" data-identifier="true">
            Record ID: {record.id.slice(-8)} {record.year ? `· ${record.year}` : ''}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button asChild size="sm" variant="outline" className="h-6 text-xs gap-1">
              <a href={`/?screen=review&record=${record.id}`}>
                Open in Review
              </a>
            </Button>
            <StatusBadge
              status={retrieval.status === 'RETRIEVED' ? 'include' : retrieval.status === 'NOT_RETRIEVED' ? 'exclude' : 'needs_review'}
              label={retrieval.status === 'NOT_RETRIEVED' && retrieval.notRetrievedReason ? `Not Retrieved (${formatEnumLabel(retrieval.notRetrievedReason)})` : formatEnumLabel(retrieval.status)}
            />
          </div>
        </div>
        <h2 className="text-base font-semibold leading-snug text-primary">{record.title}</h2>
        <p className="text-xs text-muted">
          <strong>Authors:</strong> {record.authors || 'Not listed'}
        </p>
      </div>

      <DoiAssistant
        projectId={projectId ?? null}
        recordId={record.id}
        title={record.title}
        doi={record.doi}
        onDoiUpdated={onDoiUpdated}
        onSaveAndCheckUnpaywall={async () => {
          await onLookupUnpaywall();
        }}
      />

      {/* PDF Verification & Checks Status */}
      {retrieval.activeFile && (
        <div className="space-y-2">
          {isScannedZeroText && (
            <div className="rounded border border-status-review-border bg-status-review-bg px-2.5 py-1.5 text-xs font-medium text-status-review-fg">
              Scanned / Zero-Text PDF ({totalExtractedChars} chars extracted) — OCR or vision-page screening recommended.
            </div>
          )}
          <FullTextVerificationCard
            activeFile={retrieval.activeFile}
            fileCheck={fileCheck}
            fileDecision={fileDecision}
            extractorVersion={item.extractorVersion}
            needsV2={item.needsV2}
            busy={busy}
            onRunCheck={onRunCheck}
            onConfirmFile={onConfirmFile}
            onRejectFile={onRejectFile}
          />
          {onDeleteFile && (
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  const confirmMsg = item.isScreenedStage2Plus
                    ? 'Warning: This record has already been screened in Stage 2 or later. Deleting this PDF will retain extracted text for quote verification but will flag the record as needing review (re-run needed). Proceed?'
                    : 'Delete this PDF? This will remove the file and extracted text from this record, switching its status to no PDF.';
                  if (typeof window !== 'undefined' && window.confirm(confirmMsg)) {
                    void onDeleteFile(retrieval.activeFile!.id);
                  }
                }}
                className="text-xs h-7 gap-1 text-status-exclude-fg border-status-exclude-border hover:bg-status-exclude-bg/30"
                title="Delete this PDF and switch record status to no PDF"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete PDF</span>
              </Button>
            </div>
          )}
        </div>
      )}

      {/* External Lookups (Unpaywall OA, Local Folder & PDFish) */}
      <FullTextExternalLookupSection
        projectId={projectId ?? null}
        record={record}
        lastUnpaywallLookup={lastUnpaywallLookup}
        busy={busy}
        onLookupUnpaywall={onLookupUnpaywall}
        onRescanRecord={onRescanRecord}
        onAttached={onAttached}
      />

      {/* PDF Dropzone & File Picker */}
      <div className="space-y-3 border-b border-default pb-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
          {retrieval.activeFile ? 'Replace PDF Report' : 'Attach PDF Report'}
        </h3>

        <div
          role="region"
          aria-label="PDF drop zone"
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files[0]) processFile(e.dataTransfer.files[0]);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`p-4 rounded border-2 border-dashed flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors ${
            dragOver ? 'border-accent bg-accent/5' : selectedFile ? 'border-status-include-border bg-status-include-bg/30' : 'border-default bg-surface hover:bg-subtle/60'
          }`}
        >
          <input
            type="file"
            ref={fileInputRef}
            accept=".pdf"
            aria-label="Choose PDF full text"
            className="hidden"
            onChange={(e) => { if (e.target.files?.[0]) processFile(e.target.files[0]); }}
          />
          {selectedFile ? (
            <div className="flex items-center gap-2 text-xs text-primary font-medium">
              <CheckCircle className="h-4 w-4 text-status-include-fg" />
              <span>{selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB) ready</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1 text-center">
              <UploadCloud className="h-5 w-5 text-muted" />
              <p className="text-xs font-medium text-primary">Drag & drop PDF here, or click to browse</p>
              <p className="text-xs text-muted">Accepts .pdf (extracts text and runs verification checks)</p>
            </div>
          )}
        </div>

        {selectedFile && (
          <form onSubmit={(e) => void handleAttachSubmit(e)} className="flex justify-end pt-1">
            <Button size="sm" type="submit" disabled={busy} className="text-xs h-7 gap-1.5">
              <FileText className="h-3.5 w-3.5" />
              <span>Attach Full Text</span>
            </Button>
          </form>
        )}
      </div>

      {/* Mark Not Retrieved Form */}
      <FullTextMarkNotRetrievedForm
        busy={busy} notRetrievedReason={notRetrievedReason} notRetrievedNote={notRetrievedNote}
        onChangeNotRetrievedReason={onChangeNotRetrievedReason} onChangeNotRetrievedNote={onChangeNotRetrievedNote}
        onMarkNotRetrieved={(e) => void onMarkNotRetrieved(e)}
      />

      {/* Pages View */}
      {retrieval.activeFile && pages.length > 0 && (
        <FullTextPagesInspectorSection
          activeFile={retrieval.activeFile}
          pages={pages}
          hygiene={retrieval.hygiene}
          showExtractedPagesList={showExtractedPagesList}
        />
      )}
    </div>
  );
}
