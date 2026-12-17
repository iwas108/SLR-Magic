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

export interface TrackASamplePoolOption {
  readonly id: string;
  readonly sampleType: string;
  readonly stage: string;
  readonly seed: string;
  readonly targetSize: number;
}

export interface TrackABundleEstimate {
  readonly recordCount: number;
  readonly pdfCount: number;
  readonly missingPdfCount: number;
  readonly totalPdfBytes: number;
  readonly exceedsWarnBytes: boolean;
  readonly exceedsHardCap: boolean;
}

export async function fetchTrackASamplePools(projectId: string): Promise<TrackASamplePoolOption[]> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/validation`);
  if (!res.ok) return [];
  const data = (await res.json()) as { samples?: TrackASamplePoolOption[] };
  return data.samples ?? [];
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

export async function postTrackABinaryExport(
  projectId: string,
  payload: Record<string, unknown>,
  fallbackFileName: string,
): Promise<{ readonly fileName: string; readonly byteLength: number; readonly pdfCount: number }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/hitl/track-a`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') ?? '';
  const match = /filename="?([^";\n]+)"?/i.exec(disp);
  const fileName = match?.[1] ?? fallbackFileName;
  const pdfCount = Number(res.headers.get('x-slr-pdf-count') ?? '0') || 0;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return { fileName, byteLength: blob.size, pdfCount };
}

export async function postTrackAMultipartIrr(
  projectId: string,
  protocolVersionId: string,
  stage: number,
  files: FileList,
): Promise<TrackAIrrResult> {
  const fd = new FormData();
  fd.set('action', 'compute_irr');
  fd.set('protocolVersionId', protocolVersionId);
  fd.set('stage', String(stage));
  for (const f of Array.from(files)) fd.append('files', f);
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/hitl/track-a`, {
    method: 'POST',
    body: fd,
  });
  const body = (await res.json()) as TrackAIrrResult & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `IRR check failed (${res.status})`);
  return body;
}

export async function postTrackAMultipartConsensus<T extends object>(
  projectId: string,
  file: File,
): Promise<T> {
  const fd = new FormData();
  fd.set('action', 'import_consensus');
  fd.set('file', file);
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/hitl/track-a`, {
    method: 'POST',
    body: fd,
  });
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Consensus import failed (${res.status})`);
  return body;
}

export async function stripPdfsFromBundleFile(
  projectId: string,
  file: File,
): Promise<{ readonly fileName: string; readonly strippedPdfCount: number; readonly originalBytes: number; readonly sanitizedBytes: number }> {
  const fd = new FormData();
  fd.set('file', file);
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/portability/strip-pdfs`, {
    method: 'POST',
    body: fd,
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `Sanitization failed (${res.status})`);
  }
  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') ?? '';
  const match = /filename="?([^";\n]+)"?/i.exec(disp);
  const fileName = match?.[1] ?? `publication_${file.name}`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return {
    fileName,
    strippedPdfCount: Number(res.headers.get('x-slr-stripped-pdf-count') ?? '0') || 0,
    originalBytes: Number(res.headers.get('x-slr-original-bytes') ?? file.size) || file.size,
    sanitizedBytes: Number(res.headers.get('x-slr-sanitized-bytes') ?? blob.size) || blob.size,
  };
}
