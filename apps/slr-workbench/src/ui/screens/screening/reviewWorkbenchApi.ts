import type { Project } from '@/domain/project/project';
import type { HumanDecision } from '@/domain/screening/types';
import type { ProtocolVersionUiDto, Stage1ReviewWorkbenchUiDto } from '@/ui/types';

export async function fetchReviewProjects(): Promise<Project[] | null> {
  const res = await fetch('/api/projects');
  if (!res.ok) return null;
  const data = (await res.json()) as { projects: Project[] };
  return data.projects;
}

export async function fetchProtocolsAndReviewQueue(
  projectId: string,
  searchParams: URLSearchParams,
): Promise<{
  versions: ProtocolVersionUiDto[] | null;
  workbench: Stage1ReviewWorkbenchUiDto | null;
}> {
  const [protRes, revRes] = await Promise.all([
    fetch(`/api/projects/${projectId}/protocols`),
    fetch(`/api/projects/${projectId}/review?${searchParams.toString()}`),
  ]);
  const versions = protRes.ok
    ? ((await protRes.json()) as { versions: ProtocolVersionUiDto[] }).versions
    : null;
  const workbench = revRes.ok ? ((await revRes.json()) as Stage1ReviewWorkbenchUiDto) : null;
  return { versions, workbench };
}

export async function submitHumanReviewDecision(
  projectId: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; humanDecision?: HumanDecision; error?: string }> {
  const res = await fetch(`/api/projects/${projectId}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as { error?: string; humanDecision?: HumanDecision };
  if (!res.ok) return { ok: false, error: body.error ?? 'Failed to record human decision.' };
  return { ok: true, humanDecision: body.humanDecision };
}

export async function fetchReviewQueueCounts(
  projectId: string,
  params: { stage: string; filter: string; protocolVersionId?: string | null },
): Promise<Stage1ReviewWorkbenchUiDto['counts'] | null> {
  const sp = new URLSearchParams({ stage: params.stage, filter: params.filter, limit: '1' });
  if (params.protocolVersionId) sp.set('protocolVersionId', params.protocolVersionId);
  const res = await fetch(`/api/projects/${projectId}/review?${sp.toString()}`);
  if (!res.ok) return null;
  const data = (await res.json()) as Stage1ReviewWorkbenchUiDto;
  return data?.counts ?? null;
}
