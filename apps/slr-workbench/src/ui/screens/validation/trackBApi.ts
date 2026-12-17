export interface ProvenanceSummary {
  readonly totalIncluded: number;
  readonly humanVerifiedCount: number;
  readonly humanSupervisedUnanimousCount: number;
  readonly pendingCount: number;
}

export async function fetchTrackBCohort(
  projectId: string,
  protocolVersionId: string,
  stage: string,
): Promise<{ provenanceSummary?: ProvenanceSummary; decisions?: unknown[] }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/hitl/track-b?protocolVersionId=${encodeURIComponent(protocolVersionId)}&stage=${stage}`,
  );
  const body = (await res.json()) as {
    error?: string;
    provenanceSummary?: ProvenanceSummary;
    decisions?: unknown[];
  };
  if (!res.ok) throw new Error(body.error ?? `Failed (${res.status})`);
  return body;
}

export async function postTrackBAction(
  projectId: string,
  protocolVersionId: string,
  stage: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/hitl/track-b`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ protocolVersionId, stage: Number(stage), ...payload }),
  });
  const body = (await res.json()) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Track B action failed (${res.status})`);
}
