'use client';

import * as React from 'react';
import type { CanonicalRecord } from '@/domain/identification/types';
import { Button } from '@/ui/components/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/components/Dialog';
import type { StudyGroupingDetailDto } from '@/domain/identification/study-grouping';

export interface StudyGroupingLinkDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly record: CanonicalRecord;
  readonly detail: StudyGroupingDetailDto | null;
  readonly busy: boolean;
  readonly errorMsg?: string | null;
  readonly onConfirmLink: (params: {
    companionId: string;
    primaryId: string;
    note: string;
    confirmPilotRemoval: boolean;
  }) => Promise<void>;
}

export function StudyGroupingLinkDialog({
  open,
  onOpenChange,
  record,
  detail,
  busy,
  errorMsg,
  onConfirmLink,
}: StudyGroupingLinkDialogProps): React.ReactElement {
  const [selectedCandidateId, setSelectedCandidateId] = React.useState<string>('');
  const [primaryChoice, setPrimaryChoice] = React.useState<'current' | 'candidate'>('candidate');
  const [note, setNote] = React.useState<string>('');
  const [confirmPilotRemoval, setConfirmPilotRemoval] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (!open) {
      setSelectedCandidateId('');
      setNote('');
      setConfirmPilotRemoval(false);
      return;
    }
    setPrimaryChoice((detail?.companionRecords?.length ?? 0) > 0 ? 'current' : 'candidate');
    const hasCandidate = detail?.candidatePrimaryRecords?.some((c) => c.id === selectedCandidateId);
    if (!hasCandidate && detail?.candidatePrimaryRecords && detail.candidatePrimaryRecords.length > 0) {
      setSelectedCandidateId(detail.candidatePrimaryRecords[0]!.id);
    }
  }, [open, detail, selectedCandidateId]);

  const selectedCandidate = detail?.candidatePrimaryRecords.find((c) => c.id === selectedCandidateId);
  const companionCandidateIsInPilot =
    primaryChoice === 'candidate'
      ? Boolean(detail?.isInPilotSample)
      : Boolean(selectedCandidateId && detail?.candidatePilotSampleIds?.includes(selectedCandidateId));
  const companionCandidateIsLocked = companionCandidateIsInPilot ? Boolean(detail?.isPilotLocked) : false;

  const handleSubmit = async () => {
    if (!selectedCandidateId || !note.trim()) return;
    const companionId = primaryChoice === 'candidate' ? record.id : selectedCandidateId;
    const primaryId = primaryChoice === 'candidate' ? selectedCandidateId : record.id;
    await onConfirmLink({ companionId, primaryId, note: note.trim(), confirmPilotRemoval });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl text-xs">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">Link Companion &amp; Primary Report</DialogTitle>
          <DialogDescription className="text-xs text-muted">
            Select which report is the primary study and which is the companion.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 py-2">
          <div>
            <label htmlFor="grouping-candidate-select" className="block text-muted font-medium mb-1">
              Select other included study to pair with:
            </label>
            <select
              id="grouping-candidate-select"
              aria-label="Select other included study to pair with"
              value={selectedCandidateId}
              onChange={(e) => setSelectedCandidateId(e.target.value)}
              className="w-full p-1.5 rounded border border-default bg-surface text-primary text-xs"
            >
              {detail?.candidatePrimaryRecords.map((cand) => (
                <option key={cand.id} value={cand.id}>
                  {cand.title} ({cand.year ?? '—'})
                </option>
              ))}
            </select>
          </div>

          {selectedCandidate && (
            <div className="grid grid-cols-2 gap-3 p-3 rounded border border-default bg-surface">
              <div className="flex flex-col gap-1 border-r border-default pr-3">
                <div className="font-semibold text-primary">Current Record</div>
                <div className="font-medium text-xs break-words">{record.title}</div>
                <div className="text-muted text-xs">Year: {record.year ?? '—'} | Venue: {record.venue || '—'}</div>
                <div className="text-muted text-xs">DOI: {record.doi || '—'}</div>
                <div className="text-muted text-xs truncate">Authors: {record.authors || '—'}</div>
              </div>
              <div className="flex flex-col gap-1 pl-1">
                <div className="font-semibold text-primary">Paired Record</div>
                <div className="font-medium text-xs break-words">{selectedCandidate.title}</div>
                <div className="text-muted text-xs">Year: {selectedCandidate.year ?? '—'} | Venue: {selectedCandidate.venue || '—'}</div>
                <div className="text-muted text-xs">DOI: {selectedCandidate.doi || '—'}</div>
                <div className="text-muted text-xs truncate">Authors: {selectedCandidate.authors || '—'}</div>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <span className="font-medium text-primary">Choose the Primary Study Report:</span>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="primaryChoice"
                checked={primaryChoice === 'candidate'}
                onChange={() => setPrimaryChoice('candidate')}
              />
              <span>The paired record is the primary study (Current record becomes companion)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="primaryChoice"
                checked={primaryChoice === 'current'}
                onChange={() => setPrimaryChoice('current')}
              />
              <span>The current record is the primary study (Paired record becomes companion)</span>
            </label>
          </div>

          {companionCandidateIsInPilot && (
            <div className="p-2.5 rounded border border-status-review-border bg-status-review-bg text-status-review-fg text-xs font-medium">
              {companionCandidateIsLocked ? (
                <div>Cannot link: record belongs to a locked Stage 3/4 pilot sample.</div>
              ) : (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmPilotRemoval}
                    onChange={(e) => setConfirmPilotRemoval(e.target.checked)}
                  />
                  <span>Confirm: this record will be removed from the active Stage 3 &amp; 4 pilot sample.</span>
                </label>
              )}
            </div>
          )}

          <div>
            <label htmlFor="grouping-link-note" className="block text-muted font-medium mb-1">
              Rationale Note <span className="text-destructive">*</span>:
            </label>
            <textarea
              id="grouping-link-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Extended journal version with complete methodology and full dataset"
              className="w-full p-2 rounded border border-default bg-surface text-primary text-xs resize-none"
            />
          </div>
          {errorMsg && (
            <div role="alert" className="p-2 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs">
              {errorMsg}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={
              busy ||
              !note.trim() ||
              (companionCandidateIsInPilot && companionCandidateIsLocked) ||
              (companionCandidateIsInPilot && !confirmPilotRemoval)
            }
            onClick={handleSubmit}
          >
            Confirm Study Link
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
