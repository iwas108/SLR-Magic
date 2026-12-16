'use client';

import React from 'react';
import { Download } from 'lucide-react';
import type { IndependentCoreCheckState, SamplePoolScope } from '@/domain/validation/types';
import type { CodingCheckReport } from '@/domain/validation/types';
import { Button } from '@/ui/components/Button';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { formatEnumLabel, formatSectionLabel } from '@/ui/lib/enum-labels';
import { workbenchDownload } from '@/ui/lib/workbench-mode';
import { ValidationBlindOverwriteRestorePanel } from './ValidationBlindOverwriteRestorePanel';
import { ValidationIndependentCorePanel } from './ValidationIndependentCorePanel';

export interface ValidationCodingCheckPanelProps {
  readonly projectId?: string;
  readonly report: CodingCheckReport | null;
  readonly independentCoreCheck?: IndependentCoreCheckState | null;
  readonly busy?: boolean;
  readonly onRefreshWorkbench?: () => void;
  readonly onDrawIndependentCoreSample?: (params: {
    seed?: string;
    targetSize?: number;
    excludedRecordIds?: readonly string[];
    excludedQueries?: readonly string[];
    allowRedraw?: boolean;
    poolScope?: SamplePoolScope;
    confirmIncompletePool?: boolean;
  }) => Promise<void>;
  readonly onReplaceIneligibleIndependentCoreDraws?: () => Promise<void>;
  readonly onSupersedeIndependentCoreSample?: (params: {
    decisionId?: string;
    reason: string;
    enablePreDrawLock?: boolean;
  }) => Promise<void>;
}

function getAgreementUnitLabel(fieldType: string): string {
  if (fieldType === 'item_list') return 'per item';
  if (fieldType === 'multi_choice') return 'per code';
  return 'per paper';
}

export function ValidationCodingCheckPanel({
  projectId,
  report,
  independentCoreCheck,
  busy,
  onRefreshWorkbench,
  onDrawIndependentCoreSample,
  onReplaceIneligibleIndependentCoreDraws,
  onSupersedeIndependentCoreSample,
}: ValidationCodingCheckPanelProps): React.ReactElement {
  const handleDownloadCsv = (kind: 'detail' | 'summary') => {
    if (!projectId) return;
    void workbenchDownload(
      `/api/projects/${projectId}/validation?codingAgreement=${kind}`,
      `coding-agreement-${kind}.csv`
    );
  };
  if (!report || report.totalPapers === 0) {
    return (
      <div
        tabIndex={0}
        role="region"
        aria-label="Blind Coding Sample Agreement & Verification"
        className="flex flex-col gap-5 p-5 overflow-y-auto h-full focus:outline-none focus:ring-1 focus:ring-accent"
      >
        <div className="border border-default rounded p-6 bg-surface text-center text-xs text-muted flex flex-col items-center gap-1.5">
          {report?.sampleSeed ? (
            <>
              <div className="flex items-center gap-2">
                <span>Blind coding sample drawn.</span>
                <span className="text-xs text-muted font-mono select-all" data-identifier="coding-sample-seed">
                  Seed: <span className="text-primary font-medium">{report.sampleSeed}</span>
                </span>
              </div>
              <p className="text-xs text-muted">
                Awaiting dual extraction and human coding to evaluate agreement.
              </p>
            </>
          ) : (
            'No blind coding sample yet. Draw a blind coding sample to evaluate dual-extraction agreement.'
          )}
        </div>
        <ValidationIndependentCorePanel
          projectId={projectId}
          check={independentCoreCheck}
          busy={busy}
          onDrawSample={onDrawIndependentCoreSample}
          onReplaceIneligibleDraws={onReplaceIneligibleIndependentCoreDraws}
          onSupersedeSample={onSupersedeIndependentCoreSample}
        />
        <ValidationBlindOverwriteRestorePanel
          projectId={projectId}
          busy={busy}
          onRestored={onRefreshWorkbench}
        />
      </div>
    );
  }

  const paperLabel = report.totalPapers === 1 ? 'paper' : 'papers';

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Blind Coding Sample Agreement & Verification"
      className="flex flex-col gap-5 p-5 overflow-y-auto h-full focus:outline-none focus:ring-1 focus:ring-accent"
    >
      <section className="border border-default rounded p-4 bg-surface flex flex-col gap-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-default pb-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-primary">
                Blind Coding Sample Agreement &amp; Verification
              </h2>
              {report.sampleSeed && (
                <span className="text-xs text-muted font-mono select-all" data-identifier="coding-sample-seed">
                  Seed: <span className="text-primary font-medium">{report.sampleSeed}</span>
                </span>
              )}
            </div>
            <p className="text-xs text-muted">
              Dual-extraction audit comparing blind researcher coding with automated Stage 4 extraction.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-xs text-secondary font-medium">
              <span>
                Field-Instance Agreement {(report.fieldInstanceAgreement * 100).toFixed(1)} % ({report.totalFieldInstances - report.totalCorrections} / {report.totalFieldInstances} field-instances)
              </span>
              <span className="mx-2">&middot;</span>
              <span>{report.totalPapers} {paperLabel} double-coded</span>
              <span className="mx-2">&middot;</span>
              <span className="text-status-review-fg font-semibold">
                {report.percentFieldsCorrected.toFixed(1)} % fields corrected ({report.totalCorrections} / {report.totalFieldInstances} field-instances)
              </span>
            </div>
            {projectId && (
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleDownloadCsv('detail')}
                  className="gap-1.5 cursor-pointer text-xs"
                  data-testid="download-stage4-pilot-agreement-csv"
                >
                  <Download className="h-3.5 w-3.5 text-muted" />
                  Download Stage 4 pilot agreement (CSV)
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleDownloadCsv('summary')}
                  className="gap-1.5 cursor-pointer text-xs"
                  data-testid="download-stage4-pilot-summary-csv"
                >
                  <Download className="h-3.5 w-3.5 text-muted" />
                  Download Stage 4 pilot summary (CSV)
                </Button>
              </div>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-default text-muted select-none">
                <th className="py-2 px-2.5 font-semibold">Codebook Field</th>
                <th className="py-2 px-2.5 font-semibold">Section</th>
                <th className="py-2 px-2.5 font-semibold text-right">Double-Coded n</th>
                <th className="py-2 px-2.5 font-semibold text-right">Papers agreed</th>
                <th className="py-2 px-2.5 font-semibold text-right">Agreement (unit)</th>
                <th className="py-2 px-2.5 font-semibold text-right">Strict (legacy)</th>
                <th className="py-2 px-2.5 font-semibold text-right">Cohen&apos;s &kappa;</th>
                <th className="py-2 px-2.5 font-semibold text-right">Fields Corrected</th>
                <th className="py-2 px-2.5 text-right font-semibold">Audit Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-default">
              {report.items.map((row) => (
                <tr key={row.fieldId} className="hover:bg-subtle/50">
                  <td className="py-2 px-2.5">
                    <div className="flex flex-col">
                      <span className="font-medium text-primary">{row.fieldLabel}</span>
                      <span data-identifier="true" className="font-mono text-xs text-muted">{row.fieldId}</span>
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-secondary">
                    {formatSectionLabel(row.section)}
                  </td>
                  <td className="py-2 px-2.5 text-right text-secondary">
                    {row.doubleCodedCount}
                  </td>
                  <td className="py-2 px-2.5 text-right font-medium text-secondary">
                    {row.agreedCount} / {row.doubleCodedCount}
                  </td>
                  <td className="py-2 px-2.5 text-right font-medium text-primary">
                    <div className="flex flex-col items-end">
                      <span>{(row.agreementRate * 100).toFixed(1)} %</span>
                      <span className="text-xs text-muted font-normal">
                        {getAgreementUnitLabel(row.fieldType)}
                      </span>
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-right text-muted">
                    {row.strictAgreementRate !== undefined ? (
                      <div className="flex flex-col items-end">
                        <span>{(row.strictAgreementRate * 100).toFixed(1)} %</span>
                        <span className="text-xs font-normal">
                          {row.strictAgreedCount ?? row.agreedCount}/{row.doubleCodedCount} papers
                        </span>
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2 px-2.5 text-right text-secondary">
                    {row.cohensKappa !== null ? row.cohensKappa.toFixed(2) : 'n/a'}
                  </td>
                  <td className="py-2 px-2.5 text-right">
                    {row.correctionsCount > 0 ? (
                      <span className="text-status-review-fg font-medium">
                        {row.correctionsCount} corrected
                      </span>
                    ) : (
                      <span className="text-muted">0</span>
                    )}
                  </td>
                  <td className="py-2 px-2.5 text-right">
                    <StatusBadge
                      status={row.status === 'VERIFIED' ? 'include' : 'needs_review'}
                      label={formatEnumLabel(row.status)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ValidationIndependentCorePanel
        projectId={projectId}
        check={independentCoreCheck}
        busy={busy}
        onDrawSample={onDrawIndependentCoreSample}
        onReplaceIneligibleDraws={onReplaceIneligibleIndependentCoreDraws}
        onSupersedeSample={onSupersedeIndependentCoreSample}
      />

      <ValidationBlindOverwriteRestorePanel
        projectId={projectId}
        busy={busy}
        onRestored={onRefreshWorkbench}
      />

      <section className="border border-default rounded p-4 bg-surface text-xs text-muted space-y-1.5 shadow-xs">
        <h3 className="font-semibold text-primary uppercase text-xs tracking-wider">
          Methods Protocol &amp; Quality Criterion
        </h3>
        <p className="leading-relaxed">
          A seeded random sample of Stage 4 coded records is drawn for blind human re-extraction. Discrepancies are reviewed by the primary researcher, and any required codebook amendments or prompt repairs are proposed through the protocol versioning workflow.
        </p>
      </section>
    </div>
  );
}
