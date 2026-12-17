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
  readonly domainContext?: string;
  readonly starterTemplateId?: string;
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
  input: { readonly name: string; readonly description: string; readonly domainContext?: string }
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
  deleteLocalPdfs = false
): Promise<{ ok: boolean; error?: string }> {
  const qs = deleteLocalPdfs ? '?deleteLocalPdfs=1' : '';
  const res = await fetch(`/api/projects/${projectId}${qs}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = (await res.json()) as { error?: string };
    return { ok: false, error: data.error ?? `Failed to delete project (id: ${projectId}).` };
  }
  return { ok: true };
}

export async function importArchiveStandaloneRequest(
  file: File
): Promise<{ ok: boolean; projectId?: string; importedRecords?: number; importedPdfs?: number; error?: string }> {
  const bytes = await file.arrayBuffer();
  const res = await fetch('/api/projects/import-archive-v2', {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: bytes,
  });
  const data = (await res.json().catch(() => ({}))) as {
    projectId?: string;
    importedRecords?: number;
    importedPdfs?: number;
    error?: string;
  };
  if (!res.ok) {
    return { ok: false, error: data.error ?? `Import failed (${res.status}).` };
  }
  return { ok: true, ...data };
}
