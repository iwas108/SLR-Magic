import React, { useEffect, useRef, useState } from 'react';
import BlindedReviewForm from './BlindedReviewForm';
import AutofillModal from './features/modals/AutofillModal';
import { resolveStageQaRubric } from '../lib/slrReviewV2';
import { useReviewSession } from '../hooks/useReviewSession';
import { ReviewTopBar } from './review/ReviewTopBar';
import { ReviewPaperPane } from './review/ReviewPaperPane';
import { PaperNavigatorDrawer } from './review/PaperNavigatorDrawer';
import { ProtocolCookbookModal, ReviewFooterNav } from './review/ReviewFooterNav';

const ReviewScreen = ({ sessionId, onNavigate, theme, onThemeChange }) => {
  const {
    session,
    papers,
    currentIndex,
    activePaper,
    activePaperPdf,
    isV2,
    stage,
    stageMeta,
    protocol,
    isPoolA,
    isPoolC,
    isValid,
    isCookbookOpen,
    setIsCookbookOpen,
    saveStatus,
    activeLeftTab,
    setActiveLeftTab,
    isEvaluationOpen,
    setIsEvaluationOpen,
    isAutofillOpen,
    setIsAutofillOpen,
    handleInputChange,
    handleDynamicChange,
    handleNestedDynamicChange,
    handleExtractedChange,
    handleQuoteSpanChange,
    handleAddQuoteSpan,
    handleRemoveQuoteSpan,
    handleAutofillAppraisal,
    handleAddReasoningTemplate,
    handleNext,
    handlePrevious,
    handleComplete,
    handleJumpToIndex,
    handleAttachLocalPdf,
  } = useReviewSession(sessionId, onNavigate);

  const [isNavigatorOpen, setIsNavigatorOpen] = useState(false);
  const [pdfJumpTarget, setPdfJumpTarget] = useState({ pageNumber: null, quoteText: '', nonce: 0 });
  const drawerScrollRef = useRef(null);
  const prevScrollTop = useRef(0);

  useEffect(() => {
    if (isEvaluationOpen) {
      const savedScroll = prevScrollTop.current;
      setTimeout(() => {
        if (drawerScrollRef.current) {
          drawerScrollRef.current.scrollTop = savedScroll;
        }
      }, 150);
    } else if (drawerScrollRef.current) {
      prevScrollTop.current = drawerScrollRef.current.scrollTop;
    }
  }, [isEvaluationOpen]);

  useEffect(() => {
    prevScrollTop.current = 0;
    if (drawerScrollRef.current) {
      drawerScrollRef.current.scrollTop = 0;
    }
  }, [currentIndex]);

  if (!session || papers.length === 0) {
    return <div className="p-8 text-center text-xs text-muted-foreground">Loading session data...</div>;
  }

  const ecRules = session.metadata?.ec_rules || session.metadata?.ecRules || [];
  const qaRules = isV2 ? resolveStageQaRubric(protocol) : session.metadata?.qa_rules || session.metadata?.qaRules || [];
  const extractionRules = session.metadata?.extraction_rules || session.metadata?.extractionRules || [];
  const showPdfTab = isV2 ? stage >= 2 : !isPoolA;

  return (
    <div className="h-screen flex flex-col bg-background text-foreground overflow-hidden">
      <ReviewTopBar
        session={session}
        isV2={isV2}
        stageMeta={stageMeta}
        saveStatus={saveStatus}
        currentIndex={currentIndex}
        totalPapers={papers.length}
        theme={theme}
        onThemeChange={onThemeChange}
        onNavigateDashboard={() => onNavigate('dashboard')}
        onOpenCookbook={() => setIsCookbookOpen(true)}
        onOpenNavigator={() => setIsNavigatorOpen(true)}
      />

      <div className="flex-1 min-h-0 w-full max-w-[1800px] mx-auto px-4 sm:px-6 mt-3 flex flex-col overflow-hidden">
        <div className="bg-card rounded-lg border border-border flex flex-row h-full overflow-hidden mb-3 relative">
          <ReviewPaperPane
            activeLeftTab={activeLeftTab}
            onSelectTab={setActiveLeftTab}
            showPdfTab={showPdfTab}
            isV2={isV2}
            stage={stage}
            protocol={protocol}
            ecRules={ecRules}
            qaRules={qaRules}
            activePaper={activePaper}
            activePaperPdf={activePaperPdf}
            pdfJumpTarget={pdfJumpTarget}
            onAttachLocalPdf={handleAttachLocalPdf}
            isEvaluationOpen={isEvaluationOpen}
            onOpenEvaluation={() => setIsEvaluationOpen(true)}
          />

          {isEvaluationOpen && (
            <div className="side-drawer-container w-[360px] xl:w-[420px] max-w-full bg-card border-l border-border flex flex-col shrink-0">
              <div className="px-4 py-2.5 border-b border-border flex justify-between items-center bg-muted/30 shrink-0">
                <h3 className="text-xs font-bold uppercase tracking-wider">
                  Blinded Evaluation ({isV2 ? stageMeta.shortLabel : session.poolType})
                </h3>
                <button
                  type="button"
                  onClick={() => setIsEvaluationOpen(false)}
                  className="text-muted-foreground hover:text-foreground px-2 py-1 rounded-md text-xs font-semibold cursor-pointer"
                  title="Collapse panel (Esc)"
                >
                  Collapse
                </button>
              </div>
              <div ref={drawerScrollRef} className="flex-1 overflow-y-auto p-4 min-h-0">
                <BlindedReviewForm
                  sessionMetadata={session.metadata}
                  activePaper={activePaper}
                  currentRow={activePaper.appraisal}
                  handleInputChange={handleInputChange}
                  handleDynamicChange={handleDynamicChange}
                  handleNestedDynamicChange={handleNestedDynamicChange}
                  handleExtractedChange={handleExtractedChange}
                  handleQuoteSpanChange={handleQuoteSpanChange}
                  handleAddQuoteSpan={handleAddQuoteSpan}
                  handleRemoveQuoteSpan={handleRemoveQuoteSpan}
                  ecRules={ecRules}
                  qaRules={qaRules}
                  extractionRules={extractionRules}
                  isPoolC={isPoolC}
                  qualityAssuranceDefinition={
                    session.metadata?.quality_assurance_definition ||
                    session.metadata?.qualityAssuranceDefinition ||
                    ''
                  }
                  reasoningTemplate={
                    session.metadata?.reasoning_template || session.metadata?.reasoningTemplate || []
                  }
                  onAddReasoningTemplate={handleAddReasoningTemplate}
                  onJumpToPdf={(pageNumber, quoteText) => {
                    if (showPdfTab) setActiveLeftTab('pdf');
                    setPdfJumpTarget((prev) => ({ pageNumber, quoteText, nonce: prev.nonce + 1 }));
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <ReviewFooterNav
        currentIndex={currentIndex}
        totalPapers={papers.length}
        isValid={isValid}
        onPrevious={handlePrevious}
        onNext={handleNext}
        onComplete={handleComplete}
        onExitDashboard={() => onNavigate('dashboard')}
      />

      <ProtocolCookbookModal
        isOpen={isCookbookOpen}
        session={session}
        isV2={isV2}
        protocol={protocol}
        onClose={() => setIsCookbookOpen(false)}
      />

      <PaperNavigatorDrawer
        isOpen={isNavigatorOpen}
        onClose={() => setIsNavigatorOpen(false)}
        papers={papers}
        currentIndex={currentIndex}
        sessionMetadata={session.metadata}
        onJumpToIndex={handleJumpToIndex}
      />

      {isAutofillOpen && (
        <AutofillModal
          isOpen={isAutofillOpen}
          onClose={() => setIsAutofillOpen(false)}
          onAutofill={handleAutofillAppraisal}
          session={session}
          currentAppraisal={activePaper?.appraisal}
          paper={activePaper}
        />
      )}
    </div>
  );
};

export default ReviewScreen;
