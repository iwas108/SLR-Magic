import type { RetrievalProgressReport } from '@/domain/fulltext/retrieval-progress';
import { pollGeminiRequest } from '@/ui/screens/screening/poll-request';
import type { PdfishConfigUiDto, PdfishQueuePushResultUiDto } from '@/ui/types';

export interface BulkUnpaywallSummaryState {
  readonly foundAndAttached: number;
  readonly oaLandingOnly: number;
  readonly closed: number;
  readonly errors: number;
  readonly message?: string;
  readonly haltedHosts?: readonly string[];
  readonly errorDetails?: readonly {
    readonly recordId: string;
    readonly doi: string;
    readonly host: string;
    readonly httpStatus?: number;
    readonly message: string;
  }[];
}

export async function fetchRetrievalProgressData(projectId: string): Promise<{
  report: RetrievalProgressReport;
  unpaywallConfig?: { enabled: boolean; contactEmail: string };
  pdfishConfig?: PdfishConfigUiDto;
}> {
  const [progRes, sysRes] = await Promise.all([
    fetch(`/api/projects/${projectId}/fulltexts?view=progress`),
    fetch('/api/system/status'),
  ]);
  if (!progRes.ok) {
    const data = (await progRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `HTTP ${progRes.status}`);
  }
  const report = (await progRes.json()) as RetrievalProgressReport;
  let unpaywallConfig: { enabled: boolean; contactEmail: string } | undefined;
  let pdfishConfig: PdfishConfigUiDto | undefined;
  if (sysRes.ok) {
    const sysData = (await sysRes.json()) as {
      settings?: {
        unpaywallEnabled?: boolean;
        unpaywallEmail?: string;
        pdfishEnabled?: boolean;
        pdfishBaseUrl?: string;
      };
    };
    if (sysData.settings) {
      unpaywallConfig = {
        enabled: Boolean(sysData.settings.unpaywallEnabled),
        contactEmail: sysData.settings.unpaywallEmail ?? '',
      };
      pdfishConfig = {
        enabled: Boolean(sysData.settings.pdfishEnabled),
        baseUrl: sysData.settings.pdfishBaseUrl ?? 'http://localhost:5000',
      };
    }
  }
  return { report, unpaywallConfig, pdfishConfig };
}

export async function pushQueueToPdfish(
  projectId: string,
  uniqueFolderId: string,
  syncMode: 'replace_sought' | 'merge',
): Promise<PdfishQueuePushResultUiDto> {
  const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'push_pdfish_queue', uniqueFolderId, syncMode, async: true }),
  });
  if (res.status === 202) {
    const acc = (await res.json()) as { requestId: string };
    const poll = await pollGeminiRequest<PdfishQueuePushResultUiDto>(acc.requestId, { intervalMs: 500 });
    if (!poll.ok || !poll.result) throw new Error(poll.error || 'Failed to send queue to PDFish');
    return poll.result;
  }
  const result = (await res.json().catch(() => ({}))) as PdfishQueuePushResultUiDto & { error?: string };
  if (!res.ok) throw new Error(result.error || 'Failed to send queue to PDFish');
  return result;
}

export async function rescanRecordFolder(
  projectId: string,
  recordId: string,
  folderPath?: string,
): Promise<{ found?: boolean; message?: string }> {
  const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'rescan_record_folder', recordId, folderPath }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; found?: boolean; message?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to rescan folder');
  return data;
}

type RawUnpaywallSummary = Partial<BulkUnpaywallSummaryState> & {
  success?: number;
  paywalled?: number;
  notFound?: number;
  error?: number;
};

export async function runBulkUnpaywallPass(projectId: string): Promise<BulkUnpaywallSummaryState> {
  const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'batch_unpaywall', async: true }),
  });
  let raw: { summary?: RawUnpaywallSummary; error?: string };
  if (res.status === 202) {
    const acc = (await res.json()) as { requestId: string };
    const poll = await pollGeminiRequest<{ summary?: RawUnpaywallSummary }>(acc.requestId, { intervalMs: 500 });
    if (!poll.ok) throw new Error(poll.error || 'Batch Unpaywall pass failed');
    raw = poll.result ?? {};
  } else {
    raw = (await res.json().catch(() => ({}))) as { summary?: RawUnpaywallSummary; error?: string };
    if (!res.ok) throw new Error(raw.error || 'Batch Unpaywall pass failed');
  }
  const s = raw.summary;
  return {
    foundAndAttached: s?.foundAndAttached ?? s?.success ?? 0,
    oaLandingOnly: s?.oaLandingOnly ?? 0,
    closed: s?.closed ?? ((s?.paywalled ?? 0) + (s?.notFound ?? 0)),
    errors: s?.errors ?? s?.error ?? 0,
    message: s?.message,
    haltedHosts: s?.haltedHosts,
    errorDetails: s?.errorDetails,
  };
}
