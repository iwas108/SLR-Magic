import type { SortingState } from '@tanstack/react-table';
import type { Project } from '@/domain/project/project';
import { pollGeminiRequest } from '@/ui/screens/screening/poll-request';
import type {
  FullTextQueueFilterUi,
  FullTextWorkbenchUiDto,
  ProtocolVersionUiDto,
} from '@/ui/types';

export async function parseFullTextActionResponse<T>(
  res: Pick<Response, 'ok' | 'status' | 'text'>
): Promise<{ readonly data: ({ error?: string } & T) | null; readonly parseError: string | null }> {
  const text = await res.text();
  if (!text.trim()) {
    return { data: null, parseError: `Server returned an empty response (HTTP ${res.status}).` };
  }
  try {
    return { data: JSON.parse(text) as ({ error?: string } & T), parseError: null };
  } catch {
    return { data: null, parseError: `Server returned non-JSON response (HTTP ${res.status}): ${text.trim().slice(0, 160)}` };
  }
}

export async function fetchProjectsList(): Promise<ReadonlyArray<Project> | null> {
  const res = await fetch('/api/projects');
  if (!res.ok) return null;
  const data = (await res.json()) as { projects: ReadonlyArray<Project> };
  return data.projects;
}

export async function fetchFullTextsBundle(params: {
  projectId: string;
  targetRecordId: string | null;
  filter: FullTextQueueFilterUi;
  reason: string;
  cursor: string | null;
  query: string;
  sorting: SortingState;
}): Promise<{
  protocol: ProtocolVersionUiDto | null;
  workbench: FullTextWorkbenchUiDto | null;
}> {
  const sp = new URLSearchParams();
  if (params.targetRecordId) sp.set('recordId', params.targetRecordId);
  if (params.filter) sp.set('filter', params.filter);
  if (params.reason) sp.set('reason', params.reason);
  if (params.cursor) sp.set('cursor', params.cursor);
  if (params.query) sp.set('query', params.query);
  if (params.sorting.length > 0 && params.sorting[0]) {
    sp.set('sortBy', params.sorting[0].id);
    sp.set('sortDir', params.sorting[0].desc ? 'desc' : 'asc');
  }
  const queryStr = sp.toString() ? `?${sp.toString()}` : '';
  const [protRes, ftRes] = await Promise.all([
    fetch(`/api/projects/${params.projectId}/protocols`),
    fetch(`/api/projects/${params.projectId}/fulltexts${queryStr}`),
  ]);
  const protocol = protRes.ok
    ? (((await protRes.json()) as { versions: ReadonlyArray<ProtocolVersionUiDto> }).versions[0] ?? null)
    : null;
  const workbench = ftRes.ok ? ((await ftRes.json()) as FullTextWorkbenchUiDto) : null;
  return { protocol, workbench };
}

export async function executeFullTextAction<T>(
  projectId: string,
  payload: Record<string, unknown>
): Promise<{ ok: true; data: ({ error?: string } & T) } | { ok: false; error: string }> {
  const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const parsed = await parseFullTextActionResponse<T & { requestId?: string }>(res);
  if (res.status === 202) {
    const requestId = parsed.data?.requestId;
    if (!requestId) return { ok: false, error: parsed.parseError ?? 'Action queued without request ID.' };
    const poll = await pollGeminiRequest<T>(requestId, { intervalMs: 500 });
    if (!poll.ok) return { ok: false, error: poll.error ?? 'Action failed.' };
    return { ok: true, data: (poll.result ?? {}) as { error?: string } & T };
  }
  if (!res.ok || !parsed.data) {
    return { ok: false, error: parsed.data?.error ?? parsed.parseError ?? `Action failed (HTTP ${res.status}).` };
  }
  return { ok: true, data: parsed.data };
}
