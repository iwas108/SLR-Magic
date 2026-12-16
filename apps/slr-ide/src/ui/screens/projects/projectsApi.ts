import type { ProjectDto } from '@/ui/types';

export async function fetchAllProjects(): Promise<ProjectDto[] | null> {
  const res = await fetch('/api/projects');
  if (!res.ok) return null;
  const data = (await res.json()) as { projects: ProjectDto[] };
  return data.projects;
}

export async function createProjectRequest(input: {
  readonly name: string;
  readonly description: string;
}): Promise<{ project?: ProjectDto; error?: string }> {
  const res = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { project?: ProjectDto; error?: string };
  if (!res.ok || !data.project) {
    return { error: data.error ?? 'Failed to create project.' };
  }
  return { project: data.project };
}

export async function renameProjectRequest(
  projectId: string,
  input: { readonly name: string; readonly description: string },
): Promise<{ project?: ProjectDto; error?: string }> {
  const res = await fetch(`/api/projects/${projectId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { project?: ProjectDto; error?: string };
  if (!res.ok || !data.project) {
    return { error: data.error ?? `Failed to update project (id: ${projectId}).` };
  }
  return { project: data.project };
}

export async function deleteProjectRequest(
  projectId: string,
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/projects/${projectId}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = (await res.json()) as { error?: string };
    return { ok: false, error: data.error ?? `Failed to delete project (id: ${projectId}).` };
  }
  return { ok: true };
}
