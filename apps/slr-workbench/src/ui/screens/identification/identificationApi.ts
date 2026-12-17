import type { Project } from '@/domain/project/project';
import type { IdentificationOverviewUiDto, ProtocolVersionUiDto } from '@/ui/types';

export async function fetchIdentificationProjects(): Promise<Project[] | null> {
  const res = await fetch('/api/projects');
  if (!res.ok) return null;
  const data = (await res.json()) as { projects: Project[] };
  return data.projects;
}

export async function fetchIdentificationProjectData(projectId: string): Promise<{
  protocol: ProtocolVersionUiDto | null;
  overview: IdentificationOverviewUiDto | null;
}> {
  const [protRes, idRes] = await Promise.all([
    fetch(`/api/projects/${projectId}/protocols`),
    fetch(`/api/projects/${projectId}/identification`),
  ]);
  const protocol = protRes.ok
    ? ((await protRes.json()) as { versions: ProtocolVersionUiDto[] }).versions[0] ?? null
    : null;
  const overview = idRes.ok
    ? ((await idRes.json()) as IdentificationOverviewUiDto)
    : null;
  return { protocol, overview };
}

export async function postIdentificationAction<T>(
  projectId: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; body?: T; error?: string }> {
  const res = await fetch(`/api/projects/${projectId}/identification`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) return { ok: false, error: body.error ?? 'Operation failed.' };
  return { ok: true, body };
}
