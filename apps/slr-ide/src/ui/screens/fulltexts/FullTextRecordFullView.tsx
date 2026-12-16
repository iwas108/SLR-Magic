'use client';

import React, { useState, useEffect } from 'react';
import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, FileCheck, FileText, Trash2 } from 'lucide-react';
import type { FilePageText, NotRetrievedReason } from '@/domain/fulltext/fulltext-rules';
import { Button } from '@/ui/components/Button';
import { Badge } from '@/ui/components/Badge';
import { SourceLinks, getDoiUrl } from '@/ui/components/SourceLinks';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/ui/components/ResizablePanels';
import type { FullTextQueueItemUiDto, UnpaywallLookupResultUiDto } from '@/ui/types';
import { FullTextInspectorPane } from './FullTextInspectorPane';
import { FullTextReaderViewTabs } from './FullTextReaderViewTabs';

export interface FullTextRecordFullViewProps {
  readonly projectId: string | null;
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
  readonly onCloseRecord: () => void;
  readonly onSelectRecord: (recordId: string) => void;
  readonly currentIndex: number;
  readonly totalInQueue: number;
  readonly prevRecordId: string | null;
  readonly nextRecordId: string | null;
}

export function FullTextRecordFullView(props: FullTextRecordFullViewProps): React.ReactElement {
  const {
    projectId, item, pages, notRetrievedReason, notRetrievedNote, lastUnpaywallLookup, busy,
    onAttachFile, onConfirmFile, onRejectFile, onDeleteFile, onRunCheck, onRescanRecord,
    onChangeNotRetrievedReason, onChangeNotRetrievedNote, onMarkNotRetrieved, onLookupUnpaywall,
    onDoiUpdated, onAttached,
    onCloseRecord, onSelectRecord, currentIndex, totalInQueue, prevRecordId, nextRecordId,
  } = props;

  const { record, retrieval, fileCheck, fileDecision } = item;
  const activeFile = retrieval.activeFile;
  const localPdfUrl = activeFile && projectId ? `/api/projects/${projectId}/fulltexts/files/${activeFile.id}` : null;
  const doiUrl = getDoiUrl(record.doi);

  const [viewMode, setViewMode] = useState<'pdf' | 'fulltext' | 'metadata'>(() => (
    activeFile ? 'pdf' : 'metadata'
  ));

  const prevFileIdRef = React.useRef(activeFile?.id);
  useEffect(() => {
    if (prevFileIdRef.current && !activeFile) {
      setViewMode('metadata');
    }
    prevFileIdRef.current = activeFile?.id;
  }, [activeFile]);

  const [useInteractiveViewer, setUseInteractiveViewer] = useState<boolean>(() => {
    if (typeof window !== 'undefined') return window.localStorage.getItem('slr.pdfInteractiveViewer') === 'true';
    return false;
  });

  const handleSetInteractiveViewer = (next: boolean): void => {
    setUseInteractiveViewer(next);
    if (typeof window !== 'undefined') window.localStorage.setItem('slr.pdfInteractiveViewer', String(next));
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'j' || e.key === 'J') { if (nextRecordId) onSelectRecord(nextRecordId); }
      else if (e.key === 'k' || e.key === 'K') { if (prevRecordId) onSelectRecord(prevRecordId); }
      else if (e.key === 'Escape') onCloseRecord();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [nextRecordId, prevRecordId, onSelectRecord, onCloseRecord]);

  return (
    <div className="flex flex-col flex-1 min-h-0 w-full overflow-hidden bg-background">
      {/* Sub-header navigation strip */}
      <div className="px-4 py-2 border-b border-default bg-subtle flex flex-wrap items-center justify-between gap-3 shrink-0 select-none">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={onCloseRecord} aria-label="Back to Full texts" className="h-7 text-xs gap-1">
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Full texts</span>
          </Button>

          {totalInQueue > 0 && currentIndex >= 0 && (
            <div className="flex items-center gap-1.5 pl-2 border-l border-default text-xs text-muted">
              <span>Record {currentIndex + 1} of {totalInQueue}</span>
              <div className="flex items-center gap-0.5">
                <Button size="sm" variant="ghost" disabled={!prevRecordId} onClick={() => prevRecordId && onSelectRecord(prevRecordId)} className="h-6 w-6 p-0" title="Previous record (K)">
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <Button size="sm" variant="ghost" disabled={!nextRecordId} onClick={() => nextRecordId && onSelectRecord(nextRecordId)} className="h-6 w-6 p-0" title="Next record (J)">
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button asChild size="sm" variant="outline" className="h-7 text-xs gap-1">
            <a href={`/?screen=review&record=${record.id}`}>Open in Review</a>
          </Button>
          {activeFile && onDeleteFile && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                const confirmMsg = item.isScreenedStage2Plus
                  ? 'Warning: This record has already been screened in Stage 2 or later. Deleting this PDF will retain extracted text for quote verification but will flag the record as needing review (re-run needed). Proceed?'
                  : 'Delete this PDF? This will remove the file and extracted text from this record, switching its status to no PDF.';
                if (typeof window !== 'undefined' && window.confirm(confirmMsg)) {
                  void onDeleteFile(activeFile.id);
                }
              }}
              className="h-7 text-xs gap-1 text-status-exclude-fg border-status-exclude-border hover:bg-status-exclude-bg/30"
              title="Delete this PDF and switch record status to no PDF"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete PDF</span>
            </Button>
          )}
          {projectId && (
            <SourceLinks
              projectId={projectId}
              doi={record.doi}
              activeFileId={activeFile?.id}
              fileNeedsCheck={fileCheck?.status !== 'OK' && fileDecision?.action !== 'CONFIRM'}
              isRejected={fileDecision?.action === 'REJECT' || fileDecision?.action === 'REPLACE'}
              showCheckBadge
            />
          )}
        </div>
      </div>

      {/* 2-Pane Split View: Reader (Left) | Verification & Inspector Actions (Right) */}
      <div className="flex-1 min-h-0 w-full overflow-hidden">
        <ResizablePanelGroup direction="horizontal" autoSaveId="fulltexts-fullview-layout" className="h-full w-full">
          <ResizablePanel defaultSize={56} minSize={35} className="h-full flex flex-col min-w-0 bg-surface border-r border-default overflow-hidden">
            <div className="p-2 border-b border-default bg-subtle flex items-center justify-between gap-2 shrink-0 select-none">
              <div role="tablist" aria-label="Document views" className="inline-flex rounded border border-default p-0.5 bg-surface text-xs">
                <button
                  type="button" role="tab" aria-selected={viewMode === 'pdf'} onClick={() => setViewMode('pdf')}
                  className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${viewMode === 'pdf' ? 'bg-accent text-accent-contrast font-semibold shadow-xs' : 'text-muted hover:text-primary'}`}
                >
                  <FileCheck className="h-3.5 w-3.5 shrink-0" /><span>PDF Document</span>
                </button>
                <button
                  type="button" role="tab" aria-selected={viewMode === 'fulltext'} onClick={() => setViewMode('fulltext')}
                  className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${viewMode === 'fulltext' ? 'bg-accent text-accent-contrast font-semibold shadow-xs' : 'text-muted hover:text-primary'}`}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" /><span>Extracted Text ({pages.length})</span>
                </button>
                <button
                  type="button" role="tab" aria-selected={viewMode === 'metadata'} onClick={() => setViewMode('metadata')}
                  className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${viewMode === 'metadata' ? 'bg-accent text-accent-contrast font-semibold shadow-xs' : 'text-muted hover:text-primary'}`}
                >
                  <BookOpen className="h-3.5 w-3.5 shrink-0" /><span>Abstract & Metadata</span>
                </button>
              </div>

              {viewMode === 'pdf' && localPdfUrl && (
                <Button size="sm" variant="ghost" onClick={() => handleSetInteractiveViewer(!useInteractiveViewer)} className="text-xs h-6 px-2">
                  {useInteractiveViewer ? 'Native viewer' : 'Canvas viewer'}
                </Button>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
              <div className="space-y-1.5 border-b border-default pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted" data-identifier="true">#{record.id.slice(-8)}</span>
                  {record.year && <Badge variant="secondary" className="text-xs">{record.year}</Badge>}
                  {record.venue && <Badge variant="outline" className="text-xs">{record.venue}</Badge>}
                </div>
                <h2 className="text-base font-semibold leading-snug text-primary">{record.title}</h2>
                <p className="text-xs text-muted">
                  <strong>Authors:</strong> {record.authors || 'Unknown authors'}{' '}
                  {record.doi ? <>· DOI: <span className="font-mono">{record.doi}</span></> : '· No DOI'}
                </p>
              </div>

              <FullTextReaderViewTabs
                viewMode={viewMode}
                localPdfUrl={localPdfUrl}
                doiUrl={doiUrl}
                useInteractiveViewer={useInteractiveViewer}
                onFallbackToNative={() => handleSetInteractiveViewer(false)}
                pages={pages}
                extractorVersion={item.extractorVersion}
                activeFileExists={Boolean(activeFile)}
                record={record}
              />
            </div>
          </ResizablePanel>

          <ResizableHandle withHandle />

          <ResizablePanel defaultSize={44} minSize={30} className="h-full min-w-0 bg-surface overflow-hidden">
            <FullTextInspectorPane
              projectId={projectId}
              item={item}
              pages={pages}
              notRetrievedReason={notRetrievedReason}
              notRetrievedNote={notRetrievedNote}
              lastUnpaywallLookup={lastUnpaywallLookup}
              busy={busy}
              onAttachFile={onAttachFile}
              onConfirmFile={onConfirmFile}
              onRejectFile={onRejectFile}
              onDeleteFile={onDeleteFile}
              onRunCheck={onRunCheck}
              onRescanRecord={onRescanRecord}
              onChangeNotRetrievedReason={onChangeNotRetrievedReason}
              onChangeNotRetrievedNote={onChangeNotRetrievedNote}
              onMarkNotRetrieved={onMarkNotRetrieved}
              onLookupUnpaywall={onLookupUnpaywall}
              onDoiUpdated={onDoiUpdated}
              onAttached={onAttached}
              showExtractedPagesList={false}
            />
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  );
}
