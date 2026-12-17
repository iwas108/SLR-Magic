'use client';

import React from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import { useModelVsHumanPanel } from './useModelVsHumanPanel';

export interface ValidationModelVsHumanPanelProps {
  readonly projectId: string;
  readonly availableRuns?: ReadonlyArray<{
    readonly id: string;
    readonly stage: string;
    readonly modelId: string;
    readonly runKind: string | null;
    readonly createdAt: string;
  }>;
}

export function ValidationModelVsHumanPanel({
  projectId,
  availableRuns = [],
}: ValidationModelVsHumanPanelProps): React.ReactElement {
  const {
    screeningRuns,
    selectedRunId,
    setSelectedRunId,
    report,
    busy,
    error,
    disagreementsOnly,
    setDisagreementsOnly,
    displayedItems,
    handleDownloadCsv,
  } = useModelVsHumanPanel(projectId, availableRuns);

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Model vs Human Decisions"
      className="flex flex-col gap-4 p-4 overflow-y-auto h-full focus:outline-none focus:ring-1 focus:ring-accent"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] pb-3">
        <div className="flex items-center gap-3">
          <label htmlFor="run-select" className="text-xs font-semibold text-[var(--text-primary)]">
            Screening Run:
          </label>
          <select
            id="run-select"
            data-testid="model-vs-human-run-select"
            value={selectedRunId}
            onChange={(e) => setSelectedRunId(e.target.value)}
            className="text-xs py-1 px-2 border rounded border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
          >
            {screeningRuns.length === 0 && <option value="">No screening runs available</option>}
            {screeningRuns.map((r) => (
              <option key={r.id} value={r.id}>
                {r.stage} ({r.modelId}) — {new Date(r.createdAt).toLocaleString()} {r.runKind ? `[${r.runKind}]` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              data-testid="toggle-disagreements-only"
              checked={disagreementsOnly}
              onChange={(e) => setDisagreementsOnly(e.target.checked)}
              className="rounded"
            />
            Show disagreements only
          </label>
          <button
            type="button"
            data-testid="export-model-vs-human-csv"
            onClick={handleDownloadCsv}
            disabled={!report || busy}
            className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2.5`}
          >
            Export comparison (CSV)
          </button>
        </div>
      </div>

      {busy && <div className="text-xs text-[var(--text-secondary)]">Loading report...</div>}
      {error && <div className="text-xs text-[var(--status-error-text)]">Error: {error}</div>}

      {report && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
            <div className="p-4 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <span className="text-[var(--text-secondary)] block">Records in Run</span>
              <span className="text-base font-semibold">{report.totalRecordsInRun}</span>
            </div>
            <div className="p-4 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <span className="text-[var(--text-secondary)] block">With Human Decisions</span>
              <span className="text-base font-semibold">{report.withHumanDecisionCount}</span>
            </div>
            <div className="p-4 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <span className="text-[var(--text-secondary)] block">Without Human Decisions</span>
              <span className="text-base font-semibold">{report.withoutHumanDecisionCount}</span>
            </div>
            <div className="p-4 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <span className="text-[var(--text-secondary)] block">Cut Off (No Model Decision)</span>
              <span className="text-base font-semibold">{report.noModelDecisionCount}</span>
            </div>
            <div className="p-4 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <span className="text-[var(--text-secondary)] block">Disagreements</span>
              <span className="text-base font-semibold text-[var(--status-error-text)]">
                {report.disagreementCount}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded border border-[var(--border-default)] bg-[var(--bg-surface)]">
              <h3 className="text-xs font-semibold mb-2 text-[var(--text-primary)]">
                2×2 Confusion Matrix (Human = Reference, Model = Test)
              </h3>
              <table className="w-full text-xs border-collapse text-center">
                <thead>
                  <tr>
                    <th className="border border-[var(--border-default)] p-1.5 bg-[var(--bg-subtle)]"></th>
                    <th className="border border-[var(--border-default)] p-1.5 bg-[var(--bg-subtle)]">Human INCLUDE</th>
                    <th className="border border-[var(--border-default)] p-1.5 bg-[var(--bg-subtle)]">Human EXCLUDE</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-[var(--border-default)] p-1.5 font-medium bg-[var(--bg-subtle)] text-left">
                      Model INCLUDE
                    </td>
                    <td className="border border-[var(--border-default)] p-1.5 font-semibold text-[var(--status-success-text)]">
                      {report.confusionMatrix.tp} (TP)
                    </td>
                    <td className="border border-[var(--border-default)] p-1.5 text-[var(--status-error-text)]">
                      {report.confusionMatrix.fp} (FP)
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-[var(--border-default)] p-1.5 font-medium bg-[var(--bg-subtle)] text-left">
                      Model EXCLUDE
                    </td>
                    <td className="border border-[var(--border-default)] p-1.5 text-[var(--status-error-text)]">
                      {report.confusionMatrix.fn} (FN)
                    </td>
                    <td className="border border-[var(--border-default)] p-1.5 font-semibold text-[var(--status-success-text)]">
                      {report.confusionMatrix.tn} (TN)
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="p-4 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col justify-center gap-2 text-xs">
              <div className="flex justify-between border-b border-[var(--border-default)] pb-1.5">
                <span className="text-[var(--text-secondary)]">Observed Agreement:</span>
                <span className="font-semibold">{(report.percentAgreement * 100).toFixed(1)}%</span>
              </div>
              <div className="flex justify-between border-b border-[var(--border-default)] pb-1.5">
                <span className="text-[var(--text-secondary)]">Cohen&apos;s &kappa;:</span>
                <span className="font-semibold">
                  {report.cohensKappa !== null ? report.cohensKappa.toFixed(3) : 'n/a'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Primary Code Agreement (Joint Exclusions):</span>
                <span className="font-semibold">
                  {report.primaryCodeAgreementRate !== null
                    ? `${(report.primaryCodeAgreementRate * 100).toFixed(1)}% (${report.matchingPrimaryCodeCount}/${report.jointExclusionsCount})`
                    : 'n/a'}
                </span>
              </div>
            </div>
          </div>

          <div className="border rounded border-[var(--border-default)] overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-default)]">
                <tr>
                  <th className="p-2">Record</th>
                  <th className="p-2">Model Decision</th>
                  <th className="p-2">Model Code</th>
                  <th className="p-2">Human Decision</th>
                  <th className="p-2">Human Code</th>
                  <th className="p-2">Human Protocol</th>
                  <th className="p-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {displayedItems.map((it) => (
                  <tr
                    key={it.recordId}
                    className={
                      it.isDisagreement
                        ? 'bg-[var(--status-error-bg)]/20'
                        : it.isNoModelDecision
                          ? 'bg-[var(--bg-subtle)]/40 text-[var(--text-secondary)]'
                          : undefined
                    }
                  >
                    <td className="p-2">
                      <div className="font-medium text-[var(--text-primary)]">{it.title}</div>
                      <div className="text-xs text-[var(--text-secondary)]">{it.recordId} {it.year ? `(${it.year})` : ''}</div>
                    </td>
                    <td className="p-2 font-medium">
                      {it.modelDecision ?? <span className="text-[var(--text-secondary)] italic">none</span>}
                    </td>
                    <td className="p-2 text-[var(--text-secondary)]">{it.modelPrimaryCode ?? '-'}</td>
                    <td className="p-2 font-medium">
                      {it.humanDecision ?? <span className="text-[var(--text-secondary)] italic">none</span>}
                    </td>
                    <td className="p-2 text-[var(--text-secondary)]">{it.humanPrimaryCode ?? '-'}</td>
                    <td className="p-2 text-[var(--text-secondary)]">{it.humanProtocolVersion ? (it.humanProtocolVersion.startsWith('v') ? it.humanProtocolVersion : `v${it.humanProtocolVersion}`) : '-'}</td>
                    <td className="p-2">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-xs font-medium ${
                          it.status === 'AGREEMENT'
                            ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                            : it.status === 'DISAGREEMENT'
                              ? 'bg-[var(--status-error-bg)] text-[var(--status-error-text)] font-semibold'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {it.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {displayedItems.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-4 text-center text-xs text-[var(--text-secondary)]">
                      No records match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
