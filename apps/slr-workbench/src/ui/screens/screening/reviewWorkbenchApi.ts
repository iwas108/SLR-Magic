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

export async function pinReviewRecordToEdgeCases(
  projectId: string,
  item: {
    readonly recordId: string;
    readonly stage: string;
    readonly title: string;
    readonly abstract: string;
    readonly expectedDecision?: 'INCLUDE' | 'EXCLUDE' | null;
    readonly reason: string;
  }
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/projects/${projectId}/edge-cases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'pin',
      item: { ...item, source: 'MANUAL_PIN', severity: 'HIGH', tags: ['review-pin'] },
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) return { ok: false, error: body.error ?? 'Failed to pin edge case.' };
  return { ok: true };
}

export async function addReviewRecordToGroundTruth(
  projectId: string,
  stage: string,
  item: {
    readonly recordId: string;
    readonly title: string;
    readonly abstract: string;
    readonly expectedDecision: 'INCLUDE' | 'EXCLUDE';
    readonly expectedExclusionCodes?: readonly string[];
    readonly expectedQaScore?: number | null;
    readonly rationale?: string;
  }
): Promise<{ ok: boolean; error?: string }> {
  const listRes = await fetch(`/api/projects/${projectId}/ground-truth`);
  if (!listRes.ok) return { ok: false, error: 'Failed to load ground-truth datasets.' };
  const listData = (await listRes.json()) as { datasets?: Array<{ id: string; stage: string; name: string }> };
  const targetName = `Review Gold Standard (${stage})`;
  let datasetId = listData.datasets?.find((d) => d.stage === stage && d.name === targetName)?.id
    ?? listData.datasets?.find((d) => d.stage === stage)?.id;
  if (!datasetId) {
    const createRes = await fetch(`/api/projects/${projectId}/ground-truth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', name: targetName, stage, source: 'HUMAN_REVIEW_SYNC', items: [] }),
    });
    const created = (await createRes.json().catch(() => ({}))) as { dataset?: { id: string }; error?: string };
    if (!createRes.ok || !created.dataset?.id) {
      return { ok: false, error: created.error ?? 'Failed to create ground-truth dataset.' };
    }
    datasetId = created.dataset.id;
  }
  const upsertRes = await fetch(`/api/projects/${projectId}/ground-truth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'upsert_item', datasetId, item }),
  });
  const body = (await upsertRes.json().catch(() => ({}))) as { error?: string };
  if (!upsertRes.ok) return { ok: false, error: body.error ?? 'Failed to add to ground truth.' };
  return { ok: true };
}
