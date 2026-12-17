import { useState, useEffect, useCallback } from 'react';
import { StorageService } from '../StorageService';
import { computeSha256Hex } from '../lib/sha256';
import { getStageMeta } from '../lib/slrReviewV2';
import { useReviewShortcuts } from './useReviewShortcuts';
import {
  buildFieldUpdateMap,
  checkPaperValidity,
  normalizeAutofillUpdates,
} from './reviewSessionHelpers';

export function useReviewSession(sessionId, onNavigate) {
  const [session, setSession] = useState(null);
  const [papers, setPapers] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isCookbookOpen, setIsCookbookOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState('saved');
  const [activeLeftTab, setActiveLeftTab] = useState('abstract');
  const [isEvaluationOpen, setIsEvaluationOpen] = useState(true);
  const [isAutofillOpen, setIsAutofillOpen] = useState(false);
  const [activePaperPdf, setActivePaperPdf] = useState(null);

  useEffect(() => {
    let active = true;
    StorageService.getSession(sessionId).then(async (s) => {
      if (!active) return;
      if (!s) { onNavigate('dashboard'); return; }
      setSession(s);
      const pList = await StorageService.getPapersForSession(sessionId);
      if (!active) return;
      setPapers(pList);
      const idx = s.currentIndex || 0;
      setCurrentIndex(idx);
      const isV2 = s.metadata?.format === 'slr-review';
      const stage = Number(s.metadata?.stage || 1);
      const activePaperItem = pList[idx];
      const activeMeta = activePaperItem?.standard_metadata;
      const blobEntry = activePaperItem
        ? await StorageService.getPaperPdfBlob(sessionId, activePaperItem.Paper_ID)
        : null;
      if (!active) return;
      setActivePaperPdf(blobEntry);
      const hasPdf = activeMeta?.PDF_Link || activeMeta?.PDF_Base64 || Boolean(blobEntry?.bytes);
      setActiveLeftTab((isV2 && stage >= 2 && hasPdf) || (!isV2 && s.poolType !== 'CAL_Pool_A' && hasPdf) ? 'pdf' : 'abstract');
    });
    return () => { active = false; };
  }, [sessionId, onNavigate]);

  useEffect(() => {
    let active = true;
    const p = papers[currentIndex];
    if (!p || !sessionId) {
      return () => { active = false; };
    }
    StorageService.getPaperPdfBlob(sessionId, p.Paper_ID)
      .then((entry) => { if (active) setActivePaperPdf(entry || null); })
      .catch(() => { if (active) setActivePaperPdf(null); });
    return () => { active = false; };
  }, [sessionId, papers, currentIndex]);

  const persistAppraisalPatch = useCallback(async (updates) => {
    if (papers.length === 0) return;
    const activePaper = papers[currentIndex];
    const updatedAppraisal = { ...activePaper.appraisal, ...updates };
    setPapers((prev) => {
      const next = [...prev];
      next[currentIndex] = { ...activePaper, appraisal: updatedAppraisal };
      return next;
    });
    setSaveStatus('saving');
    try {
      await StorageService.updatePaperAppraisal(sessionId, activePaper.Paper_ID, updates);
      setSaveStatus('saved');
    } catch (e) {
      console.error(e);
      setSaveStatus('error');
    }
  }, [papers, currentIndex, sessionId]);

  const handleInputChange = useCallback(
    async (field, value) => persistAppraisalPatch(buildFieldUpdateMap(field, value)),
    [persistAppraisalPatch],
  );

  const handleDynamicChange = useCallback(async (key, subField, value) => {
    const activePaper = papers[currentIndex];
    if (!activePaper) return;
    const item = activePaper.appraisal[key] || { value: '', evidence: '' };
    await persistAppraisalPatch({ [key]: { ...item, [subField]: value } });
  }, [papers, currentIndex, persistAppraisalPatch]);

  const handleNestedDynamicChange = useCallback(async (nestedKey, ruleCodeOrJsonKey, subField, value) => {
    const activePaper = papers[currentIndex];
    if (!activePaper) return;
    const nestedObj = activePaper.appraisal[nestedKey] || {};
    const item = nestedObj[ruleCodeOrJsonKey] || { value: '', evidence: '' };
    await persistAppraisalPatch({ [nestedKey]: { ...nestedObj, [ruleCodeOrJsonKey]: { ...item, [subField]: value } } });
  }, [papers, currentIndex, persistAppraisalPatch]);

  const handleExtractedChange = useCallback(async (fieldKey, value) => {
    const activePaper = papers[currentIndex];
    if (!activePaper) return;
    const current = activePaper.appraisal.Extracted || {};
    await persistAppraisalPatch({ Extracted: { ...current, [fieldKey]: value } });
  }, [papers, currentIndex, persistAppraisalPatch]);

  const handleQuoteSpanChange = useCallback(async (idx, patch) => {
    const activePaper = papers[currentIndex];
    if (!activePaper) return;
    const quotes = [...(activePaper.appraisal.Verified_Quotes || [])];
    if (!quotes[idx]) return;
    quotes[idx] = { ...quotes[idx], ...patch };
    await persistAppraisalPatch({ Verified_Quotes: quotes });
  }, [papers, currentIndex, persistAppraisalPatch]);

  const handleAddQuoteSpan = useCallback(async (newQuote) => {
    const activePaper = papers[currentIndex];
    if (!activePaper) return;
    await persistAppraisalPatch({ Verified_Quotes: [...(activePaper.appraisal.Verified_Quotes || []), newQuote] });
  }, [papers, currentIndex, persistAppraisalPatch]);

  const handleRemoveQuoteSpan = useCallback(async (idx) => {
    const activePaper = papers[currentIndex];
    if (!activePaper) return;
    await persistAppraisalPatch({ Verified_Quotes: (activePaper.appraisal.Verified_Quotes || []).filter((_, i) => i !== idx) });
  }, [papers, currentIndex, persistAppraisalPatch]);

  const handleAutofillAppraisal = useCallback(async (appraisalUpdates) => {
    setIsEvaluationOpen(true);
    await persistAppraisalPatch(normalizeAutofillUpdates(appraisalUpdates));
  }, [persistAppraisalPatch]);

  const handleAddReasoningTemplate = useCallback(async (newTemplate) => {
    if (!session) return;
    const currentTemplates = session.metadata?.reasoning_template || session.metadata?.reasoningTemplate || [];
    if (currentTemplates.includes(newTemplate)) return;
    const updatedTemplates = [...currentTemplates, newTemplate];
    await StorageService.updateSession(sessionId, { reasoning_template: updatedTemplates, reasoningTemplate: updatedTemplates });
    setSession((prev) => ({
      ...prev,
      metadata: { ...prev.metadata, reasoning_template: updatedTemplates, reasoningTemplate: updatedTemplates },
    }));
  }, [session, sessionId]);

  const handleNext = useCallback(async () => {
    if (currentIndex < papers.length - 1) {
      const nextIndex = currentIndex + 1;
      setCurrentIndex(nextIndex);
      await StorageService.updateSession(sessionId, { currentIndex: nextIndex });
    }
  }, [currentIndex, papers.length, sessionId]);

  const handlePrevious = useCallback(async () => {
    if (currentIndex > 0) {
      const prevIndex = currentIndex - 1;
      setCurrentIndex(prevIndex);
      await StorageService.updateSession(sessionId, { currentIndex: prevIndex });
    }
  }, [currentIndex, sessionId]);

  const handleJumpToIndex = useCallback(async (idx) => {
    if (idx >= 0 && idx < papers.length) {
      setCurrentIndex(idx);
      await StorageService.updateSession(sessionId, { currentIndex: idx });
    }
  }, [papers.length, sessionId]);

  const handleAttachLocalPdf = useCallback(async (fileName, bytes) => {
    const activePaper = papers[currentIndex];
    if (!activePaper || !sessionId) return;
    const sha256 = await computeSha256Hex(bytes);
    const entry = { fileName, sha256, bytes };
    const map = new Map([[activePaper.Paper_ID, entry]]);
    await StorageService.saveSessionPdfBlobs(sessionId, map);
    setActivePaperPdf({ paperId: activePaper.Paper_ID, ...entry });
  }, [papers, currentIndex, sessionId]);

  const handleComplete = useCallback(async () => {
    await StorageService.updateSession(sessionId, { status: 'completed' });
    onNavigate('dashboard');
  }, [sessionId, onNavigate]);

  const isV2 = session?.metadata?.format === 'slr-review';
  const stage = Number(session?.metadata?.stage || 1);
  const stageMeta = isV2 ? getStageMeta(stage) : null;
  const protocol = session?.metadata?.protocol || null;
  const isPoolA = session?.poolType === 'CAL_Pool_A' || session?.poolType === 'pool_a';
  const isPoolC = session?.poolType === 'CAL_Pool_C' || session?.poolType === 'pool_c' || session?.poolType === 'QC_Batch';
  const activePaper = papers[currentIndex];
  const resolvedActivePaperPdf =
    activePaperPdf && activePaper && activePaperPdf.paperId === activePaper.Paper_ID
      ? activePaperPdf
      : null;
  const isValid = checkPaperValidity(activePaper, session);

  useReviewShortcuts({
    session, papersLength: papers.length, currentIndex, activePaper,
    handleInputChange, handlePrevious, handleNext, handleComplete,
    isValid, isPoolA, isV2, stage, protocol,
    isEvaluationOpen, isAutofillOpen, isCookbookOpen,
    setIsAutofillOpen, setIsCookbookOpen, setIsEvaluationOpen, setActiveLeftTab, setSaveStatus,
  });

  return {
    session, papers, currentIndex, activePaper, activePaperPdf: resolvedActivePaperPdf, isV2, stage, stageMeta, protocol, isPoolA, isPoolC, isValid,
    isCookbookOpen, setIsCookbookOpen, saveStatus, activeLeftTab, setActiveLeftTab,
    isEvaluationOpen, setIsEvaluationOpen, isAutofillOpen, setIsAutofillOpen,
    handleInputChange, handleDynamicChange, handleNestedDynamicChange, handleExtractedChange,
    handleQuoteSpanChange, handleAddQuoteSpan, handleRemoveQuoteSpan, handleAutofillAppraisal,
    handleAddReasoningTemplate, handleNext, handlePrevious, handleComplete,
    handleJumpToIndex, handleAttachLocalPdf,
  };
}
