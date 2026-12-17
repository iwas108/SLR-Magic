'use client';

import React from 'react';
import type { ReportsValidationSummary } from '@/domain/reporting/validation-summary';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { themeTokens } from '@/ui/theme/tokens';

export interface ValidationSummaryPanelProps {
  readonly summary: ReportsValidationSummary | null;
  readonly busy?: boolean;
}

function fmtPct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function fmtKappa(k: number | null): string {
  return k !== null ? k.toFixed(3) : '—';
}

export function ValidationSummaryPanel({
  summary,
  busy = false,
}: ValidationSummaryPanelProps): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  return (
    <div data-testid="reports-validation-summary" className={themeTokens.classes.surfaceCard}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-3 mb-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Validation &amp; Checks Summary
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Read-only summary of benchmark recall, screening agreement, exclusion audits, Stage 4 consistency, D38 core check, and D23 companion links.
          </p>
        </div>
        {!isReadOnly && (
          <a
            href="/?screen=validation"
            className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2.5`}
          >
            Open Validation
          </a>
        )}
      </div>

      {busy && !summary ? (
        <div className="text-xs text-[var(--text-secondary)] animate-pulse py-4">
          Loading validation summary...
        </div>
      ) : !summary ? (
        <div className="text-xs text-[var(--text-secondary)] italic py-2">
          Validation summary unavailable.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* 1. Benchmark recall & Stage 1/2 agreement */}
          <div className="p-3 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] space-y-1.5">
            <h3 className="font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Screening Agreement &amp; Benchmark Recall
            </h3>
            {summary.benchmarkRecall ? (
              <div className="flex justify-between gap-2" data-testid="validation-summary-benchmark-recall">
                <span>Stage 1 benchmark recall:</span>
                <span className="font-medium text-right">
                  {summary.benchmarkRecall.stage1Included}/{summary.benchmarkRecall.totalBenchmarks} ({fmtPct(summary.benchmarkRecall.stage1Recall)}; {summary.benchmarkRecall.ciMethod}: {fmtPct(summary.benchmarkRecall.stage1RecallCi95.lower)}–{fmtPct(summary.benchmarkRecall.stage1RecallCi95.upper)})
                  {summary.benchmarkRecall.nonDatabaseTarget > 0
                    ? ` · ${summary.benchmarkRecall.databaseRecalled}/${summary.benchmarkRecall.databaseTotal} database + ${summary.benchmarkRecall.citationChasingRecovered}/${summary.benchmarkRecall.nonDatabaseTarget} citation chasing`
                    : ''}
                </span>
              </div>
            ) : (
              <div className="text-[var(--text-secondary)] italic">No benchmark records tagged.</div>
            )}

            {summary.stage1Agreement.repeatRun && (
              <div className="flex justify-between gap-2">
                <span>Stage 1 repeat-run (n = {summary.stage1Agreement.repeatRun.n}):</span>
                <span className="font-medium text-right">
                  {fmtPct(summary.stage1Agreement.repeatRun.percentAgreement)} ({summary.stage1Agreement.repeatRun.ciMethod}: {fmtPct(summary.stage1Agreement.repeatRun.percentAgreementCi95.lower)}–{fmtPct(summary.stage1Agreement.repeatRun.percentAgreementCi95.upper)})
                  {summary.stage1Agreement.repeatRun.cohensKappa !== null
                    ? ` · κ = ${summary.stage1Agreement.repeatRun.cohensKappa.toFixed(3)}${summary.stage1Agreement.repeatRun.cohensKappaCi95 ? ` (${summary.stage1Agreement.repeatRun.kappaCiMethod}: ${summary.stage1Agreement.repeatRun.cohensKappaCi95.lower.toFixed(3)}–${summary.stage1Agreement.repeatRun.cohensKappaCi95.upper.toFixed(3)})` : ''}`
                    : ''}
                </span>
              </div>
            )}

            {summary.stage1Agreement.aiVsHuman && (
              <div className="flex justify-between gap-2">
                <span>Stage 1 AI vs human (n = {summary.stage1Agreement.aiVsHuman.n}):</span>
                <span className="font-medium text-right">
                  {fmtPct(summary.stage1Agreement.aiVsHuman.percentAgreement)} ({summary.stage1Agreement.aiVsHuman.ciMethod}: {fmtPct(summary.stage1Agreement.aiVsHuman.percentAgreementCi95.lower)}–{fmtPct(summary.stage1Agreement.aiVsHuman.percentAgreementCi95.upper)})
                  {summary.stage1Agreement.aiVsHuman.cohensKappa !== null ? ` · κ = ${summary.stage1Agreement.aiVsHuman.cohensKappa.toFixed(3)}` : ''}
                </span>
              </div>
            )}

            {summary.stage2Agreement.aiVsHuman && (
              <div className="flex justify-between gap-2">
                <span>Stage 2 AI vs human (n = {summary.stage2Agreement.aiVsHuman.n}):</span>
                <span className="font-medium text-right">
                  {fmtPct(summary.stage2Agreement.aiVsHuman.percentAgreement)} ({summary.stage2Agreement.aiVsHuman.ciMethod}: {fmtPct(summary.stage2Agreement.aiVsHuman.percentAgreementCi95.lower)}–{fmtPct(summary.stage2Agreement.aiVsHuman.percentAgreementCi95.upper)})
                  {summary.stage2Agreement.aiVsHuman.cohensKappa !== null ? ` · κ = ${summary.stage2Agreement.aiVsHuman.cohensKappa.toFixed(3)}` : ''}
                </span>
              </div>
            )}

            {summary.stage2Agreement.v1Pilot && (
              <div className="flex justify-between gap-2">
                <span>Stage 2 v1 pilot concordance (n = {summary.stage2Agreement.v1Pilot.n}):</span>
                <span className="font-medium text-right">
                  {fmtPct(summary.stage2Agreement.v1Pilot.percentAgreement)} ({summary.stage2Agreement.v1Pilot.disagreementsCount} disagreements)
                </span>
              </div>
            )}
            {summary.stage2Agreement.repilot && (
              <>
                {summary.stage2Agreement.repilot.atTheTime.n > 0 && (
                  <div className="flex justify-between gap-2" data-testid="validation-summary-s2-repilot-at-time">
                    <span>
                      Stage 2 re-pilot (v{summary.stage2Agreement.repilot.protocolVersion}, at the time ≤{' '}
                      {summary.stage2Agreement.repilot.adjudicationCutoffDateLocal}):
                    </span>
                    <span className="font-medium text-right">
                      {summary.stage2Agreement.repilot.atTheTime.agreementCount}/
                      {summary.stage2Agreement.repilot.atTheTime.n} (
                      {fmtPct(summary.stage2Agreement.repilot.atTheTime.percentAgreement)}; κ ={' '}
                      {fmtKappa(summary.stage2Agreement.repilot.atTheTime.cohensKappa)})
                    </span>
                  </div>
                )}
                {summary.stage2Agreement.repilot.againstFinal.n > 0 && (
                  <div className="flex justify-between gap-2" data-testid="validation-summary-s2-repilot-final">
                    <span>
                      Stage 2 re-pilot (v{summary.stage2Agreement.repilot.protocolVersion}, against final):
                    </span>
                    <span className="font-medium text-right">
                      {summary.stage2Agreement.repilot.againstFinal.agreementCount}/
                      {summary.stage2Agreement.repilot.againstFinal.n} (
                      {fmtPct(summary.stage2Agreement.repilot.againstFinal.percentAgreement)}; κ ={' '}
                      {fmtKappa(summary.stage2Agreement.repilot.againstFinal.cohensKappa)})
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* 2. Exclusion audit, Stage 4 pilot, D38 & D23 */}
          <div className="p-3 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] space-y-1.5">
            <h3 className="font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Audits, Stage 4 Checks &amp; Study Grouping
            </h3>

            {summary.stage1ExclusionAudit ? (
              <div className="flex justify-between gap-2" data-testid="validation-summary-s1-audit">
                <span>Stage 1 exclusion audit ({summary.stage1ExclusionAudit.completedCount}/{summary.stage1ExclusionAudit.targetSize}):</span>
                <span className="font-medium text-right">
                  k = {summary.stage1ExclusionAudit.falseNegativeCount} FN ({fmtPct(summary.stage1ExclusionAudit.estimatedFnRate)}; {summary.stage1ExclusionAudit.fnCiMethod}: {fmtPct(summary.stage1ExclusionAudit.estimatedFnRateCi95.lower)}–{fmtPct(summary.stage1ExclusionAudit.estimatedFnRateCi95.upper)}; {summary.stage1ExclusionAudit.upperBoundMethod}: {fmtPct(summary.stage1ExclusionAudit.exactUpper95)})
                </span>
              </div>
            ) : (
              <div className="flex justify-between gap-2 text-[var(--text-secondary)]">
                <span>Stage 1 exclusion audit:</span>
                <span>Not drawn</span>
              </div>
            )}

            {summary.stage4Pilot ? (
              <div className="flex justify-between gap-2" data-testid="validation-summary-stage4-pilot">
                <span>Stage 4 pilot ({summary.stage4Pilot.label}, n = {summary.stage4Pilot.totalPapers}):</span>
                <span className="font-medium text-right">
                  {summary.stage4Pilot.agreedFieldInstances}/{summary.stage4Pilot.totalFieldInstances} field-instances ({fmtPct(summary.stage4Pilot.fieldInstanceAgreement)} · {summary.stage4Pilot.percentFieldsCorrected.toFixed(1)}% corrected)
                </span>
              </div>
            ) : (
              <div className="flex justify-between gap-2 text-[var(--text-secondary)]">
                <span>Stage 4 pilot (AI-assisted consistency, not κ):</span>
                <span>Pending</span>
              </div>
            )}

            {summary.d38IndependentCore && (
              <div className="space-y-0.5" data-testid="validation-summary-d38">
                <div className="flex justify-between gap-2">
                  <span>D38 independent core check:</span>
                  <span className="font-medium text-right">
                    {summary.d38IndependentCore.status === 'COMPLETE'
                      ? `${summary.d38IndependentCore.atomicAgreedCount}/${summary.d38IndependentCore.atomicTotalChecks} (${fmtPct(summary.d38IndependentCore.atomicAgreementRate ?? 0)}) across ${summary.d38IndependentCore.pairedPapers} papers · R/M/N pooled: ${summary.d38IndependentCore.rmnPooledAgreed}/${summary.d38IndependentCore.rmnPooledTotal}`
                      : summary.d38IndependentCore.status === 'BLIND_LOCKED'
                        ? `Blind-locked (${summary.d38IndependentCore.totalSamplePapers} active papers)`
                        : summary.d38IndependentCore.status === 'PENDING_PAIRING'
                          ? `Pending pairing (${summary.d38IndependentCore.pairedPapers}/${summary.d38IndependentCore.totalSamplePapers})`
                          : 'Not drawn'}
                  </span>
                </div>
                {summary.d38IndependentCore.supersededExcludedNote && (
                  <div className="text-[11px] text-[var(--text-secondary)] text-right">
                    {summary.d38IndependentCore.supersededExcludedNote}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-between gap-2 pt-1 border-t border-[var(--border-default)]" data-testid="validation-summary-d23">
              <span>D23 companion links:</span>
              <span className="font-medium text-right font-mono">
                {summary.d23CompanionLinks.count === 0
                  ? '0'
                  : `${summary.d23CompanionLinks.count}: ${summary.d23CompanionLinks.links
                      .map((l) => `${l.companionShortId} → ${l.primaryShortId}`)
                      .join(', ')}`}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
