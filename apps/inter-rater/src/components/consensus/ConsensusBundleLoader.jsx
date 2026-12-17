import React from 'react';
import { Upload, ShieldCheck, AlertTriangle, X } from 'lucide-react';

export function ConsensusBundleLoader({ loadedFiles, activeError, onFilesAdded, onRemoveFile }) {
  return (
    <div className="bg-card border border-border rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[13px] font-semibold">1. Load Reviewer Bundles ({loadedFiles.length} loaded)</h3>
          <p className="text-xs text-muted-foreground">
            All files must share the same project, protocol version, and stage, with distinct reviewer slots.
          </p>
        </div>
        <label className="px-3 py-1.5 bg-primary hover:opacity-90 text-primary-foreground rounded-md text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
          <Upload className="w-3.5 h-3.5" />
          Add Reviewer .slr-review Files
          <input
            type="file"
            multiple
            accept=".slr-review,.json,.gz,.zip,application/json,application/zip"
            className="hidden"
            onChange={(e) => onFilesAdded(e.target.files)}
          />
        </label>
      </div>

      {loadedFiles.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {loadedFiles.map((entry, idx) => (
            <div
              key={`${entry.name}_${idx}`}
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-secondary border border-border text-xs"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span className="font-mono font-semibold">{entry.bundle?.reviewerSlotId || 'unknown'}</span>
              <span className="text-muted-foreground truncate max-w-[180px]">{entry.name}</span>
              <button
                type="button"
                onClick={() => onRemoveFile(idx)}
                className="text-muted-foreground hover:text-rose-500 cursor-pointer"
                title="Remove"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {activeError && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{activeError}</span>
        </div>
      )}
    </div>
  );
}
