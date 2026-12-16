import { pollGeminiRequest } from '@/ui/screens/screening/poll-request';
import type { PdfishConfigUiDto, PdfishImportSummaryUiDto } from '@/ui/types';
import type { PdfishImportProgress } from './PdfishImportProgressCard';

export interface PdfishPreviewResponse {
  error?: string;
  baseUrl?: string;
  config?: PdfishConfigUiDto;
  summary?: PdfishImportSummaryUiDto;
}

export async function previewPdfishCandidates(projectId: string): Promise<PdfishPreviewResponse> {
  const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'preview_pdfish', async: true }),
  });
  if (res.status === 202) {
    const acc = (await res.json()) as { requestId: string };
    const poll = await pollGeminiRequest<PdfishPreviewResponse>(acc.requestId);
    if (!poll.ok) throw new Error(poll.error ?? 'Failed to query PDFish service.');
    return poll.result ?? {};
  }
  return (await res.json()) as PdfishPreviewResponse;
}

export async function testPdfishConnection(
  projectId: string,
  baseUrl?: string,
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'test_pdfish', baseUrl, async: true }),
  });
  if (res.status === 202) {
    const acc = (await res.json()) as { requestId: string };
    const poll = await pollGeminiRequest<{ ok: boolean; message: string }>(acc.requestId);
    return poll.result ?? { ok: false, message: poll.error || 'Connection test failed' };
  }
  return (await res.json()) as { ok: boolean; message: string };
}

export async function importPdfishRecords(params: {
  projectId: string;
  recordIds: string[];
  baseUrl?: string;
  signal: AbortSignal;
  onProgress: (progress: PdfishImportProgress) => void;
}): Promise<{ attachedCount: number; errors: string[] }> {
  const { projectId, recordIds, baseUrl, signal, onProgress } = params;
  const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'import_pdfish', recordIds, baseUrl, async: true }),
  });

  if (res.status === 202) {
    const acc = (await res.json()) as { requestId: string };
    const poll = await pollGeminiRequest<{ attachedCount: number; errors: string[] }>(acc.requestId, {
      signal,
      intervalMs: 500,
      onProgress: (prog) => {
        const partial = prog.partialResult;
        onProgress({
          done: prog.countedRecords ?? 0,
          total: prog.totalRecords ?? recordIds.length,
          attached: partial?.attachedCount ?? prog.countedRecords ?? 0,
          errors: partial?.errors ?? [],
        });
      },
    });
    if (!poll.ok) throw new Error(poll.error ?? 'Import failed');
    return {
      attachedCount: poll.result?.attachedCount ?? 0,
      errors: poll.result?.errors ?? [],
    };
  }

  const data = (await res.json()) as { attachedCount?: number; errors?: string[] };
  if (!res.ok) throw new Error('Import failed');
  return { attachedCount: data.attachedCount ?? 0, errors: data.errors ?? [] };
}
