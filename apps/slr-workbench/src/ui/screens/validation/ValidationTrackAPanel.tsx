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
  const t = useTrackAPanel(projectId, protocolVersionId, onUpdated);

  return (
    <Card className="p-5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Track A — Multi-Human Blinded Review (`apps/inter-rater`)</h3>
          <p className="text-muted">Export blinded `.slr-review` v2.0 bundles (compressed or with internal PDFs), compute IRR, or strip PDFs for publication.</p>
        </div>
        <Badge variant="outline">H &ge; 2 Humans</Badge>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Track A Stage"
          value={t.stage}
          onChange={(e) => t.setStage(e.target.value as '1' | '2' | '3' | '4')}
          className="h-7 px-2 rounded border border-default bg-surface"
        >
          <option value="1">Stage 1 (T&amp;A)</option>
          <option value="2">Stage 2 (Eligibility)</option>
          <option value="3">Stage 3 (QA)</option>
          <option value="4">Stage 4 (Codebook)</option>
        </select>
        <input
          aria-label="Reviewer slot ID"
          value={t.reviewerSlotId}
          onChange={(e) => t.setReviewerSlotId(e.target.value)}
          placeholder="rev-alice, rev-bob"
          title="Enter one slot ID or comma-separated slots for batch export"
          className="h-7 w-36 px-2 rounded border border-default bg-surface font-mono"
        />
        {t.samplePools.length > 0 && (
          <select
            aria-label="Sample pool"
            value={t.selectedSampleId}
            onChange={(e) => t.setSelectedSampleId(e.target.value)}
            className="h-7 px-2 rounded border border-default bg-surface max-w-60"
          >
            <option value="">All records / manual IDs</option>
            {t.samplePools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.stage} · {s.sampleType} (n={s.targetSize})
              </option>
            ))}
          </select>
        )}
        <input
          aria-label="Optional paper IDs"
          value={t.paperIdsInput}
          onChange={(e) => t.setPaperIdsInput(e.target.value)}
          placeholder="Paper IDs (blank = pool/all)"
          className="h-7 w-48 px-2 rounded border border-default bg-surface font-mono"
        />
        <label className="flex items-center gap-1 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={t.compress}
            disabled={t.embedPdfs}
            onChange={(e) => t.setCompress(e.target.checked)}
          />
          <span>Compress</span>
        </label>
        <label className="flex items-center gap-1 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={t.embedPdfs}
            onChange={(e) => t.setEmbedPdfs(e.target.checked)}
          />
          <span>Embed PDFs (Internal Only)</span>
        </label>
        <Button size="sm" disabled={t.busy || !protocolVersionId || Boolean(t.estimate?.exceedsHardCap)} onClick={() => void t.handleExportBlinded()}>
          Export Blinded .slr-review
        </Button>
      </div>

      {t.embedPdfs && (
        <div className="p-2.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Internal sharing only:</strong> Embedded PDFs must be stripped before public or supplementary publication.
          </span>
          {t.estimate && (
            <span className="font-mono font-semibold">
              {t.estimate.pdfCount}/{t.estimate.recordCount} PDFs · {(t.estimate.totalPdfBytes / (1024 * 1024)).toFixed(1)} MB
              {t.estimate.exceedsHardCap ? ' (exceeds 1.5 GB browser cap)' : ''}
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <label className="inline-flex items-center px-3 py-1.5 rounded border border-default cursor-pointer hover:bg-subtle">
          Compute Track A IRR (2+ .slr-review files)
          <input
            type="file"
            multiple
            accept=".json,.slr-review,.gz,.zip"
            className="hidden"
            onChange={(e) => {
              const files = e.target.files;
              void t.handleComputeIrr(files);
              e.currentTarget.value = '';
            }}
          />
        </label>
        <label className="inline-flex items-center px-3 py-1.5 rounded border border-default cursor-pointer hover:bg-subtle">
          Import Signed Consensus (.slr-review-consensus)
          <input
            type="file"
            accept=".json,.slr-review-consensus,.gz,.zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              void t.handleImportConsensus(file);
              e.currentTarget.value = '';
            }}
          />
        </label>
        <label className="inline-flex items-center px-3 py-1.5 rounded border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 cursor-pointer hover:bg-emerald-500/10">
          Strip PDFs for Publication (.slr-review)
          <input
            type="file"
            accept=".slr-review,.slr-viewer,.slr-archive,.json,.gz,.zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              void t.handleStripPdfsForPublication(file);
              e.currentTarget.value = '';
            }}
          />
        </label>
      </div>

      {t.irr && (
        <div className="flex flex-wrap items-center gap-2 pt-1 font-mono">
          <Badge variant="outline">Agreement: {(t.irr.percentAgreement * 100).toFixed(1)}%</Badge>
          <Badge variant="outline">Cohen&apos;s &kappa;: {t.irr.cohensKappa ?? 'n/a'}</Badge>
          <Badge variant="outline">Fleiss&apos; &kappa;: {t.irr.fleissKappa ?? 'n/a'}</Badge>
          <Badge variant="outline">Krippendorff&apos;s &alpha;: {t.irr.krippendorffAlpha ?? 'n/a'}</Badge>
          <Badge variant="outline">Disagreements: {t.irr.disagreementPaperIds.length}</Badge>
          <Button size="sm" variant="outline" onClick={t.handleExportIrrCsv} className="h-6 px-2 text-xs font-sans">
            Export IRR CSV
          </Button>
        </div>
      )}

      {t.status && <p className="text-emerald-600 dark:text-emerald-400">{t.status}</p>}
      {t.error && <p className="text-rose-600 dark:text-rose-400">{t.error}</p>}
    </Card>
  );
}
