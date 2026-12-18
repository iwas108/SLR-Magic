import { buildJourneyRecordsQueryParams, buildJourneySourceQueryParams } from './journey-fetch-helpers';
import type {
  JourneyFlowGraph,
  JourneyProjectSummary,
  JourneyProtocolOption,
  JourneyRecordRowDto,
  JourneySourceRowDto,
  JourneyUiFilters,
  RecordJourneyDetailDto,
} from './journey-types';

export async function fetchJourneyProjects(): Promise<JourneyProjectSummary[]> {
  const res = await fetch('/api/projects');
  if (!res.ok) return [];
  const body = (await res.json()) as { projects?: JourneyProjectSummary[] };
  return body.projects ?? [];
}

export async function fetchJourneyProtocols(projectId: string): Promise<JourneyProtocolOption[]> {
  const res = await fetch(`/api/projects/${projectId}/protocol`);
  if (!res.ok) return [];
  const data = (await res.json()) as { versions?: JourneyProtocolOption[] };
  return data.versions ?? [];
}

export async function fetchJourneyFlow(
  projectId: string,
  arm: JourneyUiFilters['arm'],
  protocolVersionId: string,
  signal: AbortSignal
): Promise<JourneyFlowGraph | null> {
  const qs = new URLSearchParams({ view: 'flow', arm });
  if (protocolVersionId) qs.set('protocolVersionId', protocolVersionId);
  const res = await fetch(`/api/projects/${projectId}/journey?${qs.toString()}`, { signal });
  return res.ok ? ((await res.json()) as JourneyFlowGraph) : null;
}

export async function fetchJourneyList(
  projectId: string,
  filters: JourneyUiFilters,
  activeProtocolId: string,
  debouncedQ: string,
  signal: AbortSignal
): Promise<
  | { scope: 'sources'; items: JourneySourceRowDto[]; total: number }
  | { scope: 'records'; items: JourneyRecordRowDto[]; total: number; sourceDbs: string[]; exclusionCodes?: string[] }
> {
  const qVal = debouncedQ.trim();
  const qs = filters.scope === 'sources'
    ? buildJourneySourceQueryParams(filters, activeProtocolId, qVal)
    : buildJourneyRecordsQueryParams(filters, activeProtocolId, qVal);
  const res = await fetch(`/api/projects/${projectId}/journey?${qs.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(filters.scope === 'sources' ? 'Failed to load source rows' : 'Failed to load journey records');
  }
  if (filters.scope === 'sources') {
    const body = (await res.json()) as { items: JourneySourceRowDto[]; total: number };
    return { scope: 'sources', items: body.items, total: body.total };
  }
  const body = (await res.json()) as { items: JourneyRecordRowDto[]; total: number; sourceDbs: string[]; exclusionCodes?: string[] };
  return { scope: 'records', items: body.items, total: body.total, sourceDbs: body.sourceDbs, exclusionCodes: body.exclusionCodes };
}

export async function fetchJourneyDetail(
  projectId: string,
  recordId: string,
  protocolVersionId: string,
  signal: AbortSignal
): Promise<{ ok: true; dto: RecordJourneyDetailDto } | { ok: false; error: string }> {
  const qs = new URLSearchParams({ recordId });
  if (protocolVersionId) qs.set('protocolVersionId', protocolVersionId);
  const res = await fetch(`/api/projects/${projectId}/journey?${qs.toString()}`, { signal });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: errBody.error ?? 'Record journey detail is unavailable for this record.' };
  }
  return { ok: true, dto: (await res.json()) as RecordJourneyDetailDto };
}
