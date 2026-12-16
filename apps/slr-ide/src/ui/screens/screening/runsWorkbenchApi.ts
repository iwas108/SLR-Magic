import type { Project } from '@/domain/project/project';
import type {
  ProtocolVersionUiDto,
  RetryRunPreviewDto,
  RunsOverviewUiDto,
  SystemStatusUiDto,
} from '@/ui/types';

export async function fetchSystemStatusUi(): Promise<SystemStatusUiDto | null> {
  try {
    const r = await fetch('/api/system/status');
    return r.ok ? ((await r.json()) as SystemStatusUiDto) : null;
  } catch {
    return null;
  }
}

export async function fetchProjectsUi(): Promise<ReadonlyArray<Project> | null> {
  const res = await fetch('/api/projects');
  if (!res.ok) return null;
  const data = (await res.json()) as { projects: ReadonlyArray<Project> };
  return data.projects;
}

export async function fetchProtocolsUi(projectId: string): Promise<ReadonlyArray<ProtocolVersionUiDto> | null> {
  try {
    const res = await fetch(`/api/projects/${projectId}/protocols`);
    if (!res.ok) return null;
    const data = (await res.json()) as { versions: ReadonlyArray<ProtocolVersionUiDto> };
    return data.versions;
  } catch {
    return null;
  }
}

export async function fetchRunsOverviewUi(
  projectId: string,
  runId?: string | null
): Promise<RunsOverviewUiDto | null> {
  try {
    const runQuery = runId ? `?runId=${encodeURIComponent(runId)}` : '';
    const runsRes = await fetch(`/api/projects/${projectId}/runs${runQuery}`);
    return runsRes.ok ? ((await runsRes.json()) as RunsOverviewUiDto) : null;
  } catch {
    return null;
  }
}

export async function postRunsActionRequest<T>(
  projectId: string,
  payload: Record<string, unknown>
): Promise<{ ok: true; data: T & { error?: string } } | { ok: false; error: string }> {
  const res = await fetch(`/api/projects/${projectId}/runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) return { ok: false, error: body.error ?? 'Runs operation failed.' };
  return { ok: true, data: body };
}

export async function fetchPreviewRetryUi(
  projectId: string,
  runId: string
): Promise<RetryRunPreviewDto | null> {
  try {
    const res = await fetch(`/api/projects/${projectId}/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'preview_retry', runId }),
    });
    return res.ok ? (((await res.json()) as { preview?: RetryRunPreviewDto }).preview ?? null) : null;
  } catch {
    return null;
  }
}
