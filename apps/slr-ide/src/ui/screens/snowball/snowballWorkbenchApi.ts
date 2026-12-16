import type { Project } from '@/domain/project/project';
import type { SnowballDirection } from '@/domain/snowballing/types';
import type { ImportFormat } from '@/domain/identification/types';
import type { SnowballWorkbenchData } from './types';

export async function fetchSnowballProjects(): Promise<Project[]> {
  const res = await fetch('/api/projects');
  if (!res.ok) return [];
  const data = (await res.json()) as { projects?: Project[] };
  return data.projects ?? [];
}

export async function fetchSnowballWorkbench(projectId: string): Promise<{
  ok: boolean;
  data?: SnowballWorkbenchData;
  error?: string;
}> {
  const res = await fetch(`/api/projects/${projectId}/snowballing`);
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: errData.error ?? 'Failed to load snowball workbench.' };
  }
  return { ok: true, data: (await res.json()) as SnowballWorkbenchData };
}

export async function postSnowballAction<T>(
  projectId: string,
  payload: Record<string, unknown>,
  fallbackError: string,
): Promise<{ ok: boolean; data?: T; error?: string }> {
  const res = await fetch(`/api/projects/${projectId}/snowballing`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) return { ok: false, error: data.error ?? fallbackError };
  return { ok: true, data };
}

export type SnowballImportPayload = {
  seedRecordId: string;
  direction: SnowballDirection;
  fileName: string;
  fileContent: string;
  format?: ImportFormat;
  notes?: string;
};
