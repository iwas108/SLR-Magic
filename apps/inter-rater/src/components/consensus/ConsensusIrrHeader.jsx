import React from 'react';
import { getStageMeta } from '../../lib/slrReviewV2';

function interpretKappaBand(kappa) {
  if (kappa === null || kappa === undefined) return 'N/A';
  if (kappa < 0) return 'Poor';
  if (kappa <= 0.2) return 'Slight';
  if (kappa <= 0.4) return 'Fair';
  if (kappa <= 0.6) return 'Moderate';
  if (kappa <= 0.8) return 'Substantial';
  return 'Almost Perfect';
}

export function ConsensusIrrHeader({ workspace }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
      <div className="bg-card border border-border rounded-lg p-4.5">
        <span className="text-xs font-semibold uppercase text-muted-foreground">Stage &amp; Raters</span>
        <div className="text-sm font-bold mt-1">{getStageMeta(workspace.stage).shortLabel}</div>
        <div className="text-xs font-mono text-muted-foreground truncate">
          {workspace.reviewerIds.join(', ')}
        </div>
      </div>

      <div className="bg-card border border-border rounded-lg p-4.5">
        <span className="text-xs font-semibold uppercase text-muted-foreground">Agreement</span>
        <div className="text-lg font-bold mt-1">{(workspace.percentAgreement * 100).toFixed(1)}%</div>
        <div className="text-xs text-muted-foreground">
          {workspace.unanimousPaperIds.length} unanimous / {workspace.disagreementPaperIds.length} diffs
        </div>
      </div>

      <div className="bg-card border border-border rounded-lg p-4.5">
        <span className="text-xs font-semibold uppercase text-muted-foreground">Cohen&apos;s &kappa;</span>
        <div className="text-lg font-bold mt-1 font-mono">
          {workspace.cohensKappa !== null ? workspace.cohensKappa.toFixed(3) : 'N/A'}
        </div>
        <div className="text-xs text-muted-foreground">{interpretKappaBand(workspace.cohensKappa)}</div>
      </div>

      <div className="bg-card border border-border rounded-lg p-4.5">
        <span className="text-xs font-semibold uppercase text-muted-foreground">Fleiss&apos; &kappa;</span>
        <div className="text-lg font-bold mt-1 font-mono">
          {workspace.fleissKappa !== null ? workspace.fleissKappa.toFixed(3) : 'N/A'}
        </div>
        <div className="text-xs text-muted-foreground">{interpretKappaBand(workspace.fleissKappa)}</div>
      </div>

      <div className="bg-card border border-border rounded-lg p-4.5">
        <span className="text-xs font-semibold uppercase text-muted-foreground">Krippendorff&apos;s &alpha;</span>
        <div className="text-lg font-bold mt-1 font-mono">
          {workspace.krippendorffAlpha !== null ? workspace.krippendorffAlpha.toFixed(3) : 'N/A'}
        </div>
        <div className="text-xs text-muted-foreground">Nominal alpha</div>
      </div>
    </div>
  );
}
