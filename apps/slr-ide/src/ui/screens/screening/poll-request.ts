export interface PollGeminiProgressData<T = unknown> {
  readonly status: string;
  readonly countedRecords?: number;
  readonly totalRecords?: number;
  readonly partialResult?: T;
}

export interface PollGeminiRequestOptions<T = unknown> {
  readonly maxWaitMs?: number;
  readonly intervalMs?: number;
  readonly onProgress?: (data: PollGeminiProgressData<T>) => void;
  readonly fetchFn?: typeof fetch;
  readonly signal?: AbortSignal;
}

export async function pollGeminiRequest<T = Record<string, unknown>>(
  requestId: string,
  optionsOrMaxWaitMs?: PollGeminiRequestOptions<T> | number,
  maybeIntervalMs?: number
): Promise<{ readonly ok: boolean; readonly result?: T; readonly error?: string; readonly errorCode?: string }> {
  const isNumber = typeof optionsOrMaxWaitMs === 'number';
  const options = typeof optionsOrMaxWaitMs === 'object' && optionsOrMaxWaitMs !== null
    ? optionsOrMaxWaitMs
    : undefined;

  const maxWaitMs = isNumber
    ? optionsOrMaxWaitMs
    : (options?.maxWaitMs ?? 15 * 60 * 1000);
  const intervalMs = isNumber
    ? (maybeIntervalMs ?? 1000)
    : (options?.intervalMs ?? 1000);
  const onProgress = options?.onProgress;
  const signal = options?.signal;
  const fetcher = options?.fetchFn ?? (typeof fetch !== 'undefined' ? fetch : undefined);

  if (!fetcher) {
    return { ok: false, error: 'fetch is not defined', errorCode: 'FETCH_UNAVAILABLE' };
  }

  if (signal?.aborted) {
    try {
      await fetcher(`/api/system/requests/${requestId}`, { method: 'DELETE' });
    } catch {
      // Ignore network errors on abort
    }
    return { ok: false, error: 'Request was aborted.', errorCode: 'CANCELLED' };
  }

  const abortCleanup = () => {
    fetcher(`/api/system/requests/${requestId}`, { method: 'DELETE' }).catch(() => {});
  };
  signal?.addEventListener('abort', abortCleanup, { once: true });

  try {
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      if (signal?.aborted) {
        return { ok: false, error: 'Request was aborted.', errorCode: 'CANCELLED' };
      }
      await new Promise((r) => setTimeout(r, intervalMs));
      if (signal?.aborted) {
        return { ok: false, error: 'Request was aborted.', errorCode: 'CANCELLED' };
      }
      try {
        const res = await fetcher(`/api/system/requests/${requestId}`);
        if (res.ok) {
          const data = (await res.json()) as {
            request?: {
              status: string;
              resultJson?: string | null;
              errorCode?: string | null;
              errorMessage?: string | null;
            };
          };
          const req = data.request;
          if (req?.status === 'DONE') {
            return { ok: true, result: JSON.parse(req.resultJson ?? '{}') };
          }
          if (req?.status === 'FAILED') {
            return {
              ok: false,
              error: req.errorMessage ?? 'Request failed.',
              errorCode: req.errorCode ?? 'REQUEST_FAILED',
            };
          }
          if (req?.status === 'CANCELLED') {
            return {
              ok: false,
              error: 'Request was cancelled.',
              errorCode: 'CANCELLED',
            };
          }
          if (req && onProgress) {
            let partialResult: T | undefined;
            let countedRecords: number | undefined;
            let totalRecords: number | undefined;
            if (req.resultJson) {
              try {
                const parsed = JSON.parse(req.resultJson);
                partialResult = parsed as T;
                if (typeof parsed.countedRecords === 'number') countedRecords = parsed.countedRecords;
                if (typeof parsed.totalRecords === 'number') totalRecords = parsed.totalRecords;
              } catch {
                // Ignore partial or unparseable json
              }
            }
            onProgress({ status: req.status, countedRecords, totalRecords, partialResult });
          }
        }
      } catch {
        // Continue polling on transient fetch error
      }
    }
    return { ok: false, error: 'still running in the worker; check again', errorCode: 'TIMEOUT' };
  } finally {
    signal?.removeEventListener('abort', abortCleanup);
  }
}
