'use client';

import * as React from 'react';
import { AlertCircle, Link2, Unlink } from 'lucide-react';
import type { CanonicalRecord } from '@/domain/identification/types';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import type { StudyGroupingDetailDto } from '@/domain/identification/study-grouping';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { StudyGroupingLinkDialog } from './StudyGroupingLinkDialog';

export interface StudyGroupingSectionProps {
  readonly projectId: string;
  readonly record: CanonicalRecord;
  readonly isHumanIncluded: boolean;
  readonly onUpdated?: () => void;
}

export function StudyGroupingSection({
  projectId,
  record,
  isHumanIncluded,
  onUpdated,
}: StudyGroupingSectionProps): React.ReactElement | null {
  const { isReadOnly } = useWorkbenchMode();
  const [detail, setDetail] = React.useState<StudyGroupingDetailDto | null>(null);
  const [loading, setLoading] = React.useState<boolean>(false);
  const [dialogOpen, setDialogOpen] = React.useState<boolean>(false);
  const [busy, setBusy] = React.useState<boolean>(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const loadDetail = React.useCallback(async () => {
    if (!isHumanIncluded) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/study-grouping`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get_study_grouping_detail', recordId: record.id }),
      });
      if (res.ok) {
        const data = (await res.json()) as StudyGroupingDetailDto;
        setDetail(data);
      }
    } catch {
      // silent network catch
    } finally {
      setLoading(false);
    }
  }, [projectId, record.id, isHumanIncluded]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  if (!isHumanIncluded) return null;
  if (isReadOnly && detail && !detail.isCompanion && detail.companionRecords.length === 0) return null;

  const handleUnlink = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/study-grouping`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unlink_companion', recordId: record.id }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Failed to unlink' }));
        setErrorMsg(err.error ?? 'Failed to unlink');
      } else {
        await loadDetail();
        onUpdated?.();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmLink = async (params: {
    companionId: string;
    primaryId: string;
    note: string;
    confirmPilotRemoval: boolean;
  }) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/study-grouping`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'link_companion',
          recordId: params.companionId,
          primaryStudyRecordId: params.primaryId,
          note: params.note,
          confirmRemoveFromPilot: params.confirmPilotRemoval,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Failed to link companion' }));
        setErrorMsg(err.error ?? 'Failed to link companion');
      } else {
        setDialogOpen(false);
        await loadDetail();
        onUpdated?.();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded border border-default p-3 bg-subtle flex flex-col gap-2.5 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold text-primary">
          <Link2 className="w-3.5 h-3.5" />
          <span>Study Grouping (D23)</span>
        </div>
        {detail?.isCompanion && (
          <Badge variant="outline" className="text-xs uppercase tracking-wider">
            Companion Report
          </Badge>
        )}
      </div>

      {detail?.isCompanion && (
        <div className="flex flex-col gap-2">
          <div className="p-2 rounded bg-surface border border-default flex items-start justify-between gap-2">
            <div>
              <span className="text-muted">Companion report of: </span>
              <span className="font-semibold text-primary">
                {detail.primaryRecord?.title ?? detail.record.primaryStudyRecordId}
              </span>
              <div className="text-xs text-muted mt-0.5">
                Excluded from Stage 3 quality appraisal and Stage 4 coding scope.
              </div>
            </div>
            {!isReadOnly && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={handleUnlink}
                className="shrink-0 text-xs gap-1"
              >
                <Unlink className="w-3 h-3" />
                <span>Unlink</span>
              </Button>
            )}
          </div>
          {detail.hasPreExistingStage3Or4Results && (
            <div className="flex items-center gap-1.5 p-2 rounded bg-status-review-bg border border-status-review-border text-status-review-fg text-xs font-medium">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>Has Stage 3/4 results from before it was linked; they are excluded.</span>
            </div>
          )}
        </div>
      )}

      {detail && !detail.isCompanion && detail.companionRecords.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-muted">
            Primary study report with {detail.companionRecords.length} linked companion report(s):
          </span>
          <div className="flex flex-col gap-1">
            {detail.companionRecords.map((comp) => (
              <div key={comp.id} className="p-1.5 rounded bg-surface border border-default flex items-center justify-between">
                <span className="truncate pr-2 font-medium text-primary">{comp.title} ({comp.year ?? '—'})</span>
                <span className="text-muted shrink-0 text-xs">{comp.venue || comp.id}</span>
              </div>
            ))}
          </div>
          {!isReadOnly && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setDialogOpen(true)}
              className="self-start text-xs mt-1"
            >
              + Link another companion
            </Button>
          )}
        </div>
      )}

      {!isReadOnly && detail && !detail.isCompanion && detail.companionRecords.length === 0 && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">
            Included study (standalone). Group with extended/companion publications if applicable.
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={loading || detail.candidatePrimaryRecords.length === 0}
            onClick={() => setDialogOpen(true)}
            className="shrink-0 text-xs"
          >
            Link Companion / Primary
          </Button>
        </div>
      )}

      {errorMsg && (
        <div className="text-destructive text-xs">{errorMsg}</div>
      )}

      {!isReadOnly && (
        <StudyGroupingLinkDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          record={record}
          detail={detail}
          busy={busy}
          errorMsg={errorMsg}
          onConfirmLink={handleConfirmLink}
        />
      )}
    </div>
  );
}
