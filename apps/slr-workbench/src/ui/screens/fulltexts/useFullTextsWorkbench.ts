'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SortingState } from '@tanstack/react-table';
import type { NotRetrievedReason } from '@/domain/fulltext/fulltext-rules';
import type { Project } from '@/domain/project/project';
import { toast } from '@/ui/components/Sonner';
import type {
  BulkFolderMatchSummaryUiDto, FullTextQueueFilterUi, FullTextWorkbenchUiDto,
  ProtocolVersionUiDto, UnpaywallLookupResultUiDto,
} from '@/ui/types';
import { useFullTextsAsyncOps, type ReextractProgressUi } from './useFullTextsAsyncOps';
import {
  executeFullTextAction,
  fetchFullTextsBundle,
  fetchProjectsList,
  parseFullTextActionResponse,
} from './fullTextsApi';

export type { ReextractProgressUi };
export { parseFullTextActionResponse };

export function useFullTextsWorkbench(options?: { readonly initialView?: string; readonly initialRecordId?: string | null }) {
  const [projects, setProjects] = useState<ReadonlyArray<Project>>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProtocol, setActiveProtocol] = useState<ProtocolVersionUiDto | null>(null);
  const [workbench, setWorkbench] = useState<FullTextWorkbenchUiDto | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(options?.initialRecordId ?? null);
  const [filter, setFilter] = useState<FullTextQueueFilterUi>('ALL_SOUGHT');
  const [reasonFilter, setReasonFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [currentView, setCurrentViewState] = useState<'workbench' | 'progress'>(
    options?.initialView === 'progress' ? 'progress' : 'workbench'
  );
  const setCurrentView = (v: 'workbench' | 'progress') => {
    setCurrentViewState(v);
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (v === 'progress') sp.set('view', 'progress'); else sp.delete('view');
      window.history.replaceState(null, '', `?${sp.toString()}`);
    }
  };
  const [folderPath, setFolderPathState] = useState('pdf_library');
  useEffect(() => { const saved = window.localStorage.getItem('slr.lastFullTextFolderPath'); if (saved) setFolderPathState(saved); }, []);
  const setFolderPath = (val: string) => { setFolderPathState(val); if (typeof window !== 'undefined') window.localStorage.setItem('slr.lastFullTextFolderPath', val); };
  const [lastBulkSummary, setLastBulkSummary] = useState<BulkFolderMatchSummaryUiDto | null>(null);
  const [notRetrievedReason, setNotRetrievedReason] = useState<NotRetrievedReason>('NO_ACCESS');
  const [notRetrievedNote, setNotRetrievedNote] = useState('');
  const [unpaywallEnabled, setUnpaywallEnabled] = useState(true);
  const [unpaywallEmail, setUnpaywallEmail] = useState('');
  const [lastUnpaywallLookup, setLastUnpaywallLookup] = useState<UnpaywallLookupResultUiDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeProjectIdRef = useRef(activeProjectId); activeProjectIdRef.current = activeProjectId;
  const loadSeqRef = useRef(0);
  const filterRef = useRef(filter); filterRef.current = filter;
  const reasonFilterRef = useRef(reasonFilter); reasonFilterRef.current = reasonFilter;
  const cursorRef = useRef(cursor); cursorRef.current = cursor;
  const searchQueryRef = useRef(searchQuery); searchQueryRef.current = searchQuery;
  const selectedRecordIdRef = useRef(selectedRecordId); selectedRecordIdRef.current = selectedRecordId;
  const sortingRef = useRef(sorting); sortingRef.current = sorting;

  const loadProjectData = useCallback(
    async (
      projectId: string, recordId?: string | null, nextFilter?: FullTextQueueFilterUi,
      nextReason?: string, nextCursor?: string | null, nextQuery?: string, nextSorting?: SortingState
    ) => {
      const seq = ++loadSeqRef.current;
      const urlRecord = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('record') : null;
      const f = nextFilter !== undefined ? nextFilter : filterRef.current;
      const { protocol, workbench: fData } = await fetchFullTextsBundle({
        projectId,
        targetRecordId: recordId !== undefined ? recordId : (selectedRecordIdRef.current ?? urlRecord),
        filter: f,
        reason: nextReason !== undefined ? nextReason : reasonFilterRef.current,
        cursor: nextCursor !== undefined ? nextCursor : cursorRef.current,
        query: nextQuery !== undefined ? nextQuery : searchQueryRef.current,
        sorting: nextSorting !== undefined ? nextSorting : sortingRef.current,
      });
      if (seq !== loadSeqRef.current) return;
      if (protocol !== undefined) setActiveProtocol(protocol);
      if (fData) {
        setWorkbench(fData); setUnpaywallEnabled(fData.unpaywallConfig.enabled); setUnpaywallEmail(fData.unpaywallConfig.contactEmail);
        if (urlRecord && fData.selectedRecordId && fData.selectedRecordId !== selectedRecordIdRef.current) setSelectedRecordId(fData.selectedRecordId);
        if (fData.prismaCounts.reportsSought === 0 && (fData.totalAttachedFiles ?? 0) > 0 && f === 'ALL_SOUGHT') {
          setFilter('ALL_ATTACHED');
          filterRef.current = 'ALL_ATTACHED';
          void loadProjectData(projectId, recordId, 'ALL_ATTACHED', nextReason, nextCursor, nextQuery, nextSorting);
        }
      }
    },
    []
  );

  useEffect(() => {
    const onPop = () => {
      const sp = new URLSearchParams(window.location.search);
      setCurrentViewState(sp.get('view') === 'progress' ? 'progress' : 'workbench');
      const rec = sp.get('record');
      setSelectedRecordId(rec);
      if (activeProjectId) void loadProjectData(activeProjectId, rec, filterRef.current, reasonFilterRef.current, cursorRef.current);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [activeProjectId, loadProjectData]);

  const loadAll = useCallback(async () => {
    setError(null);
    const list = await fetchProjectsList();
    if (!list) return;
    setProjects(list);
    const savedId = typeof window !== 'undefined' ? window.localStorage.getItem('slr.activeProjectId') : null;
    const chosen = list.find((p) => p.id === savedId) ?? list[0] ?? null;
    if (chosen) {
      setActiveProjectId(chosen.id); activeProjectIdRef.current = chosen.id;
      if (typeof window !== 'undefined') window.localStorage.setItem('slr.activeProjectId', chosen.id);
      await loadProjectData(chosen.id, null, filterRef.current, reasonFilterRef.current, cursorRef.current, searchQueryRef.current, sortingRef.current);
    } else { setActiveProjectId(null); activeProjectIdRef.current = null; setWorkbench(null); }
  }, [loadProjectData]);

  useEffect(() => { void loadAll(); }, [loadAll]);

  const handleSelectRecord = async (recordId: string): Promise<void> => {
    setSelectedRecordId(recordId || null); setLastUnpaywallLookup(null);
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (recordId) sp.set('record', recordId); else sp.delete('record');
      window.history.replaceState(null, '', `?${sp.toString()}`);
    }
    if (activeProjectId) await loadProjectData(activeProjectId, recordId || null, filter, reasonFilter);
  };

  const handleCloseRecord = async (): Promise<void> => { await handleSelectRecord(''); };
  const handleSearchChange = async (nextQuery: string): Promise<void> => {
    setSearchQuery(nextQuery); searchQueryRef.current = nextQuery; setCursor(null);
    const pid = activeProjectIdRef.current ?? (typeof window !== 'undefined' ? window.localStorage.getItem('slr.activeProjectId') : null);
    if (pid) await loadProjectData(pid, null, filterRef.current, reasonFilterRef.current, null, nextQuery, sortingRef.current);
  };
  const handleFilterChange = async (nextFilter: FullTextQueueFilterUi): Promise<void> => {
    setFilter(nextFilter); setCursor(null);
    if (activeProjectId) await loadProjectData(activeProjectId, null, nextFilter, reasonFilter, null, searchQuery, sorting);
  };
  const handleReasonFilterChange = async (nextReason: string): Promise<void> => {
    setReasonFilter(nextReason); setCursor(null);
    if (activeProjectId) await loadProjectData(activeProjectId, null, filter, nextReason, null, searchQuery, sorting);
  };
  const handleSortingChange = async (updater: SortingState | ((old: SortingState) => SortingState)): Promise<void> => {
    const nextSorting = typeof updater === 'function' ? updater(sorting) : updater;
    setSorting(nextSorting); setCursor(null);
    if (activeProjectId) await loadProjectData(activeProjectId, null, filter, reasonFilter, null, searchQuery, nextSorting);
  };

  const postAction = async <T,>(payload: Record<string, unknown>, successMsg?: string, targetRecordId?: string | null): Promise<T | null> => {
    if (!activeProjectId) return null;
    setBusy(true); setError(null); setNotice(null);
    try {
      const outcome = await executeFullTextAction<T>(activeProjectId, payload);
      if (!outcome.ok) { setError(outcome.error); toast.error(outcome.error); return null; }
      if (successMsg) { setNotice(successMsg); toast.success(successMsg); }
      await loadProjectData(activeProjectId, targetRecordId, filter, reasonFilter);
      return outcome.data;
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Network error.';
      setError(msg); toast.error(msg); return null;
    } finally { setBusy(false); }
  };

  const items = workbench?.items ?? [];
  const selectedItem = selectedRecordId
    ? (workbench?.selectedItem?.record.id === selectedRecordId ? workbench.selectedItem : (items.find((i) => i.record.id === selectedRecordId) ?? workbench?.selectedItem ?? null))
    : null;

  const handleBulkMatchFolder = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const trimmed = folderPath.trim();
    if (!trimmed) return;
    const res = await postAction<{ summary: BulkFolderMatchSummaryUiDto }>({ action: 'bulk_match_folder', folderPath: trimmed });
    if (res?.summary) {
      setLastBulkSummary(res.summary);
      toast.success(`Found ${res.summary.proposals?.length ?? res.summary.matchedCount} proposal(s). Review and confirm to attach.`);
    }
  };

  const handleAcceptProposals = async (
    methodFilter: 'ALL' | 'DOI' | 'TITLE_SIMILARITY',
    customProposals?: ReadonlyArray<{ fileName: string; recordId: string; matchedBy?: string }>
  ): Promise<void> => {
    if (!lastBulkSummary?.folderPath) return;
    const targetProposals = customProposals ?? lastBulkSummary.proposals?.map((p) => ({ fileName: p.fileName, recordId: p.recordId, matchedBy: p.matchedBy }));
    const res = await postAction<{ acceptedCount: number; duplicateCount: number }>({
      action: 'accept_proposals', folderPath: lastBulkSummary.folderPath, methodFilter: customProposals ? undefined : methodFilter, proposals: targetProposals,
    });
    if (res) {
      toast.success(`Attached ${res.acceptedCount} full-text report(s).`);
      if (!customProposals) setLastBulkSummary(null);
      else {
        const acceptedNames = new Set(targetProposals?.map((p) => p.fileName) ?? []);
        setLastBulkSummary({ ...lastBulkSummary, proposals: (lastBulkSummary.proposals ?? []).filter((p) => !acceptedNames.has(p.fileName)) });
      }
    }
  };

  const handleAcceptSingleProposal = async (proposal: { fileName: string; recordId: string; matchedBy?: string }): Promise<void> => handleAcceptProposals('ALL', [proposal]);
  const handleAttachFile = async (fileName: string, rawContent: string): Promise<boolean> => {
    if (!selectedItem) return false;
    return Boolean(await postAction({ action: 'attach_manual', recordId: selectedItem.record.id, fileName, rawContent, async: true },
      `Attached full-text report to record: ${fileName} (${selectedItem.record.title.slice(0, 40)}...).`, selectedItem.record.id));
  };
  const handleMarkNotRetrieved = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (selectedItem) await postAction({ action: 'mark_not_retrieved', recordId: selectedItem.record.id, reason: notRetrievedReason, notes: notRetrievedNote },
      `Marked record as not retrieved: "${selectedItem.record.title.slice(0, 40)}..." (${notRetrievedReason}).`, selectedItem.record.id);
  };
  const handleLookupUnpaywall = async (): Promise<void> => {
    if (!selectedItem) return;
    const res = await postAction<{ lookup: { retrieved: boolean; oaUrl: string | null; reason: string } }>({
      action: 'lookup_unpaywall', recordId: selectedItem.record.id, contactEmail: unpaywallEmail.trim() || undefined,
    }, undefined, selectedItem.record.id);
    if (res?.lookup) {
      setLastUnpaywallLookup({ recordId: selectedItem.record.id, ...res.lookup });
      setNotice(res.lookup.retrieved ? `Unpaywall retrieved OA full text.` : `Unpaywall lookup: ${res.lookup.reason}`);
    }
  };

  const refreshCurrentProject = useCallback(async () => {
    if (activeProjectId) await loadProjectData(activeProjectId, selectedRecordIdRef.current, filterRef.current, reasonFilterRef.current, cursorRef.current);
  }, [activeProjectId, loadProjectData]);

  const { batchProgress, reextractProgress, handleRunBatchUnpaywall, handleCancelBatchUnpaywall, handleReextractV2 } =
    useFullTextsAsyncOps(activeProjectId, unpaywallEmail, refreshCurrentProject, setBusy);

  const handleSaveUnpaywallConfig = async (e: React.FormEvent) => { e.preventDefault(); await postAction({ action: 'update_unpaywall_config', enabled: unpaywallEnabled, contactEmail: unpaywallEmail.trim() }, 'Updated Unpaywall configuration.'); };
  const handleConfirmFile = async (fileId: string, note?: string): Promise<void> => { await postAction({ action: 'decide_file', fileId, decision: 'CONFIRM', note }, 'Full text confirmed as correct.', selectedRecordId); };
  const handleRejectFile = async (fileId: string, note?: string): Promise<void> => { await postAction({ action: 'decide_file', fileId, decision: 'REJECT', note }, 'File rejected (needs a new PDF).', selectedRecordId); };
  const handleDeleteFile = async (fileId: string): Promise<void> => { await postAction({ action: 'delete_file', fileId }, 'PDF deleted. Status switched to no PDF.', selectedRecordId); };
  const handleRescanRecord = async (recordId: string): Promise<void> => {
    const res = await postAction<{ found?: boolean; message?: string }>({ action: 'rescan_record_folder', recordId }, undefined, selectedRecordId);
    if (res?.message) { if (res.found) toast.success(res.message); else toast.info(res.message); }
  };
  const handleRunChecks = async (fileId?: string) => {
    const res = await postAction<{ result: { status?: string; checkedCount?: number } }>({ action: 'run_checks', fileId }, undefined, selectedRecordId);
    if (res?.result) {
      if (fileId && res.result.status) toast[res.result.status === 'OK' ? 'success' : 'error'](res.result.status === 'OK' ? '1 file checked: OK' : '1 file checked: failed');
      else toast.success(`Checks complete: ${res.result.checkedCount ?? 0} file(s) checked.`);
    }
  };
  const handleNextPage = async () => { if (activeProjectId && workbench?.nextCursor) { setCursor(workbench.nextCursor); await loadProjectData(activeProjectId, null, filter, reasonFilter, workbench.nextCursor, searchQuery, sorting); } };
  const handlePrevPage = async () => { if (activeProjectId && workbench?.prevCursor) { setCursor(workbench.prevCursor); await loadProjectData(activeProjectId, null, filter, reasonFilter, workbench.prevCursor, searchQuery, sorting); } };
  const handleRerunAllChecks = async () => { const res = await postAction<{ result: { checkedCount: number } }>({ action: 'rerun_all_checks' }, undefined, selectedRecordId); if (res?.result) toast.success(`Re-ran checks: ${res.result.checkedCount} files checked.`); };
  const handleReextractV3 = async () => {
    const res = await postAction<{ result?: { upgradedCount?: number; skippedCount?: number; failedCount?: number } }>(
      { action: 'reextract_v3', async: true },
      undefined,
      selectedRecordId
    );
    if (res?.result) {
      toast.success(`v3 Layout upgrade: ${res.result.upgradedCount ?? 0} upgraded, ${res.result.skippedCount ?? 0} already v3.`);
    }
  };
  const handleBulkConfirmOk = async () => {
    const res = await postAction<{ confirmedCount?: number }>({ action: 'bulk_confirm_ok' }, undefined, selectedRecordId);
    if (res) toast.success(`Bulk confirmed ${res.confirmedCount ?? 0} OK file(s).`);
  };
  const handleDoiUpdated = async (_newDoi: string | null): Promise<void> => { if (activeProjectId) await loadProjectData(activeProjectId, selectedRecordId, filter, reasonFilter, cursor, searchQuery, sorting); };

  return {
    projects, activeProject: projects.find((p) => p.id === activeProjectId) ?? null, activeProjectId, activeProtocol,
    workbench, items, selectedItem, selectedRecordId, selectedFilePages: workbench?.selectedFilePages ?? [],
    filter, handleFilterChange, reasonFilter, handleReasonFilterChange, availableReasons: workbench?.availableReasons ?? [],
    filterCounts: workbench?.filterCounts, sorting, handleSortingChange,
    searchQuery, handleSearchChange, currentView, setCurrentView, handleSelectRecord, handleCloseRecord, folderPath, setFolderPath,
    lastBulkSummary, handleBulkMatchFolder, handleAcceptProposals, handleAcceptSingleProposal, handleAttachFile,
    handleConfirmFile, handleRejectFile, handleDeleteFile, handleRescanRecord, handleRunChecks, handleRerunAllChecks, handleReextractV2, handleReextractV3, handleBulkConfirmOk,
    notRetrievedReason, setNotRetrievedReason, notRetrievedNote, setNotRetrievedNote, handleMarkNotRetrieved,
    unpaywallEnabled, setUnpaywallEnabled, unpaywallEmail, setUnpaywallEmail, lastUnpaywallLookup, handleLookupUnpaywall,
    handleSaveUnpaywallConfig, handleRunBatchUnpaywall, handleCancelBatchUnpaywall, batchProgress, reextractProgress,
    totalCount: workbench?.totalCount ?? items.length, hasNextPage: Boolean(workbench?.hasNextPage), hasPrevPage: Boolean(workbench?.hasPrevPage),
    handleNextPage, handlePrevPage, handleDoiUpdated, busy, error, notice, loadAll,
  };
}
