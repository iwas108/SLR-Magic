import { getWorkbenchSearchParams } from '@/ui/lib/workbench-mode';
import {
  DEFAULT_ANATOMY_FILTERS,
  type AnatomyFilterState,
  type AnatomyQaBandFilter,
} from '@/domain/visual/scene-filters';
import type { ProjectSummary } from '@/ui/screens/reports/reporting-workbench-types';
import type {
  AnatomyViewMode,
  TwinAnatomyResponseDto,
  VisualTemplateSummaryDto,
} from './visual-types';

export function getDomTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

export function readInitialAnatomyParams(): {
  viewMode: AnatomyViewMode;
  filters: AnatomyFilterState;
  compareId: string | null;
} {
  if (typeof window === 'undefined') {
    return { viewMode: 'single', filters: DEFAULT_ANATOMY_FILTERS, compareId: null };
  }
  const sp = getWorkbenchSearchParams();
  const rawView = sp.get('view');
  const viewMode: AnatomyViewMode =
    rawView === 'compare' || rawView === 'gallery' || rawView === 'cohort' ? rawView : 'single';
  const rawQa = (sp.get('qaBand') ?? '').toUpperCase();
  const qaBand: AnatomyQaBandFilter =
    rawQa === 'HIGH' || rawQa === 'MODERATE' || rawQa === 'LOW' ? rawQa : 'ALL';
  const domain = sp.get('domain') || 'ALL';
  const coreTriadOnly = sp.get('coreTriad') === '1' || sp.get('coreTriad') === 'true';
  return {
    viewMode,
    filters: { ...DEFAULT_ANATOMY_FILTERS, domain, qaBand, coreTriadOnly },
    compareId: sp.get('compare') ?? null,
  };
}

export async function fetchVisualProjects(): Promise<ProjectSummary[]> {
  const res = await fetch('/api/projects');
  if (!res.ok) throw new Error('Failed to load projects');
  const json = (await res.json()) as { projects: ProjectSummary[] };
  return json.projects ?? [];
}

export async function fetchVisualTemplates(
  projectId: string,
  signal: AbortSignal
): Promise<{ templates: VisualTemplateSummaryDto[]; activeTemplate?: string } | null> {
  const res = await fetch(`/api/projects/${projectId}/visual/templates`, { signal });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    templates: VisualTemplateSummaryDto[];
    activeTemplate?: string;
  };
  return { templates: json.templates ?? [], activeTemplate: json.activeTemplate };
}

export async function fetchVisualAnatomy(
  projectId: string,
  templateFile: string,
  signal: AbortSignal
): Promise<TwinAnatomyResponseDto> {
  const res = await fetch(
    `/api/projects/${projectId}/visual/anatomy?template=${encodeURIComponent(templateFile)}`,
    { signal }
  );
  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error ?? `Failed to load twin anatomy (${res.status})`);
  }
  return (await res.json()) as TwinAnatomyResponseDto;
}
