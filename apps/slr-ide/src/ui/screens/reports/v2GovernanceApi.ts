export interface ProvenanceCounts {
  readonly totalIncluded: number;
  readonly humanVerifiedCount: number;
  readonly humanSupervisedUnanimousCount: number;
  readonly pendingCount: number;
}

export function downloadJson(data: unknown, fileName: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export async function exportViewerSnapshotV2(params: {
  projectId: string;
  protocolVersionId: string;
  stage: '1' | '2' | '3' | '4';
  compress: boolean;
  variant: 'full' | 'light';
}): Promise<string> {
  const qs = new URLSearchParams({
    protocolVersionId: params.protocolVersionId,
    stage: params.stage,
    compress: params.compress ? '1' : '0',
    variant: params.variant,
  });
  const res = await fetch(
    `/api/projects/${encodeURIComponent(params.projectId)}/viewer-snapshot-v2?${qs.toString()}`
  );
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `Export failed (${res.status})`);
  }
  if (params.compress) {
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${params.projectId}.slr-viewer`;
    link.click();
    URL.revokeObjectURL(url);
    return 'Exported compressed .slr-viewer v2.0 snapshot.';
  }
  const body = (await res.json()) as { error?: string };
  downloadJson(body, `${params.projectId}.slr-viewer.json`);
  return 'Exported .slr-viewer.json v2.0 snapshot.';
}

export async function exportArchiveV2(projectId: string): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/archive-v2`);
  const body = (await res.json()) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Archive export failed (${res.status})`);
  downloadJson(body, `${projectId}.slr-archive.json`);
}

export async function importArchiveV2(projectId: string, file: File): Promise<{ projectId?: string; importedRecords?: number }> {
  const parsed = JSON.parse(await file.text()) as unknown;
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/archive-v2`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(parsed),
  });
  const body = (await res.json()) as { error?: string; projectId?: string; importedRecords?: number };
  if (!res.ok) throw new Error(body.error ?? `Archive import failed (${res.status})`);
  return body;
}

export async function saveProjectHostingConfig(
  projectId: string,
  payload: { mode: 'loopback' | 'lan'; port: number; lanWarningAcknowledged: boolean }
): Promise<{ host?: string; port?: number } | undefined> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/hosting`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as { error?: string; binding?: { host: string; port: number } };
  if (!res.ok) throw new Error(body.error ?? `Hosting update failed (${res.status})`);
  return body.binding;
}

export async function runProjectRcloneSync(
  projectId: string,
  config: { enabled: boolean; remoteName: string; remotePath: string; mode: 'DRY_RUN' | 'COPY_VERBATIM' | 'SYNC_VERBATIM' }
): Promise<number> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/sync/rclone`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ config }),
  });
  const body = (await res.json()) as { error?: string; exitCode?: number };
  if (!res.ok) throw new Error(body.error ?? `rclone sync failed (${res.status})`);
  return body.exitCode ?? 0;
}

export async function fetchHitlProvenance(
  projectId: string,
  protocolVersionId: string,
  stage: '1' | '2' | '3' | '4'
): Promise<ProvenanceCounts | null> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/hitl/track-b?protocolVersionId=${encodeURIComponent(protocolVersionId)}&stage=${stage}`
  );
  const body = (await res.json()) as { error?: string; provenanceSummary?: ProvenanceCounts };
  if (!res.ok) throw new Error(body.error ?? `Provenance lookup failed (${res.status})`);
  return body.provenanceSummary ?? null;
}
