import { useCallback, useState, useRef } from 'react';
import type {
  ProtocolVersionUiDto,
  ReviewQueueFilterUi,
  ReviewQueueItemUiDto,
  ScreeningStageUi,
  Stage1ReviewWorkbenchUiDto,
} from '@/ui/types';
import { formatStageNumber, resolveInheritedStageAutoSwitch } from './NewRunFormSections';
import { toast } from '@/ui/components/Sonner';
import { getWorkbenchSearchParams, syncWorkbenchSearchParams } from '@/ui/lib/workbench-mode';
import { fetchProtocolsAndReviewQueue } from './reviewWorkbenchApi';

export function useReviewPaging(params: {
  readonly initialStage?: ScreeningStageUi;
  readonly initialFilter?: ReviewQueueFilterUi;
  readonly initialSubFilter?: string | null;
  readonly onSelectionReset: () => void;
  readonly setActiveProtocol: (pv: ProtocolVersionUiDto | null) => void;
  readonly onRecordSelected?: (index: number) => void;
  readonly onRecordMissing?: (recordId: string) => void;
}) {
  const { onSelectionReset, setActiveProtocol, onRecordSelected, onRecordMissing } = params;
  const [stage, setStage] = useState<ScreeningStageUi>(params.initialStage ?? 'STAGE_1');
  const stageRef = useRef<ScreeningStageUi>(stage);
  stageRef.current = stage;
  const [filter, setFilter] = useState<ReviewQueueFilterUi>(params.initialFilter ?? 'ALL_SCREENED');
  const [subFilter, setSubFilter] = useState<string | null>(params.initialSubFilter ?? null);
  const [sort, setSort] = useState<string>('NEEDS_HUMAN_FIRST');
  const [cursor, setCursor] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [protocolVersionId, setProtocolVersionId] = useState<string | null>(null);
  const [workbench, setWorkbench] = useState<Stage1ReviewWorkbenchUiDto | null>(null);
  const [items, setItems] = useState<ReadonlyArray<ReviewQueueItemUiDto>>([]);
  const [protocols, setProtocols] = useState<ReadonlyArray<ProtocolVersionUiDto>>([]);
  const [autoSwitchedNotice, setAutoSwitchedNotice] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  const loadData = useCallback(
    async (
      projectId: string,
      nextStage: ScreeningStageUi,
      nextFilter: ReviewQueueFilterUi,
      nextQuery: string,
      nextPvId?: string | null,
      nextCursor?: string | null,
      nextSub?: string | null,
      nextSort?: string,
      targetRecordId?: string | null,
      selectLast?: boolean
    ) => {
      const reqSeq = ++loadSeqRef.current;
      const sp = new URLSearchParams({ stage: nextStage, filter: nextFilter });
      if (nextQuery.trim()) sp.set('query', nextQuery.trim());
      if (nextPvId) sp.set('protocolVersionId', nextPvId);
      if (nextCursor) sp.set('cursor', nextCursor);
      else if (targetRecordId) sp.set('record', targetRecordId);
      if (nextSub) sp.set('subFilter', nextSub);
      if (nextSort) sp.set('sort', nextSort);
      sp.set('limit', '50');

      const { versions, workbench: wbData } = await fetchProtocolsAndReviewQueue(projectId, sp);
      if (reqSeq !== loadSeqRef.current) return;

      let activePvList = protocols;
      if (versions) {
        activePvList = versions;
        setProtocols(versions);
        const activeProject = versions.find((p) => p.status === 'FROZEN') ?? versions[0] ?? null;
        let effPvId = nextPvId ?? null;
        if (!effPvId && activeProject) {
          effPvId = resolveInheritedStageAutoSwitch(nextStage, activeProject.id, versions).targetProtocolId;
        }
        setActiveProtocol(versions.find((p) => p.id === effPvId) ?? activeProject);
        if (effPvId) setProtocolVersionId(effPvId);
      }

      if (wbData) {
        setWorkbench(wbData);
        const loadedItems = wbData.items ?? [];
        setItems(loadedItems);
        if (!nextPvId && wbData.activeProtocolVersionId) {
          const activeProject = activePvList.find((p) => p.status === 'FROZEN') ?? activePvList[0] ?? null;
          const fallbackPvId = activeProject
            ? resolveInheritedStageAutoSwitch(nextStage, activeProject.id, activePvList).targetProtocolId
            : wbData.activeProtocolVersionId;
          setProtocolVersionId(fallbackPvId);
        }
        if (targetRecordId) {
          const foundIdx = loadedItems.findIndex((it) => it.record.id === targetRecordId);
          if (foundIdx >= 0) onRecordSelected?.(foundIdx);
          else onRecordMissing?.(targetRecordId);
        } else if (selectLast && loadedItems.length > 0) {
          onRecordSelected?.(loadedItems.length - 1);
        }
      }
    },
    [onRecordMissing, onRecordSelected, protocols, setActiveProtocol]
  );

  const clearUrlRecord = () => {
    if (typeof window !== 'undefined') {
      const sp = getWorkbenchSearchParams();
      sp.delete('record');
      syncWorkbenchSearchParams(sp);
    }
  };

  const handleStageChange = async (pId: string, next: ScreeningStageUi, targetRecordId?: string | null): Promise<void> => {
    stageRef.current = next;
    setStage(next);
    const nextFilter: ReviewQueueFilterUi = next !== 'STAGE_3' && filter === 'PILOT_SAMPLE' ? 'ALL_SCREENED' : filter;
    if (nextFilter !== filter) setFilter(nextFilter);
    setSubFilter(null);
    setCursor(null);
    setAutoSwitchedNotice(null);
    setWorkbench(null);
    setItems([]);
    onSelectionReset();
    const activeProject = protocols.find((p) => p.status === 'FROZEN') ?? protocols[0] ?? null;
    const targetPvId = activeProject ? resolveInheritedStageAutoSwitch(next, activeProject.id, protocols).targetProtocolId : null;
    if (targetPvId) {
      setProtocolVersionId(targetPvId);
      setActiveProtocol(protocols.find((p) => p.id === targetPvId) ?? null);
    }
    await loadData(pId, next, nextFilter, query, targetPvId, null, null, sort, targetRecordId);
  };

  const handleFilterChange = async (pId: string, next: ReviewQueueFilterUi, targetRecordId?: string | null): Promise<void> => {
    setFilter(next);
    setSubFilter(null);
    setCursor(null);
    if (!targetRecordId) {
      onSelectionReset();
      clearUrlRecord();
    }
    await loadData(pId, stage, next, query, protocolVersionId, null, null, sort, targetRecordId);
  };

  const handleSubFilterChange = async (pId: string, next: string | null): Promise<void> => {
    setSubFilter(next);
    setCursor(null);
    onSelectionReset();
    clearUrlRecord();
    await loadData(pId, stage, filter, query, protocolVersionId, null, next, sort);
  };

  const handleSortChange = async (pId: string, nextSort: string): Promise<void> => {
    setSort(nextSort);
    setCursor(null);
    onSelectionReset();
    clearUrlRecord();
    await loadData(pId, stage, filter, query, protocolVersionId, null, subFilter, nextSort);
  };

  const handleNextPage = async (pId: string): Promise<void> => {
    const nextCur = workbench?.page?.nextCursor;
    if (!nextCur) return;
    setCursor(nextCur);
    onSelectionReset();
    clearUrlRecord();
    await loadData(pId, stage, filter, query, protocolVersionId, nextCur, subFilter, sort);
  };

  const handlePrevPage = async (pId: string, selectLast = false): Promise<void> => {
    const prevCur = workbench?.page?.prevCursor;
    if (!prevCur) return;
    setCursor(prevCur);
    onSelectionReset();
    clearUrlRecord();
    await loadData(pId, stage, filter, query, protocolVersionId, prevCur, subFilter, sort, null, selectLast);
  };

  const handleSearchSubmit = async (pId: string, e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setCursor(null);
    onSelectionReset();
    clearUrlRecord();
    await loadData(pId, stage, filter, query, protocolVersionId, null, subFilter, sort);
  };

  const handleClearSearch = async (pId: string): Promise<void> => {
    setQuery('');
    setCursor(null);
    onSelectionReset();
    clearUrlRecord();
    await loadData(pId, stage, filter, '', protocolVersionId, null, subFilter, sort);
  };

  const handlePvChange = async (pId: string, nextPvId: string, targetRecordId?: string | null): Promise<void> => {
    const autoSwitch = resolveInheritedStageAutoSwitch(stage, nextPvId, protocols);
    const effPvId = autoSwitch.targetProtocolId;
    if (autoSwitch.autoSwitchedMessage) {
      setAutoSwitchedNotice(autoSwitch.autoSwitchedMessage);
      toast.info(autoSwitch.autoSwitchedMessage);
    } else {
      setAutoSwitchedNotice(null);
    }
    setProtocolVersionId(effPvId);
    setActiveProtocol(protocols.find((p) => p.id === effPvId) ?? null);
    setCursor(null);
    await loadData(pId, stage, filter, query, effPvId, null, subFilter, sort, targetRecordId);
  };

  const activeProject = protocols.find((p) => p.status === 'FROZEN') ?? protocols[0] ?? null;
  const inh = activeProject?.stageInheritance?.[stage];
  const inheritedLabel = inh && inh.status === 'inherited'
    ? `v${activeProject.semver} (${formatStageNumber(stage)} from v${inh.sourceSemver})`
    : null;

  return {
    stage, stageRef, setStage, filter, setFilter, subFilter, setSubFilter, sort, cursor,
    query, setQuery, protocolVersionId, setProtocolVersionId, workbench, setWorkbench, items, setItems,
    protocols, autoSwitchedNotice, clearAutoSwitchedNotice: () => setAutoSwitchedNotice(null), inheritedLabel,
    loadData, handleStageChange, handleFilterChange, handleSubFilterChange, handleSortChange,
    handleNextPage, handlePrevPage, handleSearchSubmit, handleClearSearch, handlePvChange,
  };
}
