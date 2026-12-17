'use client';

import * as React from 'react';
import { EyeOff } from 'lucide-react';
import type {
  ExclusionCode,
  QaScoreString,
  ScreeningDecision,
  Stage2Payload,
  Stage3ItemKey,
} from '@/domain/screening/types';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { getProtocolCriteria, getStageCriteria, parseQaItemsFromPrompt } from '@/ui/lib/protocol-criteria';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import type {
  ProtocolVersionUiDto,
  ReviewQueueItemUiDto,
  ScreeningStageUi,
} from '@/ui/types';
import { ReviewStage1CriteriaSection } from './ReviewStage1CriteriaSection';
import { ReviewStage2CriteriaSection } from './ReviewStage2CriteriaSection';
import { ReviewStage3AssessmentSection } from './ReviewStage3AssessmentSection';
import { ReviewDecisionBar } from './ReviewDecisionBar';
import { StudyGroupingSection } from './StudyGroupingSection';
import { STAGE3_ITEM_KEYS } from './useReviewDraftState';
import type { PdfHighlightSpan } from '@/ui/components/PdfCanvasViewer';

export interface ReviewAssessmentPaneProps {
  readonly stage: ScreeningStageUi;
  readonly currentItem: ReviewQueueItemUiDto;
  readonly hideAiForBlindMode: boolean;
  readonly activeProtocol?: ProtocolVersionUiDto | null;
  readonly protocolSemver?: string | null;
  readonly draftDecision: ScreeningDecision;
  readonly draftCodes: ReadonlyArray<ExclusionCode>;
  readonly draftQaScores: Readonly<Record<Stage3ItemKey, QaScoreString>>;
  readonly draftRationale: string;
  readonly busy: boolean;
  readonly onSelectDecision: (decision: ScreeningDecision) => void;
  readonly onToggleCode: (code: ExclusionCode) => void;
  readonly onSetQaItemScore: (
    key: Stage3ItemKey,
    score: QaScoreString
  ) => void;
  readonly onChangeRationale: (rationale: string) => void;
  readonly onSaveDecision: () => Promise<void>;
  readonly onShowInPdf?: (highlight: PdfHighlightSpan) => void;
  readonly onJumpToPage?: (pageNum: number) => void;
  readonly onPrefillQaFromAi?: () => void;
  readonly onPinEdgeCase?: () => void;
  readonly onAddToGroundTruth?: () => void;
  readonly onStudyGroupingUpdated?: () => void;
}
const STAGE1_CODES: readonly ExclusionCode[] = ['EC-1', 'EC-2', 'EC-3'];
const STAGE2_CODES: readonly ExclusionCode[] = ['EC-1', 'EC-4', 'EC-5', 'EC-6', 'EC-7', 'EC-8', 'EC-9'];

function isStage2Payload(payload: unknown): payload is Stage2Payload {
  if (!payload || typeof payload !== 'object' || !('criteria' in payload)) return false;
  const crit = (payload as { criteria?: unknown }).criteria;
  if (!crit || typeof crit !== 'object') return false;
  return Object.values(crit).some((v) => v && typeof v === 'object' && Array.isArray((v as { quotes?: unknown }).quotes));
}

export function ReviewAssessmentPane({
  stage,
  currentItem,
  hideAiForBlindMode,
  activeProtocol,
  protocolSemver,
  draftDecision,
  draftCodes,
  draftQaScores,
  draftRationale,
  busy,
  onSelectDecision,
  onToggleCode,
  onSetQaItemScore,
  onChangeRationale,
  onSaveDecision,
  onShowInPdf,
  onJumpToPage,
  onPrefillQaFromAi,
  onPinEdgeCase,
  onAddToGroundTruth,
  onStudyGroupingUpdated,
}: ReviewAssessmentPaneProps): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const { status } = currentItem;
  const stageResult = status.latestStageResult;
  const humanDecision = status.latestHumanDecision;

  const protocolCriteria = React.useMemo(() => getProtocolCriteria(activeProtocol), [activeProtocol]);
  const stageCodes = React.useMemo<readonly ExclusionCode[]>(() => {
    const dyn = getStageCriteria(protocolCriteria, stage).map((c) => c.code as ExclusionCode);
    if (dyn.length > 0) return dyn;
    return stage === 'STAGE_2' ? STAGE2_CODES : STAGE1_CODES;
  }, [protocolCriteria, stage]);
  const stage3Keys = React.useMemo<readonly Stage3ItemKey[]>(() => {
    const dyn = parseQaItemsFromPrompt(activeProtocol?.prompts.stage3.systemPrompt).map((q) => q.key);
    return dyn.length > 0 ? dyn : STAGE3_ITEM_KEYS;
  }, [activeProtocol?.prompts.stage3.systemPrompt]);
  const stage2Payload = stageResult && isStage2Payload(stageResult.payload) ? stageResult.payload : null;
  const allQaScored = React.useMemo(() => stage3Keys.every((k) => Boolean(draftQaScores[k])), [draftQaScores, stage3Keys]);

  const isScoreModified = React.useMemo(() => {
    if (stage !== 'STAGE_3') return false;
    const payload = stageResult?.payload as unknown as Record<string, unknown> | null;
    const items =
      payload && typeof payload === 'object' && 'items' in payload
        ? (payload.items as Record<string, { score?: unknown }>)
        : null;
    if (!items) return false;
    for (const [key, val] of Object.entries(draftQaScores)) {
      const modelScoreStr = items[key]?.score;
      if (modelScoreStr !== undefined && modelScoreStr !== null) {
        if (parseFloat(String(modelScoreStr)) !== parseFloat(val)) {
          return true;
        }
      }
    }
    return false;
  }, [stage, stageResult, draftQaScores]);

  return (
    <section
      aria-labelledby="assessment-pane-heading"
      className="flex flex-col h-full bg-surface border-l border-default overflow-hidden"
    >
      {/* Pane Header */}
      <div className="p-3 border-b border-default bg-subtle flex items-center justify-between gap-2 shrink-0">
        <h2 id="assessment-pane-heading" className="text-xs font-semibold uppercase tracking-wider text-muted">
          {stage === 'STAGE_3' ? 'Quality Appraisal' : 'Protocol Criteria'}
        </h2>
        <div className="flex items-center gap-1.5">
          {!hideAiForBlindMode && status.effectiveDecision && (
            <Badge variant={status.effectiveDecision === 'INCLUDE' ? 'include' : 'exclude'} className="text-xs">
              {formatEnumLabel(status.source)}: {formatEnumLabel(status.effectiveDecision)}
              {status.effectivePrimaryCode && status.effectivePrimaryCode !== 'NONE' ? ` (${status.effectivePrimaryCode})` : ''}
            </Badge>
          )}
          {!hideAiForBlindMode && !status.effectiveDecision && status.source === 'AI' && status.outcomeStatus === 'NOT_ASSESSED' && (
            <Badge variant="review" className="text-xs">
              Not assessed{status.errorCode ? ` (${formatEnumLabel(status.errorCode)})` : ''}
            </Badge>
          )}
          {!hideAiForBlindMode && status.needsHuman && (
            <Badge variant="review" className="text-xs">Needs review</Badge>
          )}
          {!isReadOnly && onPinEdgeCase && (
            <button type="button" onClick={onPinEdgeCase} className="px-2 py-0.5 rounded border border-default bg-surface hover:bg-subtle text-xs text-primary cursor-pointer" title="Pin record to Edge Cases">
              Pin Edge Case
            </button>
          )}
          {!isReadOnly && onAddToGroundTruth && (
            <button type="button" onClick={onAddToGroundTruth} className="px-2 py-0.5 rounded border border-default bg-surface hover:bg-subtle text-xs text-primary cursor-pointer" title="Add to Ground Truth">
              Add to GT
            </button>
          )}
        </div>
      </div>

      {/* Pane Body */}
      <div
        tabIndex={0}
        aria-label="Assessment criteria and evaluation"
        className="flex-1 overflow-y-auto p-4 space-y-4 focus:outline-none focus:ring-1 focus:ring-accent"
      >
        {hideAiForBlindMode && (
          <div data-testid="blind-mode-shield" className="p-3.5 rounded border border-default bg-subtle flex items-center gap-2.5 text-xs">
            <EyeOff className="h-4 w-4 shrink-0 text-muted" />
            <span className="font-medium text-primary">Blind mode: AI hidden until you save</span>
          </div>
        )}

        {!hideAiForBlindMode && stageResult?.outcomeStatus === 'NOT_ASSESSED' && (
          <div data-testid="technical-failure-banner" className="p-3 rounded border border-status-review-border bg-status-review-bg text-status-review-fg text-xs space-y-1">
            <div className="font-semibold">Not assessed — {formatEnumLabel(stageResult.errorCode ?? 'PARSE_FAILED')}</div>
            <div>No scientific decision or criterion status was recorded for this technical failure. Retry from Run Monitor or record a human decision below.</div>
          </div>
        )}

        {!hideAiForBlindMode && currentItem.disagreesWithRepeat && stageResult && currentItem.repeatDecision && (
          <div
            data-testid="repeat-disagreement-banner"
            className="p-2.5 rounded border border-status-review-border bg-status-review-bg text-status-review-fg text-xs font-medium"
          >
            Primary run: {formatEnumLabel(stageResult.decision)}
            {stageResult.primaryCode && stageResult.primaryCode !== 'NONE' ? ` (${stageResult.primaryCode})` : ''}
            {'; '}
            Repeat run: {formatEnumLabel(currentItem.repeatDecision)}
            {currentItem.repeatPrimaryCode && currentItem.repeatPrimaryCode !== 'NONE' ? ` (${currentItem.repeatPrimaryCode})` : ''}
          </div>
        )}

        {!hideAiForBlindMode && !stageResult && stage !== 'STAGE_3' && (
          <div className="p-4 rounded border border-default bg-subtle text-xs text-muted">
            No AI screening result recorded yet for this record. You can still
            record a direct human decision below.
          </div>
        )}

        {stage === 'STAGE_3' && (
          <ReviewStage3AssessmentSection
            stageResult={stageResult} hideAiForBlindMode={hideAiForBlindMode}
            activeProtocol={activeProtocol} draftQaScores={draftQaScores}
            onSetQaItemScore={onSetQaItemScore} onShowInPdf={onShowInPdf}
            onJumpToPage={onJumpToPage} onPrefillFromAi={onPrefillQaFromAi}
          />
        )}

        {stage === 'STAGE_1' && (
          <ReviewStage1CriteriaSection
            stageResult={stageResult} activeProtocol={activeProtocol} hideAiForBlindMode={hideAiForBlindMode}
          />
        )}

        {stage === 'STAGE_2' && (
          <>
            <ReviewStage2CriteriaSection
              stageResult={stageResult} payload={stage2Payload} activeProtocol={activeProtocol}
              hideAiForBlindMode={hideAiForBlindMode} onShowInPdf={onShowInPdf} onJumpToPage={onJumpToPage}
            />
            {(humanDecision?.decision === 'INCLUDE' || Boolean(currentItem.record.primaryStudyRecordId)) && (
              <StudyGroupingSection
                projectId={currentItem.record.projectId} record={currentItem.record}
                isHumanIncluded={true} onUpdated={onStudyGroupingUpdated}
              />
            )}
          </>
        )}
      </div>

      {/* Sticky Decision Bar */}
      {isReadOnly ? (
        <div className="border-t border-default bg-subtle p-3 text-xs text-muted shrink-0">
          <span className="font-semibold text-primary">Read-Only Archive: </span>
          {humanDecision ? `${humanDecision.decision}${humanDecision.primaryCode && humanDecision.primaryCode !== 'NONE' ? ` (${humanDecision.primaryCode})` : ''}${humanDecision.rationale ? ` — ${humanDecision.rationale}` : ''}` : 'Decision editing disabled.'}
        </div>
      ) : stage !== 'STAGE_3' ? (
        <ReviewDecisionBar
          humanDecision={humanDecision}
          protocolSemver={protocolSemver ?? activeProtocol?.semver ?? null}
          draftDecision={draftDecision}
          draftCodes={draftCodes}
          draftRationale={draftRationale}
          stageCodes={stageCodes}
          protocolCriteria={protocolCriteria}
          busy={busy}
          onSelectDecision={onSelectDecision}
          onToggleCode={onToggleCode}
          onChangeRationale={onChangeRationale}
          onSaveDecision={onSaveDecision}
        />
      ) : (
        <div className="border-t border-default bg-subtle p-3 flex flex-col gap-2 shrink-0 select-none">
          <div className="flex flex-col gap-1">
            <Input
              id="human-rationale-input"
              value={draftRationale}
              onChange={(e) => onChangeRationale(e.target.value)}
              placeholder={
                isScoreModified
                  ? 'Reviewer rationale / notes (required when modifying scores)...'
                  : 'Reviewer rationale / notes (optional)...'
              }
              className={`h-7 text-xs bg-surface ${
                isScoreModified && draftRationale.trim().length === 0 ? 'border-status-exclude-border' : ''
              }`}
              aria-label="Reviewer rationale / notes"
            />
            {isScoreModified && draftRationale.trim().length === 0 && (
              <span className="text-xs text-status-exclude-fg">
                Rationale is required when modifying quality appraisal scores.
              </span>
            )}
          </div>
          <Button
            size="sm"
            disabled={busy || !allQaScored || (isScoreModified && draftRationale.trim().length === 0)}
            onClick={() => void onSaveDecision()}
            className="w-full text-xs font-semibold h-8 whitespace-nowrap"
          >
            Save Human Decision{' '}
            <span className="font-mono text-xs ml-1">(Ctrl+Enter)</span>
          </Button>
        </div>
      )}
    </section>
  );
}
