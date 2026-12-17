export interface TrackAIrrResult {
  readonly reviewerIds: readonly string[];
  readonly evaluatedPaperCount: number;
  readonly percentAgreement: number;
  readonly cohensKappa: number | null;
  readonly fleissKappa: number | null;
  readonly krippendorffAlpha: number | null;
  readonly unanimousPaperIds: readonly string[];
  readonly disagreementPaperIds: readonly string[];
}

export async function fetchIdentificationPaperIds(projectId: string): Promise<string[]> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/identification`);
  if (!res.ok) return [];
  const data = (await res.json()) as { records?: ReadonlyArray<{ id: string }> };
  return (data.records ?? []).map((r) => r.id);
}

export async function postTrackAAction<T extends object>(
  projectId: string,
  payload: Record<string, unknown>,
  fallbackError: string,
): Promise<T> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/hitl/track-a`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `${fallbackError} (${res.status})`);
  return body;
}
