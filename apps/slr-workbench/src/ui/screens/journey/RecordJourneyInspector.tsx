'use client';

import React, { useEffect } from 'react';
import { ArrowUpRight, Download, FileSearch } from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { useWorkbenchMode, workbenchDownload, WorkbenchLink } from '@/ui/lib/workbench-mode';
import { formatJourneyDisplayText, stepStatusClass, type RecordJourneyDetailDto } from './journey-types';
import { shortStageLabel, stageAnchorId } from './journey-ui-helpers';
import { JourneyStageProofCards } from './JourneyStageProofCards';

interface RecordJourneyInspectorProps {
  readonly detail: RecordJourneyDetailDto | null;
  readonly loading: boolean;
  readonly detailError?: string | null;
  readonly focusStage?: 'stage3' | 'stage4' | null;
  readonly activeProjectId?: string | null;
  readonly activeProtocolId?: string;
  readonly onSelectRecord?: (recordId: string) => void;
}

function buildReviewHref(detail: RecordJourneyDetailDto): string {
  const hasStage3Queue = Boolean(detail.stage3 && detail.stage3.status !== 'COMPANION_D23');
  const stage = hasStage3Queue ? 'STAGE_3' : detail.stage2 ? 'STAGE_2' : 'STAGE_1';
  const hasDecision = stage === 'STAGE_3' ? hasStage3Queue : stage === 'STAGE_2' ? Boolean(detail.stage2) : Boolean(detail.stage1);
  const filter = hasDecision ? 'ALL_SCREENED' : 'UNSCREENED';
  return `/?screen=review&stage=${stage}&filter=${filter}&record=${encodeURIComponent(detail.recordId)}`;
}

export function RecordJourneyInspector({
  detail,
  loading,
  detailError = null,
  focusStage = null,
  activeProjectId = null,
  activeProtocolId = '',
  onSelectRecord,
}: RecordJourneyInspectorProps): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  useEffect(() => {
    if (!detail || !focusStage || typeof document === 'undefined') return;
    const el = document.getElementById(`journey-proof-${focusStage}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [detail, focusStage]);

  if (!detail) {
    return (
      <div
        className="h-full flex flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted bg-canvas/35"
        data-testid="record-journey-inspector-empty"
      >
        <FileSearch className="h-6 w-6 text-muted" aria-hidden="true" />
        <p className="max-w-sm">
          {loading
            ? 'Loading record journey proof...'
            : detailError
              ? detailError
              : 'Select any record on the left to inspect its Stage 0–4 data, decisions, quotes, and provenance.'}
        </p>
      </div>
    );
  }

  const jumpToStage = (stage: RecordJourneyDetailDto['steps'][number]['stage']) => {
    if (typeof document === 'undefined') return;
    document.getElementById(stageAnchorId(stage))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div
      data-testid="record-journey-inspector"
      className="flex flex-col h-full min-h-0 overflow-hidden bg-surface"
    >
      <div className="shrink-0 px-4 py-3 border-b border-default bg-surface flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-[15px] leading-snug text-primary line-clamp-2" title={detail.title}>
              {detail.title}
            </h3>
            <div className="text-xs text-muted flex flex-wrap items-center gap-1.5 mt-1">
              <span>{detail.authors || 'Unknown authors'}</span>
              <span>·</span>
              <span className="tabular-nums">{detail.year ?? 'n.d.'}</span>
              {detail.venue && (
                <>
                  <span>·</span>
                  <span className="truncate max-w-[260px]" title={detail.venue}>{detail.venue}</span>
                </>
              )}
              <span>·</span>
              <span data-identifier="true" className="font-mono text-xs px-1.5 py-0.5 rounded bg-subtle border border-default">
                {detail.shortId}
              </span>
              {detail.doi && (
                <span data-identifier="true" className="font-mono text-xs px-1.5 py-0.5 rounded bg-subtle border border-default">
                  {detail.doi}
                </span>
              )}
              {detail.isBenchmark && <Badge variant="review" className="text-xs px-1.5 py-0">Benchmark</Badge>}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
            <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs gap-1">
              <WorkbenchLink href={buildReviewHref(detail)}>
                <span>Review</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </WorkbenchLink>
            </Button>
            {!isReadOnly && (
              <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs gap-1">
                <WorkbenchLink href={`/?screen=fulltexts&record=${encodeURIComponent(detail.recordId)}`}>
                  <span>Full Texts</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </WorkbenchLink>
              </Button>
            )}
            {(detail.stage4.status === 'CODED' || detail.stage4.status === 'PENDING' || detail.stage4.status === 'WITHHELD_D38') && (
              <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs gap-1">
                <WorkbenchLink href={`/?screen=coding&record=${encodeURIComponent(detail.recordId)}`}>
                  <span>Open in Coding</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </WorkbenchLink>
              </Button>
            )}
            {detail.stage4.status === 'CODED' && (
              <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs gap-1">
                <WorkbenchLink href={`/?screen=anatomy&record=${encodeURIComponent(detail.recordId)}`}>
                  <span>3D &amp; Visual Studio</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </WorkbenchLink>
              </Button>
            )}
            {activeProjectId && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs gap-1"
                  data-testid="journey-dossier-md"
                  onClick={() => {
                    const qs = new URLSearchParams({ view: 'dossier', recordId: detail.recordId, format: 'md' });
                    if (activeProtocolId) qs.set('protocolVersionId', activeProtocolId);
                    void workbenchDownload(`/api/projects/${activeProjectId}/journey?${qs.toString()}`, `record-dossier-${detail.shortId}.md`);
                  }}
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  <span>Dossier MD</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs gap-1"
                  data-testid="journey-dossier-json"
                  onClick={() => {
                    const qs = new URLSearchParams({ view: 'dossier', recordId: detail.recordId, format: 'json' });
                    if (activeProtocolId) qs.set('protocolVersionId', activeProtocolId);
                    void workbenchDownload(`/api/projects/${activeProjectId}/journey?${qs.toString()}`, `record-dossier-${detail.shortId}.json`);
                  }}
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  <span>Dossier JSON</span>
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pt-0.5" aria-label="Jump to stage">
          {detail.steps.map((s) => (
            <button
              key={s.stage}
              type="button"
              onClick={() => jumpToStage(s.stage)}
              title={`${s.stage}: ${formatJourneyDisplayText(s.summary)} (click to jump)`}
              className={`px-2 py-0.5 rounded border text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer transition-opacity hover:opacity-90 ${stepStatusClass(s.status)} ${
                s.status === 'SKIPPED' ? 'opacity-55' : ''
              }`}
            >
              <span data-identifier="true" className="font-mono font-semibold">{shortStageLabel(s.stage)}</span>
              <span className="truncate max-w-[140px]">{formatJourneyDisplayText(s.summary)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className={`flex-1 min-h-0 overflow-y-auto px-4 py-3.5 text-sm bg-canvas/35 ${loading ? 'opacity-60 transition-opacity' : ''}`}>
        <JourneyStageProofCards detail={detail} focusStage={focusStage} onSelectRecord={onSelectRecord} />
      </div>
    </div>
  );
}
