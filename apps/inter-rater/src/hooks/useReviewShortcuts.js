import { useEffect } from 'react';

export function useReviewShortcuts({
  session,
  papersLength,
  currentIndex,
  activePaper,
  handleInputChange,
  handlePrevious,
  handleNext,
  handleComplete,
  isValid,
  isPoolA,
  isV2,
  stage,
  protocol,
  isEvaluationOpen,
  isAutofillOpen,
  isCookbookOpen,
  setIsAutofillOpen,
  setIsCookbookOpen,
  setIsEvaluationOpen,
  setActiveLeftTab,
  setSaveStatus,
}) {
  useEffect(() => {
    if (!session || papersLength === 0) return undefined;
    const handleKeyDown = (e) => {
      const activeEl = document.activeElement;
      const isInputActive = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT' || activeEl.isContentEditable);
      const isButtonOrLink = activeEl && (activeEl.tagName === 'BUTTON' || activeEl.tagName === 'A');
      const key = e.key.toLowerCase();
      const ecRules = isV2 ? (protocol?.exclusionCriteria || []).map((c) => ({ code: c.id, description: c.text })) : session.metadata?.ec_rules || session.metadata?.ecRules || [];

      if (e.key === 'Escape') {
        e.preventDefault();
        if (isAutofillOpen) setIsAutofillOpen(false);
        else if (isCookbookOpen) setIsCookbookOpen(false);
        else if (isEvaluationOpen) setIsEvaluationOpen(false);
        if (isInputActive) activeEl.blur();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'j') {
        e.preventDefault();
        setIsAutofillOpen(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 's') {
        e.preventDefault();
        setSaveStatus('saving');
        setTimeout(() => setSaveStatus('saved'), 300);
        return;
      }
      if (isAutofillOpen || isInputActive) return;

      if (key === 'i') { e.preventDefault(); handleInputChange('Human_Decision', 'Include'); setIsEvaluationOpen(true); }
      else if (key === 'e') { e.preventDefault(); handleInputChange('Human_Decision', 'Exclude'); setIsEvaluationOpen(true); }
      else if ((key === ' ' || key === 'v') && !isButtonOrLink) { e.preventDefault(); setIsEvaluationOpen((p) => !p); }
      else if (key === 'r') { e.preventDefault(); setIsCookbookOpen((p) => !p); }
      else if (key === 'a') { e.preventDefault(); setActiveLeftTab('abstract'); }
      else if (key === 'p' && ((isV2 && stage >= 2) || !isPoolA)) { e.preventDefault(); setActiveLeftTab('pdf'); }
      else if (key === 'arrowleft') { e.preventDefault(); handlePrevious(); }
      else if ((key === 'arrowright' || (key === 'enter' && !isButtonOrLink)) && isValid) {
        e.preventDefault();
        if (currentIndex === papersLength - 1) handleComplete();
        else handleNext();
      } else if (/^[1-9]$/.test(key) && String(activePaper?.appraisal?.Human_Decision || '').toUpperCase() === 'EXCLUDE') {
        const idx = parseInt(key, 10) - 1;
        if (idx >= 0 && idx < ecRules.length) {
          e.preventDefault();
          handleInputChange('Human_EC_Trigger', ecRules[idx].code);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    session,
    papersLength,
    currentIndex,
    activePaper,
    handleInputChange,
    handlePrevious,
    handleNext,
    handleComplete,
    isValid,
    isPoolA,
    isV2,
    stage,
    protocol,
    isEvaluationOpen,
    isAutofillOpen,
    isCookbookOpen,
    setIsAutofillOpen,
    setIsCookbookOpen,
    setIsEvaluationOpen,
    setActiveLeftTab,
    setSaveStatus,
  ]);
}
