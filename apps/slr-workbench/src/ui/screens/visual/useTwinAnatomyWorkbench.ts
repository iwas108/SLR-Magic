'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { safeStorageGet } from '@/ui/lib/workbench-mode';
import { DEFAULT_ANATOMY_FILTERS, filterAnatomyScenes, type AnatomyFilterState } from '@/domain/visual/scene-filters';
import type { SceneModel } from '@/domain/visual/scene-model';
import { sortAnatomyScenes, type AnatomySortBy } from '@/domain/visual/scene-sort';
import type { ProjectSummary } from '@/ui/screens/reports/reporting-workbench-types';
import type {
  AnatomySelection,
  AnatomyViewMode,
  RendererMode,
  TwinAnatomyResponseDto,
  VisualTemplateSummaryDto,
} from './visual-types';
import {
  fetchVisualAnatomy,
  fetchVisualProjects,
  fetchVisualTemplates,
  getDomTheme,
  readInitialAnatomyParams,
} from './twinAnatomyApi';

export interface TwinAnatomyWorkbenchState {
  readonly projects: readonly ProjectSummary[];
  readonly activeProjectId: string | null;
  readonly templates: readonly VisualTemplateSummaryDto[];
  readonly selectedTemplateFile: string;
  readonly setSelectedTemplateFile: (file: string) => void;
  readonly data: TwinAnatomyResponseDto | null;
  readonly busy: boolean;
  readonly error: string | null;
  readonly theme: 'light' | 'dark';
  readonly viewMode: AnatomyViewMode;
  readonly setViewMode: (mode: AnatomyViewMode) => void;
  readonly rendererMode: RendererMode;
  readonly setRendererMode: (mode: RendererMode) => void;
  readonly showIdealGhost: boolean;
  readonly setShowIdealGhost: (v: boolean) => void;
  readonly pausePulse: boolean;
  readonly setPausePulse: (v: boolean) => void;
  readonly filters: AnatomyFilterState;
  readonly updateFilters: (patch: Partial<AnatomyFilterState>) => void;
  readonly resetFilters: () => void;
  readonly applyCohortFilter: (patch: Partial<AnatomyFilterState>) => void;
  readonly sortBy: AnatomySortBy;
  readonly setSortBy: (s: AnatomySortBy) => void;
  readonly filteredScenes: readonly SceneModel[];
  readonly selectedScene: SceneModel | null;
  readonly selectedRecordId: string | null;
  readonly setSelectedRecordId: (id: string | null) => void;
  readonly compareRecordId: string | null;
  readonly setCompareRecordId: (id: string | null) => void;
  readonly pinToCompare: (recordId: string) => void;
  readonly selectedTarget: AnatomySelection;
  readonly setSelectedTarget: (t: AnatomySelection) => void;
  readonly domainOptions: readonly string[];
  readonly hasCompatibleTemplate: boolean;
  readonly totalCodedStudies: number | null;
  readonly reload: () => Promise<void>;
}

export function useTwinAnatomyWorkbench(initialRecordId?: string): TwinAnatomyWorkbenchState {
  const initParams = useMemo(readInitialAnatomyParams, []);
  const [projects, setProjects] = useState<readonly ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [templates, setTemplates] = useState<readonly VisualTemplateSummaryDto[]>([]);
  const [selectedTemplateFile, setSelectedTemplateFile] = useState('edge-dt-anatomy.v2.yaml');
  const [data, setData] = useState<TwinAnatomyResponseDto | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(getDomTheme);
  const [viewMode, setViewMode] = useState<AnatomyViewMode>(initParams.viewMode);
  const [rendererMode, setRendererMode] = useState<RendererMode>('3d');
  const [showIdealGhost, setShowIdealGhost] = useState(true);
  const [pausePulse, setPausePulse] = useState(false);
  const [filters, setFilters] = useState<AnatomyFilterState>(initParams.filters);
  const [sortBy, setSortBy] = useState<AnatomySortBy>('default');
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(initialRecordId ?? null);
  const [compareRecordId, setCompareRecordId] = useState<string | null>(initParams.compareId);
  const [selectedTarget, setSelectedTarget] = useState<AnatomySelection>(null);
  const [totalCodedStudies, setTotalCodedStudies] = useState<number | null>(null);

  useEffect(() => {
    if (initialRecordId) {
      setSelectedRecordId(initialRecordId);
      setSelectedTarget(null);
    }
  }, [initialRecordId]);

  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const syncedTemplateKeyRef = useRef<string | null>(null);
  const loadedTemplatesProjectRef = useRef<string | null>(null);
  const templatesRef = useRef<readonly VisualTemplateSummaryDto[]>([]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    setTheme(getDomTheme());
    const obs = new MutationObserver(() => setTheme(getDomTheme()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchVisualProjects()
      .then((list) => {
        if (cancelled) return;
        setProjects(list);
        const saved = safeStorageGet('slr.activeProjectId');
        const chosen = saved && list.some((p) => p.id === saved) ? saved : (list[0]?.id ?? null);
        setActiveProjectId(chosen);
        if (!chosen) setBusy(false);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Error loading projects');
          setBusy(false);
        }
      });
    return () => { cancelled = true; };
  }, []);

  const loadVisualData = useCallback(async (projectId: string, tplFile: string, forceTemplates = false) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const seq = ++seqRef.current;
    setBusy(true);
    setError(null);
    const shouldFetchTemplates = forceTemplates || loadedTemplatesProjectRef.current !== projectId;
    try {
      let effectiveTpl = tplFile;
      let resolvedActiveTemplate: string | null = null;
      if (shouldFetchTemplates) {
        setData(null);
        setTotalCodedStudies(null);
        const tplJson = await fetchVisualTemplates(projectId, ctrl.signal);
        if (seq !== seqRef.current) return;
        if (tplJson) {
          loadedTemplatesProjectRef.current = projectId;
          templatesRef.current = tplJson.templates;
          setTemplates(tplJson.templates);
          const selectable = tplJson.templates.filter((t) => t.selectable);
          if (selectable.length === 0) {
            setData(null);
            setError(null);
            void fetch(`/api/projects/${encodeURIComponent(projectId)}/visual/codebook-metrics`, { signal: ctrl.signal })
              .then((r) => (r.ok ? r.json() : null))
              .then((m: { totalCodedStudies?: number } | null) => {
                if (seq === seqRef.current && typeof m?.totalCodedStudies === 'number') {
                  setTotalCodedStudies(m.totalCodedStudies);
                }
              })
              .catch(() => {});
            return;
          }
          const active = tplJson.activeTemplate;
          effectiveTpl = selectable.some((t) => t.fileName === tplFile)
            ? tplFile
            : active && selectable.some((t) => t.fileName === active)
              ? active
              : selectable[0]!.fileName;
          if (effectiveTpl !== tplFile) {
            resolvedActiveTemplate = effectiveTpl;
            syncedTemplateKeyRef.current = `${projectId}:${effectiveTpl}`;
            setSelectedTemplateFile(effectiveTpl);
          }
        }
      } else if (
        templatesRef.current.length > 0 &&
        !templatesRef.current.some((t) => t.fileName === effectiveTpl && t.selectable)
      ) {
        setData(null); setError(null); return;
      }

      const anatJson = await fetchVisualAnatomy(projectId, effectiveTpl, ctrl.signal);
      if (seq !== seqRef.current) return;
      setData(anatJson);
      if (resolvedActiveTemplate && anatJson.template?.fileName === resolvedActiveTemplate) {
        syncedTemplateKeyRef.current = `${projectId}:${resolvedActiveTemplate}`;
      }
      const nextScenes = Array.isArray(anatJson.scenes) ? anatJson.scenes : [];
      setSelectedRecordId((prev) => (prev && nextScenes.some((s) => s.recordId === prev) ? prev : (nextScenes[0]?.recordId ?? null)));
      setSelectedTarget(null);
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return;
      if (seq === seqRef.current) setError(e instanceof Error ? e.message : 'Failed to load anatomy');
    } finally {
      if (seq === seqRef.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!activeProjectId) return;
    const key = `${activeProjectId}:${selectedTemplateFile}`;
    if (syncedTemplateKeyRef.current === key) { syncedTemplateKeyRef.current = null; return; }
    void loadVisualData(activeProjectId, selectedTemplateFile);
  }, [activeProjectId, selectedTemplateFile, loadVisualData]);

  const domainOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of data?.scenes ?? []) {
      const asset = s.nodes.find((n) => n.kind === 'asset');
      for (const d of asset?.domainLabels ?? []) set.add(d);
    }
    return Array.from(set).sort();
  }, [data]);

  const updateFilters = useCallback((patch: Partial<AnatomyFilterState>) => setFilters((prev) => ({ ...prev, ...patch })), []);
  const resetFilters = useCallback(() => setFilters(DEFAULT_ANATOMY_FILTERS), []);
  const applyCohortFilter = useCallback((patch: Partial<AnatomyFilterState>) => {
    setFilters({ ...DEFAULT_ANATOMY_FILTERS, ...patch });
    setViewMode('gallery');
  }, []);

  const pinToCompare = useCallback((recordId: string) => {
    const scenes = data?.scenes ?? [];
    setSelectedRecordId(recordId);
    setSelectedTarget(null);
    setCompareRecordId((prev) =>
      prev && prev !== recordId && scenes.some((s) => s.recordId === prev)
        ? prev
        : (scenes.find((s) => s.recordId !== recordId)?.recordId ?? null)
    );
    setViewMode('compare');
  }, [data]);

  const filteredScenes = useMemo(() => sortAnatomyScenes(filterAnatomyScenes(data?.scenes ?? [], filters), sortBy), [data, filters, sortBy]);
  const selectedScene = useMemo(() => {
    const list = data?.scenes ?? [];
    return list.find((s) => s.recordId === selectedRecordId) ?? filteredScenes[0] ?? null;
  }, [data, selectedRecordId, filteredScenes]);

  return {
    projects, activeProjectId, templates, selectedTemplateFile, setSelectedTemplateFile,
    data, busy, error, theme, viewMode, setViewMode, rendererMode, setRendererMode,
    showIdealGhost, setShowIdealGhost, pausePulse, setPausePulse, filters, updateFilters,
    resetFilters, applyCohortFilter, sortBy, setSortBy, filteredScenes, selectedScene,
    selectedRecordId, setSelectedRecordId: (id) => { setSelectedRecordId(id); setSelectedTarget(null); },
    compareRecordId, setCompareRecordId, pinToCompare, selectedTarget, setSelectedTarget,
    domainOptions, hasCompatibleTemplate: templates.some((t) => t.selectable),
    totalCodedStudies,
    reload: async () => { if (activeProjectId) await loadVisualData(activeProjectId, selectedTemplateFile, true); },
  };
}
