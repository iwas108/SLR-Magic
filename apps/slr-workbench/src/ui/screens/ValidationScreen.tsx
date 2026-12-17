'use client';

import React from 'react';
import { Badge } from '@/ui/components/Badge';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { workbenchNavigate, useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { ValidationAgreementPanel } from './ValidationAgreementPanel';
import { ValidationSamplesPanel } from './ValidationSamplesPanel';
import { ValidationV1ComparisonPanel } from './ValidationV1ComparisonPanel';
import { ValidationCodingCheckPanel } from './validation/ValidationCodingCheckPanel';
import { ValidationHitlTrackPanel } from './validation/ValidationHitlTrackPanel';
import { ValidationModelVsHumanPanel } from './validation/ValidationModelVsHumanPanel';
import {
  useValidationWorkbench,
  type ValidationTabUi,
} from './validation/useValidationWorkbench';

const TABS: ReadonlyArray<{
  readonly value: ValidationTabUi;
  readonly label: string;
}> = [
  { value: 'AGREEMENT', label: 'Agreement & Benchmark Recall' },
  { value: 'SAMPLES', label: 'Stage 1 Exclusion Audit' },
  { value: 'V1_COMPARISON', label: 'v1 Reference Comparison' },
  { value: 'CODING_CHECK', label: 'Coding Check' },
  { value: 'MODEL_VS_HUMAN', label: 'Model vs Human Decisions' },
  { value: 'HITL_TRACKS', label: 'Track A / B HITL' },
];

export function ValidationScreen(): React.ReactElement {
  const wb = useValidationWorkbench();

  return (
    <AppShell
      activeNavId="validation"
      activeProjectName={wb.activeProject?.name ?? null}
      activeProtocolLabel={
        wb.activeProtocol ? `v${wb.activeProtocol.semver}` : null
      }
      activeProtocolStatus={wb.activeProtocol?.status ?? null}
      onDataRestored={() => void wb.loadAll()}
    >
      <ScreenLayout
        title="Validation"
        description="Benchmark recall evaluation, seeded random exclusion audits, blind reviews, agreement statistics, and v1 reference comparisons."
        badge={
          <Badge variant="outline" className="text-xs">
            Quality Audit
          </Badge>
        }
        filters={[
          <div key="tabs" className="inline-flex rounded border border-default p-0.5 bg-surface text-xs select-none">
            {TABS.map((tab) => {
              const active = wb.activeTab === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => wb.setActiveTab(tab.value)}
                  className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-accent text-accent-contrast font-semibold shadow-xs'
                      : 'text-primary hover:bg-subtle/50'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>,
        ]}
        moreActions={
          useWorkbenchMode().isReadOnly
            ? [
                {
                  label: 'Review Queue',
                  onSelect: () => {
                    workbenchNavigate('/?screen=review');
                  },
                },
              ]
            : [
                {
                  label: 'Screening Runs',
                  onSelect: () => {
                    workbenchNavigate('/?screen=runs');
                  },
                },
                {
                  label: 'Review Queue',
                  onSelect: () => {
                    workbenchNavigate('/?screen=review');
                  },
                },
              ]
        }
      >
        <div className="flex flex-col flex-1 min-h-0 w-full overflow-hidden">
          {wb.error && (
            <div role="alert" className="mx-4 mt-3 px-3 py-2 rounded border border-status-exclude-border bg-status-exclude-bg/20 text-xs text-status-exclude-fg shrink-0">
              {wb.error}
            </div>
          )}
          {wb.workbench ? (
            <div className="flex-1 min-h-0 overflow-hidden">
              {wb.activeTab === 'SAMPLES' && (
                <ValidationSamplesPanel
                  samples={wb.workbench.samples}
                  selectedSample={wb.workbench.selectedSample}
                  items={wb.workbench.selectedSampleItems}
                  auditReport={wb.workbench.exclusionAuditReport}
                  populationCounts={wb.workbench.populationCounts}
                  criteria={wb.activeProtocol?.criteria}
                  busy={wb.busy}
                  onSelectSample={wb.handleSelectSample}
                  onDrawSample={wb.handleDrawSample}
                  onSubmitBlindDecision={wb.handleSubmitBlindDecision}
                  onPromoteFalseNegative={wb.handlePromoteFalseNegative}
                  stage2PilotEligibility={wb.workbench.stage2PilotEligibility}
                  onDrawStage2Pilot={wb.handleDrawStage2Pilot}
                  duplicatePromotionsCount={wb.workbench.duplicatePromotionsCount}
                  stage3_4PilotProgress={wb.workbench.stage3_4PilotProgress}
                />
              )}

              {wb.activeTab === 'AGREEMENT' && (
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Agreement and benchmark recall metrics"
                  className="p-5 overflow-y-auto h-full focus:outline-none focus:ring-1 focus:ring-accent"
                >
                  <ValidationAgreementPanel
                    projectId={wb.activeProject?.id ?? ''}
                    stage3PilotAgreement={wb.workbench.stage3PilotAgreement}
                    benchmarkRecall={wb.workbench.benchmarkRecall}
                    aiVsHumanStage1={wb.workbench.aiVsHumanStage1}
                    aiVsHumanStage2={wb.workbench.aiVsHumanStage2}
                    repeatRunStage1={wb.workbench.repeatRunStage1}
                    repeatRunCriteriaStage1={wb.workbench.repeatRunCriteriaStage1}
                    intraRaterStage1={wb.workbench.intraRaterStage1}
                    repeatRunSeed={wb.workbench.repeatRunSeed}
                  />
                </div>
              )}

              {wb.activeTab === 'V1_COMPARISON' && (
                <ValidationV1ComparisonPanel
                  stage1Report={wb.workbench.v1ComparisonStage1}
                  stage2Report={wb.workbench.v1ComparisonStage2}
                  busy={wb.busy}
                  onClassifyDisagreement={wb.handleClassifyDisagreement}
                />
              )}

              {wb.activeTab === 'CODING_CHECK' && (
                <ValidationCodingCheckPanel
                  projectId={wb.activeProject?.id ?? ''}
                  report={wb.workbench.codingCheckReport}
                  independentCoreCheck={wb.workbench.independentCoreCheck}
                  busy={wb.busy}
                  onRefreshWorkbench={() => void wb.loadAll()}
                  onDrawIndependentCoreSample={wb.handleDrawIndependentCoreSample}
                  onReplaceIneligibleIndependentCoreDraws={wb.handleReplaceIneligibleIndependentCoreDraws}
                  onSupersedeIndependentCoreSample={wb.handleSupersedeIndependentCoreSample}
                />
              )}

              {wb.activeTab === 'MODEL_VS_HUMAN' && (
                <ValidationModelVsHumanPanel
                  projectId={wb.activeProject?.id ?? ''}
                  availableRuns={wb.workbench.availableRuns}
                />
              )}

              {wb.activeTab === 'HITL_TRACKS' && (
                <ValidationHitlTrackPanel
                  projectId={wb.activeProject?.id ?? ''}
                  protocolVersionId={wb.activeProtocol?.id ?? null}
                  onUpdated={() => void wb.loadAll()}
                />
              )}
            </div>
          ) : (
            <div className="p-8 text-center text-sm text-muted">
              Loading validation metrics and audit samples...
            </div>
          )}
        </div>
      </ScreenLayout>
    </AppShell>
  );
}
