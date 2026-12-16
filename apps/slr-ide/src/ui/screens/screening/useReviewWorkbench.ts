'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Project } from '@/domain/project/project';
import type { ScreeningDecision, Stage3ItemKey } from '@/domain/screening/types';
import type { ProtocolVersionUiDto } from '@/ui/types';
import { toast } from '@/ui/components/Sonner';
import { getWorkbenchSearchParams, safeStorageGet, safeStorageSet } from '@/ui/lib/workbench-mode';
import { useReviewDraftState, STAGE3_ITEM_KEYS } from './useReviewDraftState';
import { useReviewKeyboardShortcuts } from './useReviewKeyboardShortcuts';
import { useReviewPaging } from './useReviewPaging';
import { useReviewSourceDetail } from './useReviewSourceDetail';
import { useReviewUrlSync } from './useReviewUrlSync';
import {
  fetchReviewProjects,
  fetchReviewQueueCounts,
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const safeIndex = paging.items.length === 0 ? 0 : Math.min(selectedIndex, paging.items.length - 1);
  const rawCurrentItem = paging.items[safeIndex] ?? null;

  const { sourceDetail, sourceLoading, reloadSource } = useReviewSourceDetail(
    activeProjectId, rawCurrentItem?.record.id ?? null, paging.stage, paging.protocolVersionId
  );

  const currentItem = mergeCurrentItemWithSource(rawCurrentItem, sourceDetail);
  const isPilotBlind = paging.stage === 'STAGE_3' && Boolean((currentItem as { readonly pilotBlindPending?: boolean } | null)?.pilotBlindPending);
  const draftItem = isPilotBlind && currentItem ? { ...currentItem, status: { ...currentItem.status, latestHumanDecision: null } } : currentItem;
  const draft = useReviewDraftState({ currentItem: draftItem, blindMode: blindMode || isPilotBlind, stage: paging.stage });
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
      if (activeProjectId && paging.workbench?.page?.prevCursor) void paging.handlePrevPage(activeProjectId);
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
    if (paging.stage === 'STAGE_3' && !STAGE3_ITEM_KEYS.every((k) => Boolean(draft.draftQaScores[k]))) return;
    setBusy(true);
    setError(null);
    try {
      const numericQaScores: Partial<Record<Stage3ItemKey, number>> = {};
      for (const k of STAGE3_ITEM_KEYS) numericQaScores[k] = Number(draft.draftQaScores[k]);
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
      const successMsg = paging.stage === 'STAGE_3'
        ? `Saved human Stage 3 appraisal (Total: ${res.humanDecision?.qaTotal ?? '—'} · Band: ${res.humanDecision?.qaBand ?? '—'}).`
        : `Saved human decision (${dec}${codes.length ? `: ${codes.join(', ')}` : ''}).`;
      toast.success(successMsg, { id: 'review-human-decision-toast' });
    } finally {
      setBusy(false);
    }
  }, [activeProjectId, activeProtocol?.id, currentItem, draft, paging, reloadSource]);

  const toggleHighlights = useCallback(() => {
    setShowHighlights((prev) => {
      const next = !prev;
      safeStorageSet('slr_review_show_highlights', String(next));
      return next;
    });
  }, []);

  useReviewKeyboardShortcuts({
    stage: paging.stage,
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

  const exportUrl = buildReviewExportUrl(activeProjectId, paging);
  const resolvePid = (): string | null => {
    if (activeProjectId) return activeProjectId;
    const saved = safeStorageGet('slr.activeProjectId');
    if (saved) { setActiveProjectId(saved); return saved; }
    return null;
  };
  const withPid = <T>(fn: (pid: string, arg: T) => Promise<void>) => (arg: T) => {
    const pid = resolvePid();
    return pid ? fn(pid, arg) : Promise.resolve();
  };

  return {
    projects, activeProject: projects.find((p) => p.id === activeProjectId) ?? null,
    activeProjectId, activeProtocol, stage: paging.stage,
    handleStageChange: (next: Parameters<typeof paging.handleStageChange>[1]) => {
      const pid = resolvePid(); return pid ? paging.handleStageChange(pid, next, rawCurrentItem?.record.id) : Promise.resolve();
    },
    protocolVersionId: paging.protocolVersionId,
    handleProtocolVersionChange: (nextPvId: string) => {
      const pid = resolvePid(); return pid ? paging.handlePvChange(pid, nextPvId, rawCurrentItem?.record.id) : Promise.resolve();
    },
    protocols: paging.protocols, inheritedLabel: paging.inheritedLabel,
    autoSwitchedNotice: paging.autoSwitchedNotice, clearAutoSwitchedNotice: paging.clearAutoSwitchedNotice,
    workbench: paging.workbench, items: paging.items, currentItem, safeIndex, setSelectedIndex, moveSelection,
    filter: paging.filter,
    handleFilterChange: (next: Parameters<typeof paging.handleFilterChange>[1]) => {
      const pid = resolvePid(); return pid ? paging.handleFilterChange(pid, next, missingRecordNotice) : Promise.resolve();
    },
    subFilter: paging.subFilter,
    handleSubFilterChange: (sub: string | null) => {
      clearMissingNotice();
      const pid = resolvePid();
      return pid ? paging.handleSubFilterChange(pid, sub) : Promise.resolve();
    },
    sort: paging.sort, handleSortChange: withPid(paging.handleSortChange), cursor: paging.cursor,
    handleNextPage: () => { const pid = resolvePid(); return pid ? paging.handleNextPage(pid) : Promise.resolve(); },
    handlePrevPage: () => { const pid = resolvePid(); return pid ? paging.handlePrevPage(pid) : Promise.resolve(); },
    exportUrl, query: paging.query, setQuery: paging.setQuery, handleSearchSubmit: withPid(paging.handleSearchSubmit),
    handleClearSearch: () => { const pid = resolvePid(); return pid ? paging.handleClearSearch(pid) : Promise.resolve(); },
    blindMode, setBlindMode, showHighlights, setShowHighlights, toggleHighlights, showShortcutHelp, setShowShortcutHelp,
    draftDecision: draft.draftDecision, setDraftDecision: draft.setDraftDecision, draftCodes: draft.draftCodes, setDraftCodes: draft.setDraftCodes,
    toggleDraftCode: draft.toggleDraftCode, draftQaScores: draft.draftQaScores, setQaItemScore: draft.setQaItemScore,
    draftRationale: draft.draftRationale, setDraftRationale: draft.setDraftRationale,
    handleSaveDecision, busy, error, notice: missingRecordNotice ?? notice, loadAll, sourceDetail, sourceLoading, viewMode, setViewMode, clearMissingNotice,
  };
}
