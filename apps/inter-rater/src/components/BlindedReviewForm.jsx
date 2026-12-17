import React from 'react';
import {
  computeQaSummaryV2,
  getPaperValidationIssuesV2,
  resolveStageQaRubric,
} from '../lib/slrReviewV2';
import { parseQADefinition } from '../lib/reviewFormHelpers';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { QuoteAnchorsEditor } from './review/QuoteAnchorsEditor';
import {
  DecisionAndExclusionControls,
  ReviewerRationaleField,
} from './review/Stage12ScreeningForm';
import {
  LegacyQualityAndExtractionForm,
  V2Stage3QualityForm,
} from './review/Stage3QualityForm';
import { Stage4CodebookForm } from './review/Stage4CodebookForm';

const APPRAISAL_FIELDS = [
  'Reviewer_Decision', 'Reviewer_Reasoning', 'Reviewer_Confidence', 'Reviewer_EC_Code',
  'Human_Decision', 'Human_EC_Trigger', 'Human_Rationale', 'Reviewer_Name',
  'Human_QA_Scores', 'Human_Extracted_Data', 'Extracted', 'Verified_Quotes',
  'Included_Criteria_Checks', 'logic_trace', 'logicTrace',
  '_logic_trace', '_scientist_logic_trace', 'qa_scores', 'qaScores',
  'extracted_data', 'extractedData',
];

const BlindedReviewForm = ({
  sessionMetadata = {},
  activePaper = null,
  currentRow = {},
  handleInputChange,
  handleDynamicChange,
  handleNestedDynamicChange,
  handleExtractedChange,
  handleQuoteSpanChange,
  handleAddQuoteSpan,
  handleRemoveQuoteSpan,
  ecRules = [],
  qaRules = [],
  extractionRules = [],
  isPoolC = false,
  qualityAssuranceDefinition = '',
  reasoningTemplate = [],
  onAddReasoningTemplate,
  onJumpToPdf,
}) => {
  const isV2 = sessionMetadata?.format === 'slr-review' && Boolean(sessionMetadata?.protocol);
  const protocol = sessionMetadata?.protocol || null;
  const stage = Number(sessionMetadata?.stage || 1);

  const dynamicKeys = React.useMemo(() => {
    if (!currentRow) return [];
    return Object.keys(currentRow).filter((key) => !APPRAISAL_FIELDS.includes(key));
  }, [currentRow]);

  const v2QaRubric = React.useMemo(
    () => (isV2 ? resolveStageQaRubric(protocol) : []),
    [isV2, protocol]
  );

  const v2QaSummary = React.useMemo(
    () =>
      isV2 && stage === 3
        ? computeQaSummaryV2(currentRow.Human_QA_Scores || {}, v2QaRubric, protocol?.qaThresholds)
        : null,
    [isV2, stage, currentRow.Human_QA_Scores, v2QaRubric, protocol?.qaThresholds]
  );

  const v2Issues = React.useMemo(
    () => (isV2 && activePaper ? getPaperValidationIssuesV2(activePaper, sessionMetadata) : []),
    [isV2, activePaper, sessionMetadata]
  );

  const legacyQaBlocks = React.useMemo(
    () => parseQADefinition(qualityAssuranceDefinition),
    [qualityAssuranceDefinition]
  );

  const resolvedEcRules = isV2
    ? (protocol.exclusionCriteria || []).map((c) => ({ code: c.id, description: c.text }))
    : ecRules;

  const decision = currentRow.Human_Decision || currentRow.Reviewer_Decision || '';
  const isIncluded = String(decision).toUpperCase() === 'INCLUDE';
  const isExcluded = String(decision).toUpperCase() === 'EXCLUDE';
  const quotes = Array.isArray(currentRow.Verified_Quotes) ? currentRow.Verified_Quotes : [];

  return (
    <div className="space-y-4">
      {isV2 && (
        <div
          className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
            v2Issues.length === 0
              ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/40 text-emerald-800 dark:text-emerald-300'
              : 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40 text-amber-800 dark:text-amber-300'
          }`}
        >
          {v2Issues.length === 0 ? (
            <>
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="font-semibold">Paper validation complete for Stage {stage}.</span>
            </>
          ) : (
            <>
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold block mb-0.5">Remaining for Stage {stage}:</span>
                <ul className="list-disc list-inside space-y-0.5 text-xs">
                  {v2Issues.slice(0, 4).map((issue, idx) => (
                    <li key={idx}>{issue}</li>
                  ))}
                  {v2Issues.length > 4 && <li>+{v2Issues.length - 4} more required field(s)</li>}
                </ul>
              </div>
            </>
          )}
        </div>
      )}

      <DecisionAndExclusionControls
        isV2={isV2}
        stage={stage}
        protocol={protocol}
        currentRow={currentRow}
        isIncluded={isIncluded}
        isExcluded={isExcluded}
        resolvedEcRules={resolvedEcRules}
        handleInputChange={handleInputChange}
      />

      {isV2 && stage === 2 && !isExcluded && (
        <QuoteAnchorsEditor
          quotes={quotes}
          handleAddQuoteSpan={handleAddQuoteSpan}
          handleQuoteSpanChange={handleQuoteSpanChange}
          handleRemoveQuoteSpan={handleRemoveQuoteSpan}
          onJumpToPdf={onJumpToPdf}
        />
      )}

      {isV2 && stage === 3 && (
        <V2Stage3QualityForm
          v2QaRubric={v2QaRubric}
          v2QaSummary={v2QaSummary}
          currentRow={currentRow}
          handleNestedDynamicChange={handleNestedDynamicChange}
        />
      )}

      {isV2 && stage === 4 && (
        <Stage4CodebookForm
          protocol={protocol}
          currentRow={currentRow}
          quotes={quotes}
          handleExtractedChange={handleExtractedChange}
          handleAddQuoteSpan={handleAddQuoteSpan}
          handleQuoteSpanChange={handleQuoteSpanChange}
          onJumpToPdf={onJumpToPdf}
        />
      )}

      {!isV2 && (
        <LegacyQualityAndExtractionForm
          isPoolC={isPoolC}
          qaRules={qaRules}
          extractionRules={extractionRules}
          dynamicKeys={dynamicKeys}
          legacyQaBlocks={legacyQaBlocks}
          currentRow={currentRow}
          handleNestedDynamicChange={handleNestedDynamicChange}
          handleDynamicChange={handleDynamicChange}
        />
      )}

      <ReviewerRationaleField
        isExcluded={isExcluded}
        isV2={isV2}
        stage={stage}
        reasoningTemplate={reasoningTemplate}
        onAddReasoningTemplate={onAddReasoningTemplate}
        currentRow={currentRow}
        handleInputChange={handleInputChange}
      />
    </div>
  );
};

export default BlindedReviewForm;
