import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  FolderOpen,
  Upload,
  AlertTriangle,
  LocateFixed,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { PdfCanvasViewer, type PdfHighlightSpan } from '@/components/features/pdf-viewer/PdfCanvasViewer';
import { useLocalPdfs } from '@/context/LocalPdfContext';
import { useViewerData } from '@/context/ViewerContext';
import {
  extractPdfBasename,
  hasPdfMagicBytes,
  isPdfFile,
  type LocalPdfMatchReason,
} from '@/lib/local-pdf-matcher';

export interface ViewerLocalPdfPaneProps {
  readonly paper: Record<string, unknown> | null;
  readonly highlight?: PdfHighlightSpan | null;
  readonly highlights?: ReadonlyArray<PdfHighlightSpan>;
  readonly hideAiForBlindMode?: boolean;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getMatchBadgeLabel(reason: LocalPdfMatchReason): string {
  switch (reason) {
    case 'manual':
      return 'Manual';
    case 'filename':
      return 'Filename';
    case 'paper_id':
      return 'Paper ID';
    case 'doi':
      return 'DOI';
  }
}

export function ViewerLocalPdfPane({
  paper,
  highlight = null,
  highlights = [],
  hideAiForBlindMode = false,
}: ViewerLocalPdfPaneProps): React.ReactElement {
  const singleFileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const { resolvePaperPdf, attachPaperPdf, detachPaperPdf, linkPdfFiles } = useLocalPdfs();
  const { showToast } = useViewerData();

  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [reading, setReading] = useState<boolean>(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const paperId = String(paper?.Paper_ID ?? paper?.paper_id ?? '').trim();
  const expectedBasename = extractPdfBasename(paper?.Local_PDF_Path ?? paper?.local_pdf_path);
  const matched = paper ? resolvePaperPdf(paper) : null;
  const matchedFile = matched?.file ?? null;

  useEffect(() => {
    if (!matchedFile) {
      setPdfBytes(null);
      setBlobUrl(null);
      setReading(false);
      setReadError(null);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    setReading(true);
    setReadError(null);
    setPdfBytes(null);
    setBlobUrl(null);

    async function readLocalFile() {
      try {
        const buffer = await matchedFile!.arrayBuffer();
        if (cancelled) return;

        const bytes = new Uint8Array(buffer);
        if (!hasPdfMagicBytes(bytes)) {
          setReadError(`"${matchedFile!.name}" does not have a valid %PDF- header.`);
          setReading(false);
          return;
        }

        objectUrl = URL.createObjectURL(matchedFile!);
        setPdfBytes(bytes);
        setBlobUrl(objectUrl);
        setReading(false);
      } catch (err) {
        if (cancelled) return;
        setReadError(err instanceof Error ? err.message : 'Failed to read local PDF file.');
        setReading(false);
      }
    }

    void readLocalFile();

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [matchedFile]);

  const openSingleFilePicker = () => {
    singleFileInputRef.current?.click();
  };

  const openFolderPicker = () => {
    folderInputRef.current?.click();
  };

  const handleSingleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && paperId) {
      if (attachPaperPdf(paperId, file)) {
        showToast(`Attached "${file.name}" to ${paperId} (local browser memory only)`, 'success');
      } else {
        showToast('Please select a valid .pdf file', 'warning');
      }
    }
    e.target.value = '';
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const accepted = linkPdfFiles(files);
      if (accepted > 0) {
        showToast(`Linked ${accepted} local PDFs (stays in browser memory only)`, 'success');
      } else {
        showToast('No .pdf files found in the selected folder', 'warning');
      }
    }
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const droppedFiles = Array.from(e.dataTransfer.files || []).filter((f) => isPdfFile(f));
    if (droppedFiles.length === 0) {
      showToast('Drop one or more .pdf files to load locally', 'warning');
      return;
    }

    if (droppedFiles.length === 1 && paperId) {
      const file = droppedFiles[0]!;
      attachPaperPdf(paperId, file);
      showToast(`Loaded "${file.name}" for ${paperId}`, 'success');
    } else {
      const accepted = linkPdfFiles(droppedFiles);
      showToast(`Linked ${accepted} dropped local PDFs`, 'success');
    }
  };

  return (
    <div
      className={`flex flex-col h-full min-h-0 w-full bg-background relative transition-colors ${
        isDragging ? 'ring-2 ring-primary bg-primary/5' : ''
      }`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={singleFileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={handleSingleFileChange}
      />
      <input
        ref={folderInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="hidden"
        onChange={handleFolderChange}
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
      />

      {!matched ? (
        <div className="flex-1 flex items-center justify-center p-6 overflow-y-auto">
          <div className="max-w-md w-full p-6 rounded-2xl border-2 border-dashed border-border bg-card/80 text-center space-y-4 shadow-xs">
            <div className="w-12 h-12 rounded-xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" />
            </div>

            <div className="space-y-1.5">
              <h4 className="text-sm font-bold text-foreground">Load Local PDF for Proof Highlighting</h4>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Select a local PDF file or link your local PDF folder. Files stay strictly in your browser tab memory
                and are never uploaded or embedded into `.slr-viewer` snapshots.
              </p>
            </div>

            {highlight?.quote &&
              (!hideAiForBlindMode || highlight.source === 'manual' || highlight.source === 'reviewer') && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-[11px] flex items-center justify-center gap-1.5 font-medium">
                <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Queued quote ({highlight.criterionCode ?? highlight.label ?? 'Evidence'}) will highlight once the PDF
                  is loaded.
                </span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={openSingleFilePicker}
                disabled={!paperId}
                className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Select PDF for this Paper</span>
              </button>
              <button
                type="button"
                onClick={openFolderPicker}
                className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground border border-border font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-primary" />
                <span>Link Local PDF Folder</span>
              </button>
            </div>

            {(paperId || expectedBasename) && (
              <div className="pt-2 border-t border-border/60 text-[10px] text-muted-foreground space-y-0.5">
                {paperId && (
                  <div>
                    Paper ID match: <span className="font-mono font-semibold text-foreground">{paperId}.pdf</span>
                  </div>
                )}
                {expectedBasename && (
                  <div>
                    Expected basename:{' '}
                    <span className="font-mono font-semibold text-foreground">{expectedBasename}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="px-3 py-1.5 border-b border-border bg-secondary/40 flex items-center justify-between gap-2 shrink-0 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="font-semibold text-foreground truncate" title={matched.file.name}>
                {matched.file.name}
              </span>
              <span className="text-muted-foreground font-mono shrink-0">
                {formatFileSize(matched.file.size)}
              </span>
              <span className="px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[10px] font-bold shrink-0">
                {getMatchBadgeLabel(matched.matchReason)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={openSingleFilePicker}
                className="px-2 py-0.5 rounded border border-border bg-card hover:bg-secondary text-foreground text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                title="Replace PDF for this paper"
              >
                <RefreshCw className="w-2.5 h-2.5" />
                <span>Replace</span>
              </button>
              {matched.matchReason === 'manual' && paperId && (
                <button
                  type="button"
                  onClick={() => detachPaperPdf(paperId)}
                  className="px-2 py-0.5 rounded border border-border bg-card hover:bg-destructive/10 text-muted-foreground hover:text-destructive text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                  title="Remove manual PDF attachment for this paper"
                >
                  <Trash2 className="w-2.5 h-2.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col">
            {reading ? (
              <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
                Reading local PDF...
              </div>
            ) : readError ? (
              <div className="p-4 m-4 rounded-xl border border-destructive/40 bg-destructive/10 text-xs text-destructive space-y-2">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Unable to open local PDF</span>
                </div>
                <div>{readError}</div>
                <button
                  type="button"
                  onClick={openSingleFilePicker}
                  className="px-2.5 py-1 rounded border border-border bg-card text-foreground text-xs font-bold cursor-pointer"
                >
                  Select another PDF
                </button>
              </div>
            ) : (
              <PdfCanvasViewer
                pdfData={pdfBytes}
                pdfUrl={blobUrl}
                highlight={highlight}
                highlights={highlights}
                hideAiForBlindMode={hideAiForBlindMode}
                onReplacePdf={openSingleFilePicker}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default ViewerLocalPdfPane;
