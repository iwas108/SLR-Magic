import type { SearchArm, SourceDatabase } from '@/domain/identification/types';
import type { Project } from '@/domain/project/project';
import type { ProtocolVersionUiDto, RecordDetailUiDto, RecordListItemUiDto } from '@/ui/types';

export async function fetchProjectsAndInitialProtocol(savedId: string | null): Promise<{
  projects: Project[];
  chosen: Project | null;
  protocol: ProtocolVersionUiDto | null;
} | null> {
  const res = await fetch('/api/projects');
  if (!res.ok) return null;
  const data = (await res.json()) as { projects: Project[] };
  const chosen = data.projects.find((p) => p.id === savedId) ?? data.projects[0] ?? null;
  let protocol: ProtocolVersionUiDto | null = null;
  if (chosen) {
    const protRes = await fetch(`/api/projects/${chosen.id}/protocols`);
    if (protRes.ok) {
      const pData = (await protRes.json()) as { versions: ProtocolVersionUiDto[] };
      protocol = pData.versions[0] ?? null;
    }
  }
  return { projects: data.projects, chosen, protocol };
}

export async function fetchProjectRecords(
  projectId: string,
  filters: {
    query: string;
    sourceDb: SourceDatabase | 'ALL';
    searchArm: SearchArm | 'ALL';
    status: 'CANONICAL' | 'MERGED' | 'EMPTY_DOI' | 'ALL';
    tagFilter: string;
  },
): Promise<{
  records: RecordListItemUiDto[];
  totalCanonical: number;
  totalMerged: number;
  benchmarkCount: number;
} | null> {
  const params = new URLSearchParams({
    query: filters.query,
    sourceDb: filters.sourceDb,
    searchArm: filters.searchArm,
    status: filters.status,
    tag: filters.tagFilter,
  });
  const res = await fetch(`/api/projects/${projectId}/records?${params.toString()}`);
  if (!res.ok) return null;
  return (await res.json()) as {
    records: RecordListItemUiDto[];
    totalCanonical: number;
    totalMerged: number;
    benchmarkCount: number;
  };
}

export async function fetchRecordDetail(
  projectId: string,
  recordId: string,
): Promise<RecordDetailUiDto | null> {
  const res = await fetch(
    `/api/projects/${projectId}/records?recordId=${encodeURIComponent(recordId)}`
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { detail: RecordDetailUiDto };
  return data.detail;
}

export async function toggleRecordTag(
  projectId: string,
  recordId: string,
  tag: string,
): Promise<void> {
  await fetch(`/api/projects/${projectId}/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'toggle_tag', recordId, tag }),
  });
}
