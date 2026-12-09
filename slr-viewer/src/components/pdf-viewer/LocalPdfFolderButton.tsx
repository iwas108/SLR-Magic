import React, { useRef } from 'react';
import { FolderOpen, X } from 'lucide-react';
import { useLocalPdfs } from '@/context/LocalPdfContext';
import { useViewerData } from '@/context/ViewerContext';

export default function LocalPdfFolderButton(): React.ReactElement {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { folderPdfCount, manualOverrideCount, linkPdfFiles, clearAllLocalPdfs } = useLocalPdfs();
  const { showToast } = useViewerData();

  const totalCount = folderPdfCount + manualOverrideCount;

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

  return (
    <div className="flex items-center gap-1 shrink-0">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="hidden"
        onChange={handleFolderChange}
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
      />

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer shrink-0 ${
          totalCount > 0
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
            : 'bg-secondary hover:bg-secondary/80 border-border text-foreground'
        }`}
        title="Link a local PDF folder in browser memory for offline proof highlighting (never uploaded)"
      >
        <FolderOpen className="w-3.5 h-3.5 shrink-0" />
        <span>{totalCount > 0 ? 'Local PDFs' : 'Link PDF Folder'}</span>
        {totalCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono font-bold">
            {totalCount}
          </span>
        )}
      </button>

      {totalCount > 0 && (
        <button
          type="button"
          onClick={() => {
            clearAllLocalPdfs();
            showToast('Cleared linked local PDFs from browser memory', 'info');
          }}
          className="p-1.5 rounded-lg bg-secondary hover:bg-destructive/10 text-muted-foreground hover:text-destructive border border-border transition-colors cursor-pointer"
          title="Clear linked local PDFs"
          aria-label="Clear linked local PDFs"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
