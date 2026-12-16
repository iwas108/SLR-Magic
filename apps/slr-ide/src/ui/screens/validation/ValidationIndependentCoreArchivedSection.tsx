'use client';

import React from 'react';
import { Download } from 'lucide-react';
import type { SupersededIndependentCoreSampleSummary } from '@/domain/validation/types';
import { Button } from '@/ui/components/Button';
import { workbenchDownload } from '@/ui/lib/workbench-mode';

export interface ValidationIndependentCoreArchivedSectionProps {
  readonly projectId?: string;
  readonly samples: readonly SupersededIndependentCoreSampleSummary[];
}

export function ValidationIndependentCoreArchivedSection({
  projectId,
  samples,
}: ValidationIndependentCoreArchivedSectionProps): React.ReactElement | null {
  if (samples.length === 0) return null;

  const handleDownload = (sampleId: string, kind: 'detail' | 'summary') => {
    if (!projectId) return;
    void workbenchDownload(
      `/api/projects/${projectId}/validation?independentCoreAgreement=${kind}&sampleId=${encodeURIComponent(sampleId)}`,
      `independent-core-${kind}.csv`
    );
  };

  return (
    <section
      aria-label="Superseded independent core-field samples"
      className="border border-default rounded p-4 bg-subtle/60 flex flex-col gap-3"
      data-testid="superseded-independent-core-section"
    >
      <div>
        <h3 className="text-sm font-semibold text-primary">
          Archived / superseded samples ({samples.length})
        </h3>
        <p className="text-xs text-muted">
          Preserved as an immutable audit trail (draws, blind human codings, and frozen AI/human snapshot at supersession). Excluded from active agreement statistics.
        </p>
      </div>

      <div className="flex flex-col gap-2.5">
        {samples.map((s) => {
          const decisionLabel = s.supersededByDecision ?? 'archived';
          const dateLabel = s.supersededAt ? s.supersededAt.slice(0, 10) : '';
          return (
            <div
              key={s.id}
              className="border border-default rounded p-3 bg-surface flex flex-col gap-2 text-xs"
              data-testid={`superseded-sample-${s.id}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    className="inline-flex items-center px-2 py-0.5 rounded border border-default bg-subtle text-secondary font-semibold"
                    data-testid={`superseded-badge-${s.id}`}
                  >
                    Superseded ({decisionLabel})
                  </span>
                  <span className="font-mono text-primary font-medium select-all">
                    {s.seed}
                  </span>
                  {dateLabel && (
                    <span className="font-mono text-muted">
                      {dateLabel}
                    </span>
                  )}
                </div>

                {projectId && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleDownload(s.id, 'detail')}
                      className="gap-1.5 cursor-pointer text-xs"
                      data-testid={`download-superseded-detail-csv-${s.id}`}
                    >
                      <Download className="h-3.5 w-3.5 text-muted" />
                      Archived agreement (CSV)
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleDownload(s.id, 'summary')}
                      className="gap-1.5 cursor-pointer text-xs"
                      data-testid={`download-superseded-summary-csv-${s.id}`}
                    >
                      <Download className="h-3.5 w-3.5 text-muted" />
                      Archived summary (CSV)
                    </Button>
                  </div>
                )}
              </div>

              {s.supersededReason && (
                <p className="text-secondary leading-relaxed">
                  {s.supersededReason}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3 text-muted font-mono">
                <span>
                  {s.activeCount} active · {s.withdrawnCount} withdrawn (target n={s.targetSize}, pool={s.populationSize})
                </span>
                <span>·</span>
                <span>{s.pairedPapers} frozen AI/human pair(s)</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
