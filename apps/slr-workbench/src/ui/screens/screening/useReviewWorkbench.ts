'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '@/domain/project/project';
import type { ExclusionCode, ScreeningDecision, Stage3ItemKey } from '@/domain/screening/types';
import type { ProtocolVersionUiDto } from '@/ui/types';
import { getProtocolCriteria, getStageCriteria, parseQaItemsFromPrompt } from '@/ui/lib/protocol-criteria';
import { toast } from '@/ui/components/Sonner';
import { getWorkbenchSearchParams, safeStorageGet, safeStorageSet } from '@/ui/lib/workbench-mode';
import { useReviewDraftState, STAGE3_ITEM_KEYS } from './useReviewDraftState';
import { useReviewKeyboardShortcuts } from './useReviewKeyboardShortcuts';
import { useReviewPaging } from './useReviewPaging';
import { useReviewSourceDetail } from './useReviewSourceDetail';
import { useReviewUrlSync } from './useReviewUrlSync';
import {
  addReviewRecordToGroundTruth,
  fetchReviewProjects,
  fetchReviewQueueCounts,
  pinReviewRecordToEdgeCases,
  submitHumanReviewDecision,
} from './reviewWorkbenchApi';
import {
  parseInitialFilter,
  parseInitialStage,
  buildReviewExportUrl,
  mergeCurrentItemWithSource,
} from './reviewWorkbenchHelpers';

export function useReviewWorkbench(initialStage?: string, initialFilter?: string, initialSubFilter?: string) {
  const [projects, setProjects] = useState<ReadonlyArray<Project>>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProtocol, setActiveProtocol] = useState<ProtocolVersionUiDto | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [blindMode, setBlindMode] = useState(false);
  const [showHighlights, setShowHighlights] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = safeStorageGet('slr_review_show_highlights');
      return saved !== null ? saved === 'true' : true;
    }
    return true;
  });
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [autoAdvance, setAutoAdvanceState] = useState<boolean>(() =>
    typeof window !== 'undefined' && safeStorageGet('slr_review_auto_advance') === 'true'
  );
  const [sessionReviewedCount, setSessionReviewedCount] = useState(0);
  const sessionStartedAtRef = useRef<number>(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const setAutoAdvance = useCallback((next: boolean) => {
    setAutoAdvanceState(next);
    safeStorageSet('slr_review_auto_advance', String(next));
  }, []);

  const resetSelection = useCallback(() => {
    setSelectedIndex(0);
    setError(null);
    setNotice(null);
  }, []);

  const paging = useReviewPaging({
    initialStage: parseInitialStage(initialStage),
    initialFilter: parseInitialFilter(initialFilter),
    initialSubFilter: initialSubFilter?.trim() || null,
    onSelectionReset: resetSelection,
    setActiveProtocol,
    onRecordSelected: (idx) => { setSelectedIndex(idx); setNotice(null); },
    onRecordMissing: (recId) => { setSelectedIndex(0); setNotice(recId); },
  });

  const stageCodes = useMemo<readonly ExclusionCode[]>(() => {
    const dyn = getStageCriteria(getProtocolCriteria(activeProtocol), paging.stage).map((c) => c.code as ExclusionCode);
    if (dyn.length > 0) return dyn;
    return paging.stage === 'STAGE_2' ? ['EC-1', 'EC-4', 'EC-5', 'EC-6', 'EC-7', 'EC-8', 'EC-9'] : ['EC-1', 'EC-2', 'EC-3'];
  }, [activeProtocol, paging.stage]);
  const qaItems = useMemo(() => parseQaItemsFromPrompt(activeProtocol?.prompts.stage3.systemPrompt), [activeProtocol?.prompts.stage3.systemPrompt]);
  const stage3Keys = useMemo<readonly Stage3ItemKey[]>(() => (qaItems.length > 0 ? qaItems.map((q) => q.key) : STAGE3_ITEM_KEYS), [qaItems]);

  const safeIndex = paging.items.length === 0 ? 0 : Math.min(selectedIndex, paging.items.length - 1);
  const rawCurrentItem = paging.items[safeIndex] ?? null;

  const { sourceDetail, sourceLoading, reloadSource } = useReviewSourceDetail(
    activeProjectId, rawCurrentItem?.record.id ?? null, paging.stage, paging.protocolVersionId
  );

  const currentItem = mergeCurrentItemWithSource(rawCurrentItem, sourceDetail);
  const isPilotBlind = paging.stage === 'STAGE_3' && Boolean((currentItem as { readonly pilotBlindPending?: boolean } | null)?.pilotBlindPending);
  const draftItem = isPilotBlind && currentItem ? { ...currentItem, status: { ...currentItem.status, latestHumanDecision: null } } : currentItem;
  const draft = useReviewDraftState({ currentItem: draftItem, blindMode: blindMode || isPilotBlind, stage: paging.stage, qaItemKeys: stage3Keys });
  const { viewMode, setViewMode, missingRecordNotice, clearMissingNotice } = useReviewUrlSync({
    stage: paging.stage, filter: paging.filter, subFilter: paging.subFilter, query: paging.query,
    items: paging.items, currentItem, isLoaded: Boolean(paging.workbench),
    setStage: paging.setStage, setFilter: paging.setFilter, setSubFilter: paging.setSubFilter,
    setQuery: paging.setQuery, setSelectedIndex,
  });

  const loadAll = useCallback(async () => {
    setError(null);
    const list = await fetchReviewProjects();
    if (!list) return;
    setProjects(list);
    const savedId = safeStorageGet('slr.activeProjectId');
    const chosen = list.find((p) => p.id === savedId) ?? list[0] ?? null;
    if (chosen) {
      setActiveProjectId(chosen.id);
      safeStorageSet('slr.activeProjectId', chosen.id);
      const urlRecord = typeof window !== 'undefined' ? getWorkbenchSearchParams().get('record') : null;
      await paging.loadData(
        chosen.id, paging.stageRef.current, paging.filter, paging.query,
        paging.protocolVersionId, paging.cursor, paging.subFilter, paging.sort, urlRecord,
      );
    } else {
      setActiveProjectId(null);
      paging.setWorkbench(null);
      paging.setItems([]);
    }
  }, [paging]);

  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    void loadAll();
  }, [loadAll]);

  const moveSelection = useCallback((delta: number): void => {
    if (paging.items.length === 0) return;
    const nextIndex = safeIndex + delta;
    if (nextIndex < 0) {
      if (activeProjectId && paging.workbench?.page?.prevCursor) void paging.handlePrevPage(activeProjectId, true);
      return;
    }
    if (nextIndex >= paging.items.length) {
      if (activeProjectId && paging.workbench?.page?.nextCursor) void paging.handleNextPage(activeProjectId);
      return;
    }
    setSelectedIndex(nextIndex);
  }, [activeProjectId, paging, safeIndex]);

  const handleSaveDecision = useCallback(async (overrideDecision?: ScreeningDecision): Promise<void> => {
    if (!activeProjectId || !currentItem) return;
    if (paging.stage === 'STAGE_3' && !stage3Keys.every((k) => Boolean(draft.draftQaScores[k]))) return;
    setBusy(true);
    setError(null);
    try {
      const numericQaScores: Partial<Record<Stage3ItemKey, number>> = {};
      for (const k of stage3Keys) numericQaScores[k] = Number(draft.draftQaScores[k]);
      const dec = overrideDecision ?? draft.draftDecision;
      const codes = dec === 'INCLUDE' ? [] : draft.draftCodes;
      const effPvId = paging.protocolVersionId ?? activeProtocol?.id ?? undefined;
      const payload = paging.stage === 'STAGE_3'
        ? { action: 'record_stage3_decision', recordId: currentItem.record.id, qaScores: numericQaScores, mode: 'STANDARD', rationale: draft.draftRationale, protocolVersionId: effPvId }
        : { action: 'record_decision', stage: paging.stage, recordId: currentItem.record.id, decision: dec, exclusionCodes: codes, mode: 'STANDARD', rationale: draft.draftRationale, protocolVersionId: effPvId };
      const res = await submitHumanReviewDecision(activeProjectId, payload);
      if (!res.ok) {
        const errMsg = res.error ?? 'Failed to record human decision.';
        setError(errMsg);
        toast.error(errMsg);
        return;
      }

      paging.setItems((prev) => prev.map((it) => it.record.id !== currentItem.record.id ? it : {
        ...it,
        pilotBlindPending: false,
        status: {
          ...it.status, source: 'HUMAN', effectiveDecision: dec,
          effectivePrimaryCode: codes[0] ?? null, effectiveAllCodes: codes,
          effectiveQaTotal: res.humanDecision?.qaTotal ?? it.status.effectiveQaTotal,
          effectiveQaBand: res.humanDecision?.qaBand ?? it.status.effectiveQaBand,
          needsHuman: false, latestHumanDecision: res.humanDecision ?? it.status.latestHumanDecision,
        },
      }));

      void fetchReviewQueueCounts(activeProjectId, {
        stage: paging.stage, filter: paging.filter, protocolVersionId: paging.protocolVersionId,
      }).then((counts) => {
        if (counts) paging.setWorkbench((wb) => (wb ? { ...wb, counts } : null));
      }).catch(() => {});

      void reloadSource();
      setSessionReviewedCount((c) => c + 1);
      const successMsg = paging.stage === 'STAGE_3'
        ? `Saved human Stage 3 appraisal (Total: ${res.humanDecision?.qaTotal ?? '—'} · Band: ${res.humanDecision?.qaBand ?? '—'}).`
        : `Saved human decision (${dec}${codes.length ? `: ${codes.join(', ')}` : ''}).`;
      toast.success(successMsg, { id: 'review-human-decision-toast' });
      if (autoAdvance) moveSelection(1);
    } finally {
      setBusy(false);
    }
  }, [activeProjectId, activeProtocol?.id, autoAdvance, currentItem, draft, moveSelection, paging, reloadSource, stage3Keys]);

  const toggleHighlights = useCallback(() => {
    setShowHighlights((prev) => {
      const next = !prev;
      safeStorageSet('slr_review_show_highlights', String(next));
      return next;
    });
  }, []);

  useReviewKeyboardShortcuts({
    stage: paging.stage,
    stageCodes,
    onSaveDecision: () => void handleSaveDecision(),
    onMoveSelection: moveSelection,
    onSetDecision: (dec) => { draft.setDraftDecision(dec); if (dec === 'INCLUDE') draft.setDraftCodes([]); },
    onSetCodes: draft.setDraftCodes,
    onToggleCode: draft.toggleDraftCode,
    onToggleFlag: () => {
      draft.setDraftRationale((prev) => prev.includes('[FLAGGED]') ? prev.replace('[FLAGGED]', '').trim() : `[FLAGGED] ${prev}`.trim());
    },
    onToggleHelp: () => setShowShortcutHelp((s) => !s),
    onToggleHighlights: toggleHighlights,
  });

  const handlePrefillQaFromAi = useCallback(() => {
    const optMap = new Map(qaItems.map((q) => [q.key, (q.options ?? []).map(String)] as const));
    if (draft.prefillQaFromAi(currentItem?.status.latestStageResult, stage3Keys, optMap)) {
      toast.info('Pre-filled draft QA scores from AI appraisal.');
    }
  }, [currentItem?.status.latestStageResult, draft, qaItems, stage3Keys]);

  const handlePinEdgeCase = useCallback(async () => {
    if (!activeProjectId || !currentItem) return;
    const res = await pinReviewRecordToEdgeCases(activeProjectId, {
      recordId: currentItem.record.id, stage: paging.stage, title: currentItem.record.title,
      abstract: currentItem.record.abstract ?? '', expectedDecision: paging.stage === 'STAGE_3' ? 'INCLUDE' : draft.draftDecision,
      reason: draft.draftRationale.trim() || `Pinned during ${paging.stage} review`,
    });
    if (res.ok) toast.success('Pinned record to Edge Cases.'); else toast.error(res.error ?? 'Failed to pin edge case.');
  }, [activeProjectId, currentItem, draft.draftDecision, draft.draftRationale, paging.stage]);

  const handleAddToGroundTruth = useCallback(async () => {
    if (!activeProjectId || !currentItem) return;
    const res = await addReviewRecordToGroundTruth(activeProjectId, paging.stage, {
      recordId: currentItem.record.id, title: currentItem.record.title, abstract: currentItem.record.abstract ?? '',
      expectedDecision: paging.stage === 'STAGE_3' ? 'INCLUDE' : draft.draftDecision,
      expectedExclusionCodes: draft.draftDecision === 'EXCLUDE' ? [...draft.draftCodes] : undefined,
      rationale: draft.draftRationale.trim() || undefined,
    });
    if (res.ok) toast.success(`Added to ${paging.stage} Ground Truth.`); else toast.error(res.error ?? 'Failed to add to Ground Truth.');
  }, [activeProjectId, currentItem, draft.draftCodes, draft.draftDecision, draft.draftRationale, paging.stage]);

  const reloadCurrentView = useCallback(async () => {
    if (!activeProjectId) return;
    await Promise.all([
      paging.loadData(activeProjectId, paging.stageRef.current, paging.filter, paging.query, paging.protocolVersionId, paging.cursor, paging.subFilter, paging.sort),
      reloadSource(),
    ]);
  }, [activeProjectId, paging, reloadSource]);

  const sessionPacePerHour = sessionReviewedCount >= 2 ? Math.round(sessionReviewedCount / Math.max(0.01, (Date.now() - sessionStartedAtRef.current) / 3_600_000)) : null;
  const exportUrl = buildReviewExportUrl(activeProjectId, paging);
  const resolvePid = (): string | null => {
    if (activeProjectId) return activeProjectId;
    const saved = safeStorageGet('slr.activeProjectId');
    if (saved) { setActiveProjectId(saved); return saved; }
    return null;
  };
  const withPid = <T>(fn: (pid: string, arg: T) => Promise<void>) => (arg: T) => { const pid = resolvePid(); return pid ? fn(pid, arg) : Promise.resolve(); };

  return {
    projects, activeProject: projects.find((p) => p.id === activeProjectId) ?? null, activeProjectId, activeProtocol, stage: paging.stage,
    handleStageChange: (next: Parameters<typeof paging.handleStageChange>[1]) => { const pid = resolvePid(); return pid ? paging.handleStageChange(pid, next, rawCurrentItem?.record.id) : Promise.resolve(); },
    protocolVersionId: paging.protocolVersionId,
    handleProtocolVersionChange: (nextPvId: string) => { const pid = resolvePid(); return pid ? paging.handlePvChange(pid, nextPvId, rawCurrentItem?.record.id) : Promise.resolve(); },
    protocols: paging.protocols, inheritedLabel: paging.inheritedLabel,
    autoSwitchedNotice: paging.autoSwitchedNotice, clearAutoSwitchedNotice: paging.clearAutoSwitchedNotice,
    workbench: paging.workbench, items: paging.items, currentItem, safeIndex, setSelectedIndex, moveSelection,
    filter: paging.filter,
    handleFilterChange: (next: Parameters<typeof paging.handleFilterChange>[1]) => { const pid = resolvePid(); return pid ? paging.handleFilterChange(pid, next, missingRecordNotice) : Promise.resolve(); },
    subFilter: paging.subFilter,
    handleSubFilterChange: (sub: string | null) => { clearMissingNotice(); const pid = resolvePid(); return pid ? paging.handleSubFilterChange(pid, sub) : Promise.resolve(); },
    sort: paging.sort, handleSortChange: withPid(paging.handleSortChange), cursor: paging.cursor,
    handleNextPage: () => { const pid = resolvePid(); return pid ? paging.handleNextPage(pid) : Promise.resolve(); },
    handlePrevPage: () => { const pid = resolvePid(); return pid ? paging.handlePrevPage(pid) : Promise.resolve(); },
    exportUrl, query: paging.query, setQuery: paging.setQuery, handleSearchSubmit: withPid(paging.handleSearchSubmit),
    handleClearSearch: () => { const pid = resolvePid(); return pid ? paging.handleClearSearch(pid) : Promise.resolve(); },
    blindMode, setBlindMode, showHighlights, setShowHighlights, toggleHighlights, showShortcutHelp, setShowShortcutHelp,
    autoAdvance, setAutoAdvance, sessionReviewedCount, sessionPacePerHour,
    draftDecision: draft.draftDecision, setDraftDecision: draft.setDraftDecision, draftCodes: draft.draftCodes, setDraftCodes: draft.setDraftCodes,
    toggleDraftCode: draft.toggleDraftCode, draftQaScores: draft.draftQaScores, setQaItemScore: draft.setQaItemScore,
    draftRationale: draft.draftRationale, setDraftRationale: draft.setDraftRationale,
    handleSaveDecision, handlePrefillQaFromAi, handlePinEdgeCase, handleAddToGroundTruth, reloadCurrentView,
    busy, error, notice: missingRecordNotice ?? notice, loadAll, sourceDetail, sourceLoading, viewMode, setViewMode, clearMissingNotice,
  };
}
