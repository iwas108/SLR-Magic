'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { extractStageCriteriaCodes } from '@/domain/screening/effective-status';
import type { ExclusionCode, ScreeningDecision } from '@/domain/screening/types';
import type { ExclusionAuditReport, SampleRecord, SampleType } from '@/domain/validation/types';
import { Button } from '@/ui/components/Button';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import { safeStorageGet, safeStorageSet, useWorkbenchMode } from '@/ui/lib/workbench-mode';
import type { EligibilityCriterion } from '@/domain/protocol/protocol-version';
import type {
  UiSampleMemberReviewItem,
  UiSamplePopulationCounts,
  UiStage2PilotEligibility,
} from '../validation-types';
import { ValidationBlindReaderPane } from './ValidationBlindReaderPane';
import { ValidationStage2PilotSection } from './validation/ValidationStage2PilotSection';
import { ValidationStage34PilotSection } from './validation/ValidationStage34PilotSection';
import { ValidationDrawSampleForm } from './validation/ValidationDrawSampleForm';
import { ValidationSampleMembersList } from './validation/ValidationSampleMembersList';

const STAGE1_CODES: readonly ExclusionCode[] = ['EC-1', 'EC-2', 'EC-3'];
const STAGE2_CODES: readonly ExclusionCode[] = ['EC-1', 'EC-4', 'EC-5', 'EC-6', 'EC-7', 'EC-8', 'EC-9'];
export interface ValidationSamplesPanelProps {
  readonly samples: readonly SampleRecord[];
  readonly selectedSample: SampleRecord | null;
  readonly items: readonly UiSampleMemberReviewItem[];
  readonly auditReport: ExclusionAuditReport | null;
  readonly populationCounts: UiSamplePopulationCounts;
  readonly criteria?: ReadonlyArray<EligibilityCriterion>;
  readonly busy: boolean;
  readonly onSelectSample: (sampleId: string) => void;
  readonly onDrawSample: (params: { sampleType: SampleType; targetSize: number; seed: string }) => Promise<void>;
  readonly onSubmitBlindDecision: (params: { sampleId: string; recordId: string; decision: ScreeningDecision; exclusionCodes: ExclusionCode[]; rationale: string }) => Promise<boolean | void>;
  readonly onPromoteFalseNegative?: (recordId: string) => Promise<void>;
  readonly stage2PilotEligibility?: UiStage2PilotEligibility | null;
  readonly onDrawStage2Pilot?: (params: { seed?: string; overrideReason?: string }) => Promise<void>;
  readonly duplicatePromotionsCount?: number;
  readonly stage3_4PilotProgress?: {
    readonly stage3: { readonly humanScoredCount: number; readonly aiRunCount: number; readonly total: number };
    readonly stage4: { readonly humanScoredCount: number; readonly aiRunCount: number; readonly total: number };
  } | null;
}

export function ValidationSamplesPanel(props: ValidationSamplesPanelProps): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [decision, setDecision] = useState<ScreeningDecision>('EXCLUDE');
  const [codes, setCodes] = useState<ExclusionCode[]>(['EC-1']);
  const [rationale, setRationale] = useState<string>('');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isControlsCollapsed, setIsControlsCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = safeStorageGet('slr.validationControlsCollapsed');
      if (saved !== null) return saved === 'true';
    }
    return Boolean(props.selectedSample && props.items.length > 0);
  });

  const toggleControlsCollapse = () => {
    setIsControlsCollapsed((prev) => {
      const next = !prev;
      safeStorageSet('slr.validationControlsCollapsed', String(next));
      return next;
    });
  };

  const activeItem = props.items[activeIndex] ?? props.items[0] ?? null;
  const isStage3_4 =
    props.selectedSample?.sampleType === 'STAGE3_4_PILOT' ||
    props.selectedSample?.sampleType === 'BLIND_CODING' ||
    props.selectedSample?.stage === 'STAGE_3' ||
    props.selectedSample?.stage === 'STAGE_4';
  const allowedCodes = useMemo(() => {
    const stage = props.selectedSample?.stage === 'STAGE_2' ? 'STAGE_2' : 'STAGE_1';
    const dynamic = extractStageCriteriaCodes(props.criteria, stage);
    if (dynamic && dynamic.length > 0) return dynamic;
    return stage === 'STAGE_2' ? STAGE2_CODES : STAGE1_CODES;
  }, [props.criteria, props.selectedSample?.stage]);

  useEffect(() => {
    if (!activeItem) return;
    if (activeItem.blindDecision) {
      setDecision(activeItem.blindDecision);
      setCodes(activeItem.blindAllCodes.length > 0 ? [...activeItem.blindAllCodes] : [allowedCodes[0]!]);
      setRationale(activeItem.blindRationale);
    } else {
      setDecision('EXCLUDE');
      setCodes([allowedCodes[0]!]);
      setRationale('');
    }
  }, [activeItem, allowedCodes]);

  const toggleCode = (code: ExclusionCode) => {
    setCodes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  };

  const handleSaveBlind = async () => {
    if (!props.selectedSample || !activeItem) return;
    const saved = await props.onSubmitBlindDecision({
      sampleId: props.selectedSample.id,
      recordId: activeItem.recordId,
      decision,
      exclusionCodes: decision === 'EXCLUDE' ? codes : [],
      rationale,
    });
    if (saved !== false && activeIndex + 1 < props.items.length) {
      setActiveIndex(activeIndex + 1);
    }
  };

  return (
    <div className="flex h-full w-full gap-4 p-4 overflow-hidden">
      {/* Left panel: Sample drawer & queue */}
      {isSidebarCollapsed ? (
        <aside
          aria-label="Collapsed validation sample queue rail"
          className="w-12 h-full border border-default rounded bg-subtle flex flex-col items-center py-2 shrink-0 select-none"
        >
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsSidebarCollapsed(false)}
            className="h-8 w-8 text-muted hover:text-primary cursor-pointer"
            aria-label="Expand validation sidebar"
            title="Expand validation sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </Button>
          <div className="flex-1 flex items-center justify-center pointer-events-none">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted -rotate-90 whitespace-nowrap">
              Queue ({props.items.length})
            </span>
          </div>
        </aside>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="Draw seeded random sample"
          className="w-[380px] lg:w-[440px] xl:w-[480px] flex flex-col gap-2.5 border border-default rounded p-3.5 bg-surface shrink-0 overflow-hidden focus:outline-none focus:ring-1 focus:ring-accent"
        >
          {/* Top Bar with Sidebar collapse & Drawer toggle */}
          <div className="flex items-center justify-between pb-1.5 border-b border-default shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-primary">
                {isControlsCollapsed ? 'Sample Controls' : 'Draw Seeded Random Sample'}
              </span>
              {isControlsCollapsed && props.selectedSample && (
                <span className="text-xs text-muted truncate">
                  ({formatEnumLabel(props.selectedSample.sampleType)})
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={toggleControlsCollapse}
                aria-label={isControlsCollapsed ? 'Expand sample controls' : 'Collapse sample controls'}
                title={isControlsCollapsed ? 'Expand sample controls' : 'Collapse sample controls to enlarge list view'}
                className="h-6 px-2 text-xs text-muted hover:text-primary gap-1"
              >
                {isControlsCollapsed ? (<><ChevronDown className="h-3.5 w-3.5" /><span>Expand</span></>) : (<><ChevronUp className="h-3.5 w-3.5" /><span>Collapse</span></>)}
              </Button>
              <Button
                type="button" variant="ghost" size="icon"
                onClick={() => setIsSidebarCollapsed(true)}
                className="h-6 w-6 text-muted hover:text-primary"
                aria-label="Collapse validation sidebar to rail" title="Collapse sidebar to rail"
              >
                <PanelLeftClose className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {!isControlsCollapsed && !isReadOnly && (
            <div className="flex flex-col gap-3 shrink-0 overflow-y-auto max-h-[45vh] pb-1 border-b border-default">
              <ValidationStage2PilotSection
                eligibility={props.stage2PilotEligibility}
                busy={props.busy}
                onDrawPilot={props.onDrawStage2Pilot ?? (async () => {})}
              />
              <ValidationDrawSampleForm
                busy={props.busy}
                populationCounts={props.populationCounts}
                onDrawSample={props.onDrawSample}
              />
            </div>
          )}

          {/* Active Audit Sample & List View */}
          <div className="flex flex-col gap-2 flex-1 min-h-0 overflow-hidden">
            <div className="flex flex-col gap-1 text-xs shrink-0">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-primary" htmlFor="active-audit-sample-select">Active Audit Sample</label>
                {props.selectedSample && (
                  <span className="text-xs text-muted font-mono select-all" data-identifier="sample-seed">
                    Seed: <span className="text-primary font-medium">{props.selectedSample.seed}</span>
                  </span>
                )}
              </div>
              <select
                id="active-audit-sample-select"
                aria-label="Active Audit Sample"
                value={props.selectedSample?.id ?? ''}
                onChange={(e) => {
                  setActiveIndex(0);
                  props.onSelectSample(e.target.value);
                }}
                className="border border-default rounded px-2.5 py-1.5 bg-surface text-xs text-primary w-full"
              >
                {props.samples.length === 0 && (
                  <option value="">No samples drawn yet</option>
                )}
                {props.samples.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatEnumLabel(s.sampleType)} (n={s.targetSize}){s.supersededAt ? ` — Superseded (${s.supersededByDecision ?? 'archived'})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {isStage3_4 && props.stage3_4PilotProgress ? (
              <div className="text-xs p-2 rounded border border-default bg-subtle flex flex-col gap-1 shrink-0" data-testid="pilot-sample-progress">
                <span>Stage 3: <strong className="text-primary font-semibold">{props.stage3_4PilotProgress.stage3.humanScoredCount}/{props.stage3_4PilotProgress.stage3.total}</strong> human scored · <strong className="text-primary font-semibold">{props.stage3_4PilotProgress.stage3.aiRunCount}/{props.stage3_4PilotProgress.stage3.total}</strong> AI run</span>
                <span>Stage 4: <strong className="text-primary font-semibold">{props.stage3_4PilotProgress.stage4.humanScoredCount}/{props.stage3_4PilotProgress.stage4.total}</strong> human scored · <strong className="text-primary font-semibold">{props.stage3_4PilotProgress.stage4.aiRunCount}/{props.stage3_4PilotProgress.stage4.total}</strong> AI run</span>
              </div>
            ) : (
              <div className="text-xs p-2 rounded border border-default bg-subtle flex flex-col gap-1.5 shrink-0">
                {props.auditReport && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span>Progress: <strong className="text-primary font-semibold">{props.auditReport.completedCount}/{props.auditReport.targetSize}</strong> ({props.auditReport.isComplete ? 'Completed' : 'Blind in progress'})</span>
                      {props.selectedSample && <span className="text-xs text-muted font-mono select-all">Seed: <span className="text-primary font-medium">{props.selectedSample.seed}</span></span>}
                    </div>
                    {props.auditReport.isComplete && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-secondary font-medium">
                        <span>Eligible found: <strong className="text-primary font-semibold">{props.auditReport.falseNegativeCount}/{props.auditReport.targetSize}</strong> · exact one-sided 95 % upper bound: <strong className="text-primary font-semibold">{(props.auditReport.exactUpper95 * 100).toFixed(2)} %</strong></span>
                      </div>
                    )}
                  </>
                )}
                <div className="text-xs text-secondary" data-testid="duplicate-promotions-count">
                  Duplicate promotions: <strong className="text-primary font-semibold">{props.duplicatePromotionsCount ?? 0}</strong> (same record, same sample)
                </div>
              </div>
            )}

            <ValidationSampleMembersList items={props.items} activeIndex={activeIndex} onSelectIndex={setActiveIndex} />
          </div>
        </div>
      )}

      {/* Right panel: Blind Reader Pane or Stage 3/4 Pilot View */}
      <div className="flex-1 min-w-0 h-full overflow-hidden">
        {isStage3_4 ? (
          <ValidationStage34PilotSection
            activeItem={activeItem}
            activeIndex={activeIndex}
            totalItems={props.items.length}
            stage3_4PilotProgress={props.stage3_4PilotProgress}
            onPrev={() => setActiveIndex((i) => Math.max(0, i - 1))}
            onNext={() => setActiveIndex((i) => Math.min(props.items.length - 1, i + 1))}
          />
        ) : (
          <ValidationBlindReaderPane
            sampleId={props.selectedSample?.id ?? null}
            sampleStage={props.selectedSample?.stage ?? null}
            activeItem={activeItem}
            activeIndex={activeIndex}
            totalItems={props.items.length}
            allowedCodes={allowedCodes}
            criteria={props.criteria}
            isAuditComplete={props.auditReport?.isComplete ?? false}
            decision={decision}
            codes={codes}
            rationale={rationale}
            busy={props.busy}
            onPrev={() => setActiveIndex((i) => Math.max(0, i - 1))}
            onNext={() => setActiveIndex((i) => Math.min(props.items.length - 1, i + 1))}
            onChangeDecision={setDecision}
            onToggleCode={toggleCode}
            onChangeRationale={setRationale}
            onSaveBlind={() => void handleSaveBlind()}
            onPromoteFalseNegative={props.onPromoteFalseNegative}
          />
        )}
      </div>
    </div>
  );
}
