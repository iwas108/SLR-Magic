import React from 'react';

export function ExportSessionModal({
  isOpen,
  isExportingV2,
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
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            className="px-3 py-1.5 border border-border rounded-md text-xs font-medium cursor-pointer"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-semibold cursor-pointer"
            onClick={onConfirm}
          >
            Export Bundle
          </button>
        </div>
      </div>
    </div>
  );
}
