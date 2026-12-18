export interface ProvenanceCounts {
  readonly totalIncluded: number;
  readonly humanVerifiedCount: number;
  readonly humanSupervisedUnanimousCount: number;
  readonly pendingCount: number;
}

export interface PdfEstimateDto {
  readonly recordCount: number;
  readonly pdfCount: number;
  readonly missingPdfCount: number;
  readonly totalPdfBytes: number;
  readonly exceedsWarnBytes: boolean;
  readonly exceedsHardCap: boolean;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export async function fetchPdfPackagingEstimate(params: {
  projectId: string;
  protocolVersionId?: string | null;
  stage?: '1' | '2' | '3' | '4';
  embedPdfs: 'none' | 'included' | 'all';
}): Promise<PdfEstimateDto | null> {
  if (params.embedPdfs === 'none') return null;
  const useArchive = params.embedPdfs === 'all' || !params.protocolVersionId;
  const qs = useArchive
    ? `embedPdfs=${params.embedPdfs}&estimate=1`
    : `protocolVersionId=${encodeURIComponent(params.protocolVersionId!)}&stage=${params.stage ?? '4'}&embedPdfs=included&estimate=1`;
  const endpoint = useArchive ? 'archive-v2' : 'viewer-snapshot-v2';
  const res = await fetch(`/api/projects/${encodeURIComponent(params.projectId)}/${endpoint}?${qs}`);
  if (!res.ok) return null;
  return (await res.json()) as PdfEstimateDto;
}

export async function exportViewerSnapshotV2(params: {
  projectId: string;
  protocolVersionId: string;
  stage: '1' | '2' | '3' | '4';
  compress: boolean;
  embedPdfs: 'none' | 'included';
  variant: 'full' | 'light';
}): Promise<string> {
  const qs = new URLSearchParams({
    protocolVersionId: params.protocolVersionId,
    stage: params.stage,
    compress: params.compress ? '1' : '0',
    embedPdfs: params.embedPdfs,
    variant: params.variant,
  });
  const res = await fetch(
    `/api/projects/${encodeURIComponent(params.projectId)}/viewer-snapshot-v2?${qs.toString()}`
  );
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const isBinary = params.compress || params.embedPdfs === 'included';
  const fileName = isBinary ? `${params.projectId}.slr-viewer` : `${params.projectId}.slr-viewer.json`;
  triggerBlobDownload(blob, fileName);
  const pdfCount = Number(res.headers.get('x-slr-pdf-count') ?? '0') || 0;
  const mb = (blob.size / (1024 * 1024)).toFixed(2);
  if (pdfCount > 0) {
    return `Exported INTERNAL .slr-viewer v2.0 (${pdfCount} embedded PDFs, ${mb} MB). Strip PDFs before publishing.`;
  }
  return `Exported ${params.compress ? 'compressed ' : ''}.slr-viewer v2.0 snapshot (${mb} MB).`;
}

export async function exportArchiveV2(params: {
  projectId: string;
  compress: boolean;
  embedPdfs: 'none' | 'included' | 'all';
}): Promise<string> {
  const qs = new URLSearchParams({
    compress: params.compress ? '1' : '0',
    embedPdfs: params.embedPdfs,
  });
  const res = await fetch(`/api/projects/${encodeURIComponent(params.projectId)}/archive-v2?${qs.toString()}`);
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `Archive export failed (${res.status})`);
  }
  const blob = await res.blob();
  const isBinary = params.compress || params.embedPdfs !== 'none';
  triggerBlobDownload(blob, isBinary ? `${params.projectId}.slr-archive` : `${params.projectId}.slr-archive.json`);
  const pdfCount = Number(res.headers.get('x-slr-pdf-count') ?? '0') || 0;
  const mb = (blob.size / (1024 * 1024)).toFixed(2);
  if (pdfCount > 0) {
    return `Exported INTERNAL .slr-archive v2.0 (${pdfCount} embedded PDFs, ${mb} MB).`;
  }
  return `Exported ${params.compress ? 'compressed ' : ''}.slr-archive v2.0 bundle (${mb} MB).`;
}

export async function importArchiveV2(
  projectId: string,
  file: File
): Promise<{ projectId?: string; importedRecords?: number; importedPdfs?: number; needsTextIndexing?: boolean }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/archive-v2`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: await file.arrayBuffer(),
  });
  const body = (await res.json()) as {
    error?: string;
    projectId?: string;
    importedRecords?: number;
    importedPdfs?: number;
    needsTextIndexing?: boolean;
  };
  if (!res.ok) throw new Error(body.error ?? `Archive import failed (${res.status})`);
  return body;
}

export async function triggerRestoredPdfTextIndexing(
  projectId: string
): Promise<{ processed?: number; message?: string }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/fulltexts/re-extract-v2`, {
    method: 'POST',
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; processed?: number; message?: string };
  if (!res.ok) throw new Error(body.error ?? `PDF indexing failed (${res.status})`);
  return body;
}

export async function stripPdfsViaApi(
  projectId: string,
  file: File
): Promise<{ fileName: string; strippedPdfCount: number; originalBytes: number; sanitizedBytes: number }> {
  const fd = new FormData();
  fd.set('file', file);
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/portability/strip-pdfs`, {
    method: 'POST',
    body: fd,
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `Strip PDFs failed (${res.status})`);
  }
  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') ?? '';
  const match = /filename="?([^";\n]+)"?/i.exec(disp);
  const fileName = match?.[1] ?? `publication_${file.name}`;
  triggerBlobDownload(blob, fileName);
  return {
    fileName,
    strippedPdfCount: Number(res.headers.get('x-slr-stripped-pdf-count') ?? '0') || 0,
    originalBytes: Number(res.headers.get('x-slr-original-bytes') ?? file.size) || file.size,
    sanitizedBytes: Number(res.headers.get('x-slr-sanitized-bytes') ?? blob.size) || blob.size,
  };
}

export async function fetchProjectHostingConfig(
  projectId: string
): Promise<{ binding?: { mode: 'loopback' | 'lan'; host: string; port: number }; launchCommand?: string } | null> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/hosting`);
  if (!res.ok) return null;
  return (await res.json()) as {
    binding?: { mode: 'loopback' | 'lan'; host: string; port: number };
    launchCommand?: string;
  };
}

export async function saveProjectHostingConfig(
  projectId: string,
  payload: { mode: 'loopback' | 'lan'; port: number; lanWarningAcknowledged: boolean }
): Promise<{ host?: string; port?: number; launchCommand?: string } | undefined> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/hosting`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as {
    error?: string;
    binding?: { host: string; port: number };
    launchCommand?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Hosting update failed (${res.status})`);
  return body.binding ? { ...body.binding, launchCommand: body.launchCommand } : undefined;
}

export interface RcloneRunResultDto {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly commandArgs: string[];
}

export async function runProjectRcloneSync(
  projectId: string,
  config: { enabled: boolean; remoteName: string; remotePath: string; mode: 'DRY_RUN' | 'COPY_VERBATIM' | 'SYNC_VERBATIM' }
): Promise<RcloneRunResultDto> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/sync/rclone`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ config }),
  });
  const body = (await res.json()) as {
    error?: string;
    exitCode?: number;
    stdout?: string;
    stderr?: string;
    commandArgs?: string[];
  };
  if (!res.ok) throw new Error(body.error ?? `rclone sync failed (${res.status})`);
  return {
    exitCode: body.exitCode ?? 0,
    stdout: body.stdout ?? '',
    stderr: body.stderr ?? '',
    commandArgs: body.commandArgs ?? [],
  };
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
