'use client';

import React from 'react';
import type {
  BenchmarkRecallReport,
  BinaryAgreementReport,
  RepeatRunCriterionStat,
} from '@/domain/validation/types';
import { BenchmarkRecallSection } from './BenchmarkRecallSection';
import { ValidationStage3PilotAgreementSection } from './validation/ValidationStage3PilotAgreementSection';
import type {
  Stage3BandAgreementItem,
  Stage3ItemAgreementItem,
  Stage3RecordAgreementDetail,
} from '@/domain/screening/stage3-agreement';

function formatPct(val: number): string {
  return `${(val * 100).toFixed(1)}%`;
}

function renderAgreementRow(
  label: string,
  report: BinaryAgreementReport,
  seed?: string | null,
  disagreementReviewHref?: string
): React.ReactElement {
  const { matrix } = report;
  const disagreements = matrix.fp + matrix.fn;
  return (
    <tr key={label} className="border-t border-default hover:bg-subtle/50">
      <td className="px-3 py-2 font-medium text-primary">
        <div>{label}</div>
        {seed && (
          <span className="text-xs font-mono text-muted select-all mt-0.5 block" data-identifier="repeat-run-seed">
            Seed: <span className="text-primary font-medium">{seed}</span>
          </span>
        )}
        {disagreementReviewHref && disagreements > 0 && (
          <a
            href={disagreementReviewHref}
            data-testid="repeat-disagreement-link"
            className="text-xs text-accent underline hover:opacity-80 mt-0.5 inline-block"
          >
            Review {disagreements} disagreement{disagreements === 1 ? '' : 's'}
          </a>
        )}
      </td>
      <td className="px-3 py-2 text-right text-secondary">{matrix.total}</td>
      <td className="px-3 py-2 text-right text-secondary">
        {matrix.tp} / {matrix.fp} / {matrix.tn} / {matrix.fn}
      </td>
      <td className="px-3 py-2 text-right text-primary font-medium">
        {formatPct(report.percentAgreement)} [
        {formatPct(report.percentAgreementCi95.lower)},{' '}
        {formatPct(report.percentAgreementCi95.upper)}]
      </td>
      <td className="px-3 py-2 text-right text-secondary">
        {report.cohensKappa !== null
          ? report.cohensKappaCi95
            ? `${report.cohensKappa.toFixed(2)} [${report.cohensKappaCi95.lower.toFixed(2)}, ${report.cohensKappaCi95.upper.toFixed(2)}]`
            : report.cohensKappa.toFixed(2)
          : 'n/a'}
      </td>
      <td className="px-3 py-2 text-right text-secondary">
        {report.pabak.toFixed(2)}
      </td>
      <td className="px-3 py-2 text-right text-secondary">
        {report.gwetsAc1 !== null ? report.gwetsAc1.toFixed(2) : 'n/a'}
      </td>
      <td className="px-3 py-2 text-right text-secondary">
        {formatPct(report.sensitivityRecall)}
      </td>
      <td className="px-3 py-2 text-right text-secondary">
        {formatPct(report.precisionPpv)}
      </td>
      <td className="px-3 py-2 text-right text-secondary">
        {report.f1Score.toFixed(2)}
      </td>
    </tr>
  );
}

export function ValidationAgreementPanel(props: {
  readonly projectId?: string;
  readonly benchmarkRecall: BenchmarkRecallReport;
  readonly aiVsHumanStage1: BinaryAgreementReport;
  readonly aiVsHumanStage2: BinaryAgreementReport;
  readonly repeatRunStage1: BinaryAgreementReport;
  readonly repeatRunCriteriaStage1?: readonly RepeatRunCriterionStat[];
  readonly intraRaterStage1: BinaryAgreementReport;
  readonly repeatRunSeed?: string | null;
  readonly stage3PilotAgreement?: {
    readonly items: readonly Stage3ItemAgreementItem[];
    readonly bandItem: Stage3BandAgreementItem;
    readonly recordDetails: readonly Stage3RecordAgreementDetail[];
  } | null;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-6">
      <BenchmarkRecallSection benchmarkRecall={props.benchmarkRecall} />

      {/* Agreement statistics summary */}
      <section className="border border-default rounded p-4 bg-surface flex flex-col gap-3 shadow-xs">
        <div className="border-b border-default pb-2">
          <h2 className="text-base font-semibold text-primary">
            Inter-Rater, Repeat-Run &amp; Intra-Rater Agreement Summary
          </h2>
          <p className="text-xs text-muted">
            Evaluation of inter-coder and repeat-run agreement matrices across screening stages.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-default text-muted select-none">
                <th className="py-2 px-2.5 font-semibold">Comparison</th>
                <th className="py-2 px-2.5 text-right font-semibold">Paired n</th>
                <th className="py-2 px-2.5 text-right font-semibold">TP / FP / TN / FN</th>
                <th className="py-2 px-2.5 text-right font-semibold">% Agreement [95% CI]</th>
                <th className="py-2 px-2.5 text-right font-semibold">Cohen&apos;s &kappa; [95% CI]</th>
                <th className="py-2 px-2.5 text-right font-semibold">PABAK</th>
                <th className="py-2 px-2.5 text-right font-semibold">Gwet&apos;s AC1</th>
                <th className="py-2 px-2.5 text-right font-semibold">Recall</th>
                <th className="py-2 px-2.5 text-right font-semibold">Precision</th>
                <th className="py-2 px-2.5 text-right font-semibold">F1</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-default">
              {renderAgreementRow(
                'Stage 1: AI vs Human',
                props.aiVsHumanStage1
              )}
              {renderAgreementRow(
                'Stage 2: AI vs Human',
                props.aiVsHumanStage2
              )}
              {renderAgreementRow(
                'Stage 1: Repeat-Run (Run 1 vs Latest)',
                props.repeatRunStage1,
                props.repeatRunSeed,
                '/?screen=review&stage=STAGE_1&filter=REPEAT_DISAGREEMENT'
              )}
              {renderAgreementRow(
                'Stage 1: Intra-Rater (Pass 1 vs Pass 2)',
                props.intraRaterStage1
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Repeat-Run Per-Criterion Agreement (EC-1, EC-2, EC-3) */}
      {props.repeatRunCriteriaStage1 && props.repeatRunCriteriaStage1.length > 0 && (
        <section className="border border-default rounded p-4 bg-surface flex flex-col gap-3 shadow-xs">
          <div className="border-b border-default pb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-primary">
                  Repeat-Run Per-Criterion Agreement (Stage 1)
                </h2>
                {props.repeatRunSeed && (
                  <span className="text-xs text-muted font-mono select-all">
                    Seed: <span className="text-primary font-medium">{props.repeatRunSeed}</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-muted">
                Reliability of individual Stage 1 exclusion criteria (EC-1, EC-2, EC-3) across repeat runs.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-default text-muted select-none">
                  <th className="py-2 px-2.5 font-semibold">Criterion</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Paired n</th>
                  <th className="py-2 px-2.5 text-right font-semibold">TP / FP / TN / FN</th>
                  <th className="py-2 px-2.5 text-right font-semibold">% Agreement [95% CI]</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Cohen&apos;s &kappa; [95% CI]</th>
                  <th className="py-2 px-2.5 text-right font-semibold">PABAK</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Gwet&apos;s AC1</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-default">
                {props.repeatRunCriteriaStage1.map((item) => (
                  <tr key={item.criterion} className="hover:bg-subtle/50">
                    <td className="px-3 py-2 font-medium text-primary font-mono">{item.criterion}</td>
                    <td className="px-3 py-2 text-right text-secondary">{item.agreement.matrix.total}</td>
                    <td className="px-3 py-2 text-right text-secondary">
                      {item.agreement.matrix.tp} / {item.agreement.matrix.fp} / {item.agreement.matrix.tn} / {item.agreement.matrix.fn}
                    </td>
                    <td className="px-3 py-2 text-right text-primary font-medium">
                      {formatPct(item.agreement.percentAgreement)} [
                      {formatPct(item.agreement.percentAgreementCi95.lower)},{' '}
                      {formatPct(item.agreement.percentAgreementCi95.upper)}]
                    </td>
                    <td className="px-3 py-2 text-right text-secondary font-mono">
                      {item.agreement.cohensKappa !== null
                        ? item.agreement.cohensKappaCi95
                          ? `${item.agreement.cohensKappa.toFixed(2)} [${item.agreement.cohensKappaCi95.lower.toFixed(2)}, ${item.agreement.cohensKappaCi95.upper.toFixed(2)}]`
                          : item.agreement.cohensKappa.toFixed(2)
                        : 'n/a'}
                    </td>
                    <td className="px-3 py-2 text-right text-secondary font-mono">
                      {item.agreement.pabak.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-right text-secondary font-mono">
                      {item.agreement.gwetsAc1 !== null ? item.agreement.gwetsAc1.toFixed(2) : 'n/a'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {props.projectId && (
        <ValidationStage3PilotAgreementSection
          projectId={props.projectId}
          agreement={props.stage3PilotAgreement}
        />
      )}
    </div>
  );
}
