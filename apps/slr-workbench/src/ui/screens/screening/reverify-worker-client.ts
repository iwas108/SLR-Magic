import type { ReverifyQuotesResultDto } from './reverify-types';

interface PolledRequestRecord {
  readonly status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELLED';
  readonly resultJson?: string | null;
  readonly errorMessage?: string | null;
}

export async function runWorkerReverify(params: {
  readonly projectId: string;
  readonly runId: string;
  readonly mode: 'DRY_RUN' | 'APPLY';
  readonly signal: AbortSignal;
  readonly onRequestId: (id: string) => void;
  readonly onProgress: (processed: number, total: number) => void;
}): Promise<ReverifyQuotesResultDto | null> {
  const res = await fetch(`/api/projects/${params.projectId}/runs/${params.runId}/reverify-quotes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: params.mode, async: true }),
    signal: params.signal,
  });
  const body = (await res.json().catch(() => ({}))) as {
    accepted?: boolean;
    requestId?: string;
    result?: ReverifyQuotesResultDto;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(body.error ?? 'Quote re-verification request failed.');
  }
  if (body.result) return body.result;
  if (!body.requestId) {
    throw new Error('Missing worker requestId for quote re-verification.');
  }
  params.onRequestId(body.requestId);

  while (!params.signal.aborted) {
    await new Promise<void>((resolve) => setTimeout(resolve, 400));
    if (params.signal.aborted) return null;

    const pollRes = await fetch(`/api/system/requests/${body.requestId}`, { signal: params.signal });
    if (!pollRes.ok) {
      throw new Error('Failed to poll quote re-verification progress.');
    }
    const pollData = (await pollRes.json()) as { request?: PolledRequestRecord };
    const req = pollData.request;
    if (!req) throw new Error('Quote re-verification job disappeared.');

    if (req.resultJson) {
      try {
        const parsed = JSON.parse(req.resultJson) as {
          done?: number;
          total?: number;
          result?: ReverifyQuotesResultDto;
        };
        if (typeof parsed.done === 'number' && typeof parsed.total === 'number') {
          params.onProgress(parsed.done, parsed.total);
        }
        if (req.status === 'DONE' && parsed.result) {
          return parsed.result;
        }
      } catch {
        // Ignore malformed intermediate progress JSON
      }
    }

    if (req.status === 'FAILED') {
      throw new Error(req.errorMessage ?? 'Quote re-verification failed in worker.');
    }
    if (req.status === 'CANCELLED') {
      return null;
    }
  }
  return null;
}
