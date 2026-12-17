'use client';

import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { useTrackBPanel } from './useTrackBPanel';

interface Props {
  readonly projectId: string;
  readonly protocolVersionId: string | null;
  readonly onUpdated?: () => void;
}

export function ValidationTrackBPanel({
  projectId,
  protocolVersionId,
  onUpdated,
}: Props): React.ReactElement {
  const {
    stage, setStage,
    reviewerId, setReviewerId,
    paperId, setPaperId,
    decision, setDecision,
    rationale, setRationale,
    runGroupId, setRunGroupId,
    signOffNote, setSignOffNote,
    busy, status, error, provenance, revealedGating,
    refreshCohort,
    postTrackB,
  } = useTrackBPanel(projectId, protocolVersionId, onUpdated);

  return (
    <Card className="p-5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Track B — Single-Human Calibration, Adjudication &amp; Supervised Sign-Off</h3>
          <p className="text-muted">Blind human calibration gates AI reveal; unanimous peer-model cohorts require explicit human sign-off.</p>
        </div>
        <Badge variant="outline">H = 1 + K &ge; 2 Models</Badge>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Track B Stage"
          value={stage}
          onChange={(e) => setStage(e.target.value as '1' | '2' | '3' | '4')}
          className="h-7 px-2 rounded border border-default bg-surface"
        >
          <option value="1">Stage 1</option>
          <option value="2">Stage 2</option>
          <option value="3">Stage 3</option>
          <option value="4">Stage 4</option>
        </select>
        <input
          aria-label="Track B Reviewer ID"
          value={reviewerId}
          onChange={(e) => setReviewerId(e.target.value)}
          placeholder="lead-researcher"
          className="h-7 w-36 px-2 rounded border border-default bg-surface font-mono"
        />
        <Button size="sm" variant="outline" disabled={busy || !protocolVersionId} onClick={() => void refreshCohort()}>
          Refresh Authoritative Provenance
        </Button>
      </div>

      {provenance && (
        <div className="flex flex-wrap gap-2 font-mono">
          <Badge variant="outline">Included: {provenance.totalIncluded}</Badge>
          <Badge variant="outline">HUMAN_VERIFIED: {provenance.humanVerifiedCount}</Badge>
          <Badge variant="outline">SUPERVISED_UNANIMOUS: {provenance.humanSupervisedUnanimousCount}</Badge>
          <Badge variant="outline">PENDING: {provenance.pendingCount}</Badge>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-default">
        <div className="space-y-2">
          <div className="font-medium">Blind Calibration &amp; Paper Adjudication</div>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Paper ID"
              value={paperId}
              onChange={(e) => setPaperId(e.target.value)}
              placeholder="Paper ID"
              className="h-7 w-40 px-2 rounded border border-default bg-surface font-mono"
            />
            <select
              aria-label="Decision"
              value={decision}
              onChange={(e) => setDecision(e.target.value as 'INCLUDE' | 'EXCLUDE')}
              className="h-7 px-2 rounded border border-default bg-surface"
            >
              <option value="INCLUDE">INCLUDE</option>
              <option value="EXCLUDE">EXCLUDE</option>
            </select>
          </div>
          <input
            aria-label="Rationale"
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            placeholder="Decision rationale (required)"
            className="h-7 w-full px-2 rounded border border-default bg-surface"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || !paperId.trim() || !rationale.trim()}
              onClick={() =>
                void postTrackB(
                  { action: 'calibrate', paperId: paperId.trim(), reviewerId, decision, rationale },
                  `Recorded blind calibration for ${paperId.trim()}.`,
                )
              }
            >
              Submit Blind Calibration
            </Button>
            <Button
              size="sm"
              disabled={busy || !paperId.trim() || !rationale.trim()}
              onClick={() =>
                void postTrackB(
                  { action: 'adjudicate', paperId: paperId.trim(), reviewerId, decision, rationale },
                  `Adjudicated HUMAN_VERIFIED decision for ${paperId.trim()}.`,
                )
              }
            >
              Adjudicate Paper
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="font-medium">Reveal &amp; Supervised Sample Sign-Off</div>
          <input
            aria-label="Run Group ID"
            value={runGroupId}
            onChange={(e) => setRunGroupId(e.target.value)}
            placeholder="Consistency runGroupId"
            className="h-7 w-full px-2 rounded border border-default bg-surface font-mono"
          />
          <input
            aria-label="Sign-off note"
            value={signOffNote}
            onChange={(e) => setSignOffNote(e.target.value)}
            placeholder="Supervised sample sign-off rationale"
            className="h-7 w-full px-2 rounded border border-default bg-surface"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !runGroupId.trim() || !paperId.trim()}
              onClick={() =>
                void postTrackB(
                  {
                    action: 'reveal_proposals',
                    runGroupId: runGroupId.trim(),
                    reviewerId,
                    calibrationPaperIds: paperId.split(/[\s,]+/).filter(Boolean),
                  },
                  'Calibration gate passed; AI proposals revealed.',
                )
              }
            >
              Reveal AI Proposals
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || !runGroupId.trim() || !signOffNote.trim()}
              onClick={() =>
                void postTrackB(
                  {
                    action: 'sign_off_supervised',
                    runGroupId: runGroupId.trim(),
                    mode: 'SUPERVISED_SAMPLE_SIGN_OFF',
                    auditedSampleIds: paperId.split(/[\s,]+/).filter(Boolean),
                    reviewerId,
                    signOffNote,
                    cohortPaperIds: paperId.split(/[\s,]+/).filter(Boolean),
                  },
                  'Stamped HUMAN_SUPERVISED_UNANIMOUS cohort sign-off.',
                )
              }
            >
              Sign Off Supervised Sample
            </Button>
          </div>
        </div>
      </div>

      {revealedGating && (
        <div className="p-3 rounded border border-default bg-subtle space-y-2">
          <div className="flex flex-wrap items-center gap-2 font-mono">
            <span className="font-sans font-semibold text-primary">Revealed Gating:</span>
            <Badge variant="outline">Mandatory Adjudication: {revealedGating.mandatoryAdjudicationIds.length}</Badge>
            <Badge variant="outline">Eligible Unanimous: {revealedGating.eligibleUnanimousIds.length}</Badge>
            <Badge variant="outline">Insufficient Models: {revealedGating.insufficientModelsIds.length}</Badge>
          </div>
          {revealedGating.mandatoryAdjudicationIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted">Adjudicate:</span>
              {revealedGating.mandatoryAdjudicationIds.map((pid) => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => setPaperId(pid)}
                  className="px-2 py-0.5 rounded border border-default bg-surface hover:bg-subtle font-mono cursor-pointer"
                >
                  {pid}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {status && <p className="text-emerald-600 dark:text-emerald-400">{status}</p>}
      {error && <p className="text-rose-600 dark:text-rose-400">{error}</p>}
    </Card>
  );
}
