'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/ui/components/Sonner';
import { pollGeminiRequest } from '@/ui/screens/screening/poll-request';

export interface DedupeScanProgressUi {
  readonly running: boolean;
  readonly cancelling?: boolean;
  readonly done: number;
  readonly total: number;
  readonly candidatesFound: number;
}

export function useDuplicatesAsyncOps(
  activeProjectId: string | null,
  onCompleted: () => Promise<void> | void
) {
  const [progress, setProgress] = useState<DedupeScanProgressUi | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const onCompletedRef = useRef(onCompleted);
  onCompletedRef.current = onCompleted;

  const pollExistingOrNew = useCallback(
    (requestId: string) => {
      const ac = new AbortController();
      abortRef.current = ac;
      setProgress({
        running: true,
        done: 0,
        total: 0,
        candidatesFound: 0,
      });

      pollGeminiRequest<{ candidatesCount?: number }>(requestId, {
        signal: ac.signal,
        intervalMs: 500,
        onProgress: (prog) => {
          const partial = prog.partialResult as
            | { candidatesCount?: number; partialResult?: { candidatesCount?: number } }
            | undefined;
          const candidatesFound = partial?.candidatesCount ?? partial?.partialResult?.candidatesCount ?? 0;
          setProgress({
            running: true,
            cancelling: ac.signal.aborted,
            done: prog.countedRecords ?? 0,
            total: prog.totalRecords ?? 0,
            candidatesFound,
          });
        },
      }).then((res) => {
        setProgress(null);
        abortRef.current = null;
        if (res.ok) {
          const count = res.result?.candidatesCount ?? 0;
          toast.success(
            `Duplicate scan completed: ${count} candidate pair${count === 1 ? '' : 's'} identified.`
          );
          void onCompletedRef.current();
        } else if (res.errorCode === 'CANCELLED') {
          toast.info('Duplicate scan was cancelled.');
        } else {
          toast.error(res.error ?? 'Duplicate scan failed.');
        }
      });
    },
    []
  );

  useEffect(() => {
    if (!activeProjectId) return;
    let cancelled = false;

    fetch(`/api/system/requests?projectId=${activeProjectId}&activeOnly=true`)
      .then((r) => r.json())
      .then((data: { requests?: Array<{ id: string; kind: string }> }) => {
        if (cancelled || !data?.requests || data.requests.length === 0) return;
        const dedupeReq = data.requests.find(
          (r) => r.kind === 'IDENTIFICATION_DEDUPE_CHECK'
        );
        if (dedupeReq && !abortRef.current) {
          pollExistingOrNew(dedupeReq.id);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activeProjectId, pollExistingOrNew]);

  const triggerCheck = async (threshold = 0.72): Promise<boolean> => {
    if (!activeProjectId) return false;
    setIsStarting(true);
    try {
      const res = await fetch(
        `/api/projects/${activeProjectId}/identification`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'check_duplicates',
            threshold,
            async: true,
          }),
        }
      );
      const data = (await res.json()) as {
        accepted?: boolean;
        requestId?: string;
        error?: string;
      };
      if (!res.ok || !data.requestId) {
        toast.error(data.error ?? 'Could not start duplicate check.');
        return false;
      }
      pollExistingOrNew(data.requestId);
      return true;
    } finally {
      setIsStarting(false);
    }
  };

  const cancelCheck = (): void => {
    if (abortRef.current) {
      abortRef.current.abort();
      setProgress((prev) => (prev ? { ...prev, cancelling: true } : null));
    }
  };

  return {
    progress,
    isStarting,
    isChecking: Boolean(progress?.running || isStarting),
    triggerCheck,
    cancelCheck,
  };
}
