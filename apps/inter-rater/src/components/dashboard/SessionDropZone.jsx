import React from 'react';
import { GitMerge, Upload } from 'lucide-react';

export function SessionDropZone({
  hasSessions,
  isDragging,
  isUploading,
  uploadError,
  onClearError,
  onDragOver,
  onDragLeave,
  onDrop,
  onBrowseClick,
  onNavigateConsensus,
}) {
  if (!hasSessions) {
    return (
      <div
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`relative border-2 border-dashed rounded-xl p-8 md:p-10 mb-6 text-center transition-all duration-200 ${
          isDragging
            ? 'border-primary bg-primary/5'
            : 'border-border bg-card hover:border-primary/60'
        }`}
      >
        <div className="max-w-lg mx-auto flex flex-col items-center">
          <h3 className="text-base font-bold text-foreground mb-1.5">
            {isDragging ? 'Drop your .slr-review file here' : 'Import Blinded .slr-review v2.0 Bundle'}
          </h3>
          <p className="text-xs text-muted-foreground mb-5 max-w-md leading-relaxed">
            Drag &amp; drop a <code className="bg-muted px-1.5 py-0.5 rounded font-mono text-xs">.slr-review</code> bundle exported from SLR Workbench, or browse from your computer.
          </p>

          {uploadError && (
            <div className="w-full mb-4 p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-lg text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center justify-between gap-3">
              <span>{uploadError}</span>
              <button
                type="button"
                onClick={onClearError}
                className="text-rose-500 font-bold text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onBrowseClick}
              disabled={isUploading}
              className="px-4 py-2 bg-primary hover:opacity-90 text-primary-foreground font-semibold text-xs rounded-md transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {isUploading ? 'Validating Bundle...' : 'Browse .slr-review File'}
            </button>
            <button
              type="button"
              onClick={onNavigateConsensus}
              className="px-4 py-2 bg-secondary hover:bg-secondary/80 text-foreground font-semibold text-xs rounded-md border border-border transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <GitMerge className="w-3.5 h-3.5 text-primary" />
              Open Consensus &amp; IRR Merge
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-5 space-y-2">
      {uploadError && (
        <div className="w-full p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-lg text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center justify-between gap-3">
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClearError();
            }}
            className="text-rose-500 font-bold text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}
      <div
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onClick={onBrowseClick}
        className={`px-4 py-3 rounded-lg border border-dashed cursor-pointer transition-all flex flex-col sm:flex-row items-center justify-between gap-2.5 ${
          isDragging
            ? 'border-primary bg-primary/5'
            : 'border-border bg-card hover:border-primary/60'
        }`}
      >
        <div>
          <span className="text-[13px] font-semibold text-foreground">
            {isDragging ? 'Drop file to import...' : 'Quick Import Blinded Bundle (.slr-review)'}
          </span>
          <p className="text-xs text-muted-foreground">
            Drag &amp; drop a Stage 1–4 .slr-review v2.0 file here or click to browse.
          </p>
        </div>
        <span className="px-3 py-1 bg-primary/10 text-primary text-xs font-semibold rounded-md shrink-0">
          Select .slr-review File
        </span>
      </div>
    </div>
  );
}
