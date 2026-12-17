import React from 'react';

export function ExportSessionModal({
  isOpen,
  isExportingV2,
  hasEmbeddedPdfs = false,
  stripPdfsOnExport = true,
  onStripPdfsChange,
  compressOnExport = true,
  onCompressChange,
  reviewerNameInput,
  onReviewerNameChange,
  onClose,
  onConfirm,
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-card rounded-xl border border-border max-w-md w-full p-5 shadow-2xl space-y-3.5">
        <h3 className="text-sm font-bold text-foreground">
          {isExportingV2 ? 'Export Completed .slr-review v2.0 Bundle' : 'Confirm Reviewer Identity'}
        </h3>
        <p className="text-xs text-muted-foreground">
          {isExportingV2
            ? 'Confirm the reviewer slot ID stamped into the exported SHA-256 .slr-review bundle.'
            : 'Enter your reviewer short name. An anonymity suffix will be appended.'}
        </p>
        <div>
          <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">
            {isExportingV2 ? 'Reviewer Slot ID' : 'Reviewer Short Name'}
          </label>
          <input
            type="text"
            placeholder="e.g. reviewer-A"
            className="w-full px-3 py-1.5 border border-border bg-background rounded-md text-[13px] outline-none"
            value={reviewerNameInput}
            onChange={(e) => onReviewerNameChange(e.target.value)}
            autoFocus
          />
        </div>

        {isExportingV2 && (
          <div className="space-y-2 pt-1 text-xs">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={compressOnExport}
                onChange={(e) => onCompressChange?.(e.target.checked)}
              />
              <span>Compress output (.slr-review gzip/ZIP)</span>
            </label>
            {hasEmbeddedPdfs && (
              <label className="flex items-start gap-2 cursor-pointer select-none p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={stripPdfsOnExport}
                  onChange={(e) => onStripPdfsChange?.(e.target.checked)}
                />
                <span>
                  <strong>Strip embedded PDFs (Publication-safe &amp; lean)</strong>
                  <span className="block text-[11px] opacity-90">
                    Uncheck only if re-sharing internally with PDFs attached.
                  </span>
                </span>
              </label>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            className="px-3 py-1.5 border border-border rounded-md text-xs font-medium cursor-pointer"
            onClick={onClose}
          >
            Cancel
          </button>
          {isExportingV2 && hasEmbeddedPdfs && !stripPdfsOnExport && (
            <button
              type="button"
              className="px-3 py-1.5 border border-emerald-500/50 text-emerald-700 dark:text-emerald-300 rounded-md text-xs font-semibold cursor-pointer"
              onClick={() => onConfirm(true)}
            >
              Publication Copy (No PDFs)
            </button>
          )}
          <button
            type="button"
            className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-semibold cursor-pointer"
            onClick={() => onConfirm()}
          >
            Export Bundle
          </button>
        </div>
      </div>
    </div>
  );
}
