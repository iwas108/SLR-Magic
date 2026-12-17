import type { ProjectWorkflowConfig } from '@/domain/project/workflow-config';
import type { ProjectDto, ProtocolVersionUiDto } from '@/ui/types';

export async function postProtocolActionRequest(
  projectId: string,
  body: Record<string, unknown>,
  fallbackError: string
): Promise<{ ok: true; version: ProtocolVersionUiDto } | { ok: false; error: string }> {
  const res = await fetch(`/api/projects/${projectId}/protocols`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { version?: ProtocolVersionUiDto; error?: string };
  if (!res.ok || !data.version) {
    return { ok: false, error: data.error ?? fallbackError };
  }
  return { ok: true, version: data.version };
}

export async function patchProtocolVersionRequest(
  projectId: string,
  versionId: string,
  body: Record<string, unknown>,
  fallbackError: string
): Promise<{ ok: true; version: ProtocolVersionUiDto } | { ok: false; error: string }> {
  const res = await fetch(`/api/projects/${projectId}/protocols/${versionId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { version?: ProtocolVersionUiDto; error?: string };
  if (!res.ok || !data.version) {
    return { ok: false, error: data.error ?? fallbackError };
  }
  return { ok: true, version: data.version };
}

export async function discardProtocolDraftRequest(
  projectId: string,
  versionId: string,
  confirmSemver: string,
  reason?: string
): Promise<{ ok: true; semver: string } | { ok: false; error: string }> {
  const res = await fetch(`/api/projects/${projectId}/protocols/${versionId}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmSemver, reason }),
  });
  const data = (await res.json()) as {
    discarded?: { discardedId: string; semver: string };
    error?: string;
  };
  if (!res.ok || !data.discarded) {
    return { ok: false, error: data.error ?? 'Failed to discard protocol draft.' };
  }
  return { ok: true, semver: data.discarded.semver };
}

export async function fetchDocsDiffRequest(
  projectId: string,
  versionId: string
): Promise<ReadonlyArray<{ section: string; target: string; changeType: string; summary: string }> | null> {
  try {
    const url = `/api/projects/${projectId}/protocols/diff?baseId=${versionId}&targetId=docs`;
    const res = await fetch(url);
    const data = (await res.json()) as {
      diff?: { changes: ReadonlyArray<{ section: string; target: string; changeType: string; summary: string }> };
    };
    return data.diff?.changes ?? [];
  } catch {
    return null;
  }
}

export async function fetchProtocolProjectsRequest(): Promise<ReadonlyArray<ProjectDto> | null> {
  const res = await fetch('/api/projects');
  if (!res.ok) return null;
  const data = (await res.json()) as { projects: ProjectDto[] };
  return data.projects;
}

export async function fetchProtocolsListRequest(projectId: string): Promise<ReadonlyArray<ProtocolVersionUiDto> | null> {
  const res = await fetch(`/api/projects/${projectId}/protocols`);
  if (!res.ok) return null;
  const data = (await res.json()) as { versions: ProtocolVersionUiDto[] };
  return data.versions;
}

export async function fetchWorkflowConfigRequest(projectId: string): Promise<ProjectWorkflowConfig | null> {
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/config`);
    if (!res.ok) return null;
    const data = (await res.json()) as { config?: ProjectWorkflowConfig };
    return data.config ?? null;
  } catch {
    return null;
  }
}
