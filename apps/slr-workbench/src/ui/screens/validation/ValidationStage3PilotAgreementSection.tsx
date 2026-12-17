'use client';

import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { workbenchDownload } from '@/ui/lib/workbench-mode';
import type {
  Stage3BandAgreementItem,
  Stage3ItemAgreementItem,
  Stage3RecordAgreementDetail,
} from '@/domain/screening/stage3-agreement';

export interface ValidationStage3PilotAgreementSectionProps {
  readonly projectId: string;
  readonly agreement?: {
    readonly items: readonly Stage3ItemAgreementItem[];
    readonly bandItem: Stage3BandAgreementItem;
    readonly recordDetails: readonly Stage3RecordAgreementDetail[];
    readonly protocolSemver?: string;
    readonly runIds?: readonly string[];
    readonly unblindedRecordsCount?: number;
  } | null;
}

export function ValidationStage3PilotAgreementSection({
  projectId,
  agreement,
}: ValidationStage3PilotAgreementSectionProps): React.ReactElement {
  const [showDetails, setShowDetails] = useState(false);

  const handleExportCsv = () => {
    void workbenchDownload(
      `/api/projects/${projectId}/screening/stage3-agreement?format=csv`,
      'stage3-pilot-agreement.csv'
    );
  };

  if (!agreement || agreement.items.length === 0 || agreement.items.every((it) => it.n === 0)) {
    return (
      <div className="border border-default rounded p-4 bg-surface text-xs text-muted" data-testid="stage3-pilot-no-blind-scores">
        No blind human scores yet. Review pilot records to calculate inter-rater agreement.
      </div>
    );
  }

  const { items, bandItem, recordDetails } = agreement;

  return (
    <div className="border border-default rounded p-4 bg-surface flex flex-col gap-3 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-primary">Stage 3 Pilot Quality Appraisal Agreement</h3>
          <p className="text-muted mt-0.5">
            Linear-weighted Cohen&apos;s &kappa; and raw percent agreement on QA items and quality band.
            {agreement.protocolSemver && <span className="font-medium text-primary"> · Protocol: v{agreement.protocolSemver}</span>}
            {agreement.runIds && agreement.runIds.length > 0 && <span className="text-secondary font-mono"> · Run: {agreement.runIds.join(', ')}</span>}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={handleExportCsv}
          className="gap-1.5 cursor-pointer text-xs"
        >
          <Download className="h-3.5 w-3.5 text-muted" />
          Export CSV
        </Button>
      </div>

      {agreement.unblindedRecordsCount !== undefined && agreement.unblindedRecordsCount > 0 && (
        <div className="p-2.5 rounded bg-status-review-bg text-status-review-fg border border-status-review-border text-xs flex items-center justify-between">
          <span>{agreement.unblindedRecordsCount} pilot record(s) without a blind human score.</span>
          <span className="text-2xs text-muted">Excluded from agreement</span>
        </div>
      )}

      <div className="overflow-x-auto border border-default rounded">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-subtle text-muted border-b border-default text-2xs uppercase tracking-wider font-semibold">
              <th className="py-2 px-3">Item</th>
              <th className="py-2 px-3 text-right">N</th>
              <th className="py-2 px-3 text-right">% Agreement</th>
              <th className="py-2 px-3 text-right">Weighted &kappa;</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-default/50 font-mono">
            {items.map((it) => (
              <tr key={it.item} className="hover:bg-subtle/30">
                <td className="py-1.5 px-3 font-sans font-medium text-primary">{it.item.toUpperCase()}</td>
                <td className="py-1.5 px-3 text-right text-secondary">{it.n}</td>
                <td className="py-1.5 px-3 text-right text-primary">{it.percentAgreement.toFixed(1)}%</td>
                <td className="py-1.5 px-3 text-right text-secondary">
                  {typeof it.weightedKappa === 'number' ? it.weightedKappa.toFixed(4) : it.weightedKappa}
                </td>
              </tr>
            ))}
            <tr className="bg-subtle/50 font-semibold border-t-2 border-default">
              <td className="py-1.5 px-3 font-sans text-primary">QA Band</td>
              <td className="py-1.5 px-3 text-right text-secondary">{bandItem.n}</td>
              <td className="py-1.5 px-3 text-right text-primary">{bandItem.percentAgreement.toFixed(1)}%</td>
              <td className="py-1.5 px-3 text-right text-secondary">
                {typeof bandItem.kappa === 'number' ? bandItem.kappa.toFixed(4) : bandItem.kappa}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {recordDetails.length > 0 && (
        <div className="flex flex-col gap-2 mt-1">
          <div className="flex items-center justify-between">
            <span className="font-medium text-primary">
              Record-Level Paired Scores ({recordDetails.length} evaluations)
            </span>
            <button
              type="button"
              onClick={() => setShowDetails(!showDetails)}
              className="text-xs text-accent underline hover:opacity-80 cursor-pointer"
            >
              {showDetails ? 'Hide details' : 'Show details'}
            </button>
          </div>

          {showDetails && (
            <div className="max-h-60 overflow-y-auto border border-default rounded">
              <table className="w-full text-left border-collapse font-mono text-2xs">
                <thead>
                  <tr className="bg-subtle text-muted border-b border-default font-sans text-2xs font-semibold">
                    <th className="py-1.5 px-3">Record ID</th>
                    <th className="py-1.5 px-3">Item</th>
                    <th className="py-1.5 px-3 text-right">Human</th>
                    <th className="py-1.5 px-3 text-right">Model</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-default/30">
                  {recordDetails.map((d, idx) => (
                    <tr key={`${d.recordId}-${d.item}-${idx}`} className="hover:bg-subtle/30">
                      <td className="py-1 px-3 text-muted">{d.recordId}</td>
                      <td className="py-1 px-3 text-primary">{d.item}</td>
                      <td className="py-1 px-3 text-right text-primary font-semibold">{d.humanScore}</td>
                      <td className="py-1 px-3 text-right text-secondary">{d.modelScore}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
