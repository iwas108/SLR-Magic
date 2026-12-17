'use client';

import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { useTrackAPanel } from './useTrackAPanel';

interface Props {
  readonly projectId: string;
  readonly protocolVersionId: string | null;
  readonly onUpdated?: () => void;
}

export function ValidationTrackAPanel({
  projectId,
  protocolVersionId,
  onUpdated,
}: Props): React.ReactElement {
  const {
    stage, setStage,
    reviewerSlotId, setReviewerSlotId,
    paperIdsInput, setPaperIdsInput,
    busy, status, error, irr,
    handleExportBlinded,
    handleComputeIrr,
    handleImportConsensus,
  } = useTrackAPanel(projectId, protocolVersionId, onUpdated);

  return (
    <Card className="p-5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Track A — Multi-Human Blinded Review (`apps/inter-rater`)</h3>
          <p className="text-muted">Export blinded `.slr-review` v2.0 bundles, compute multi-human IRR, and import signed consensus.</p>
        </div>
        <Badge variant="outline">H &ge; 2 Humans</Badge>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Track A Stage"
          value={stage}
          onChange={(e) => setStage(e.target.value as '1' | '2' | '3' | '4')}
          className="h-7 px-2 rounded border border-default bg-surface"
        >
          <option value="1">Stage 1 (T&amp;A)</option>
          <option value="2">Stage 2 (Eligibility)</option>
          <option value="3">Stage 3 (QA)</option>
          <option value="4">Stage 4 (Codebook)</option>
        </select>
        <input
          aria-label="Reviewer slot ID"
          value={reviewerSlotId}
          onChange={(e) => setReviewerSlotId(e.target.value)}
          placeholder="rev-alice"
          className="h-7 w-32 px-2 rounded border border-default bg-surface font-mono"
        />
        <input
          aria-label="Optional paper IDs"
          value={paperIdsInput}
          onChange={(e) => setPaperIdsInput(e.target.value)}
          placeholder="Paper IDs (blank = all)"
          className="h-7 w-56 px-2 rounded border border-default bg-surface font-mono"
        />
        <Button size="sm" disabled={busy || !protocolVersionId} onClick={() => void handleExportBlinded()}>
          Export Blinded .slr-review
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <label className="inline-flex items-center px-3 py-1.5 rounded border border-default cursor-pointer hover:bg-subtle">
          Compute Track A IRR (2+ .slr-review files)
          <input
            type="file"
            multiple
            accept=".json,.slr-review"
            className="hidden"
            onChange={(e) => void handleComputeIrr(e.target.files)}
          />
        </label>
        <label className="inline-flex items-center px-3 py-1.5 rounded border border-default cursor-pointer hover:bg-subtle">
          Import Signed Consensus (.slr-review-consensus)
          <input
            type="file"
            accept=".json,.slr-review-consensus"
            className="hidden"
            onChange={(e) => void handleImportConsensus(e.target.files?.[0] ?? null)}
          />
        </label>
      </div>

      {irr && (
        <div className="flex flex-wrap gap-2 pt-1 font-mono">
          <Badge variant="outline">Agreement: {(irr.percentAgreement * 100).toFixed(1)}%</Badge>
          <Badge variant="outline">Cohen&apos;s &kappa;: {irr.cohensKappa ?? 'n/a'}</Badge>
          <Badge variant="outline">Fleiss&apos; &kappa;: {irr.fleissKappa ?? 'n/a'}</Badge>
          <Badge variant="outline">Krippendorff&apos;s &alpha;: {irr.krippendorffAlpha ?? 'n/a'}</Badge>
          <Badge variant="outline">Disagreements: {irr.disagreementPaperIds.length}</Badge>
        </div>
      )}

      {status && <p className="text-emerald-600 dark:text-emerald-400">{status}</p>}
      {error && <p className="text-rose-600 dark:text-rose-400">{error}</p>}
    </Card>
  );
}
