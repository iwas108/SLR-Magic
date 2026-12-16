import type { Project } from '@/domain/project/project';
import type { ProtocolVersionUiDto } from '@/ui/types';
import type { UiValidationWorkbench } from '@/ui/validation-types';

export async function fetchValidationInitData(savedId: string | null): Promise<{
  projects: Project[];
  chosen: Project | null;
  frozenProtocol: ProtocolVersionUiDto | null;
} | null> {
  const projRes = await fetch('/api/projects');
  if (!projRes.ok) return null;
  const projData = (await projRes.json()) as { projects?: Project[] };
  const projects = projData.projects ?? [];
  const chosen = (savedId && projects.some((p) => p.id === savedId)) ? savedId : (projects[0]?.id ?? null);
  const chosenProject = projects.find((p) => p.id === chosen) ?? null;
  let frozenProtocol: ProtocolVersionUiDto | null = null;
  if (chosenProject) {
    const protRes = await fetch(`/api/projects/${chosenProject.id}/protocols`);
    if (protRes.ok) {
      const protData = (await protRes.json()) as { versions?: ProtocolVersionUiDto[] };
      frozenProtocol = protData.versions?.find((v) => v.status === 'FROZEN') ?? protData.versions?.[0] ?? null;
    }
  }
  return { projects, chosen: chosenProject, frozenProtocol };
}

export async function fetchValidationWorkbenchData(
  projectId: string,
  sampleId?: string | null,
): Promise<{ data?: UiValidationWorkbench; error?: string }> {
  const qs = sampleId ? `?sampleId=${encodeURIComponent(sampleId)}` : '';
  const res = await fetch(`/api/projects/${projectId}/validation${qs}`);
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    return { error: errData.error ?? 'Failed to load validation workbench.' };
  }
  return { data: (await res.json()) as UiValidationWorkbench };
}

export async function postValidationAction<T>(
  projectId: string,
  body: Record<string, unknown>,
  fallbackError: string,
): Promise<{ data?: T; error?: string }> {
  const res = await fetch(`/api/projects/${projectId}/validation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    return { error: errData.error ?? fallbackError };
  }
  return { data: (await res.json()) as T };
}
