import { toast } from '@/ui/components/Sonner';

export function triggerAnchorDownload(url: string, fileName = ''): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function triggerBlobDownload(
  fileName: string,
  content: string | Uint8Array | Blob,
  mimeType: string
): void {
  const blob =
    content instanceof Blob
      ? content
      : new Blob([content instanceof Uint8Array ? content.slice() : content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  triggerAnchorDownload(url, fileName);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast.success(`Downloaded ${fileName}`);
}

export interface ExplorerMetaDto {
  readonly available?: boolean;
  readonly reason?: string;
  readonly fileName: string;
  readonly byteLength: number;
  readonly exceeds50Mb: boolean;
  readonly dataBlockSha256: string;
  readonly withheldRecordCount: number;
  readonly studyCount: number;
  readonly recordCount: number;
}

export function buildExplorerUrl(
  projectId: string,
  protocolVersionId: string | null,
  variant: 'light' | 'full',
  includeHumanNotes: boolean,
  metaOnly: boolean
): string {
  const params = new URLSearchParams({
    variant,
    includeHumanNotes: includeHumanNotes ? 'true' : 'false',
  });
  if (protocolVersionId) params.set('protocolVersionId', protocolVersionId);
  if (metaOnly) params.set('metaOnly', 'true');
  return `/api/projects/${projectId}/reports/explorer?${params.toString()}`;
}

export async function fetchExplorerMeta(
  projectId: string,
  protocolVersionId: string | null,
  variant: 'light' | 'full',
  includeHumanNotes: boolean,
  signal?: AbortSignal
): Promise<ExplorerMetaDto> {
  const res = await fetch(
    buildExplorerUrl(projectId, protocolVersionId, variant, includeHumanNotes, true),
    { signal }
  );
  if (!res.ok) throw new Error('Failed to estimate review explorer size');
  return (await res.json()) as ExplorerMetaDto;
}
