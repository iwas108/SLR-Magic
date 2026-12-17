'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from '@/ui/components/Sonner';
import { pollGeminiRequest } from '@/ui/screens/screening/poll-request';
import type {
  ReextractProgressUi,
  BatchUnpaywallSummaryState,
  BatchProgressUi,
} from './useFullTextsAsyncTypes';

export type {
  ReextractProgressUi,
  BatchUnpaywallSummaryState,
  BatchProgressUi,
};

export function useFullTextsAsyncOps(
  activeProjectId: string | null,
  unpaywallEmail: string,
  onRefresh: () => Promise<void>,
  setBusy: (busy: boolean) => void
) {
  const [batchProgress, setBatchProgress] = useState<BatchProgressUi | null>(null);
  const [reextractProgress, setReextractProgress] = useState<ReextractProgressUi | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!activeProjectId) return;
    let cancelled = false;
    const ac = new AbortController();
    fetch(`/api/system/requests?projectId=${activeProjectId}&activeOnly=true`)
      .then((r) => r.json())
      .then((data: { requests?: Array<{ id: string; kind: string }> }) => {
        if (cancelled || !data?.requests || data.requests.length === 0) return;
        const unpaywallReq = data.requests.find((r) => r.kind === 'RETRIEVAL_BATCH_UNPAYWALL');
        if (unpaywallReq) {
          batchAbortRef.current = ac;
          setBatchProgress({ running: true, done: 0, total: 0, summary: null });
          pollGeminiRequest<{ summary: BatchUnpaywallSummaryState }>(unpaywallReq.id, {
            signal: ac.signal,
            intervalMs: 500,
            onProgress: (prog) => {
              const raw = prog.partialResult as { summary?: BatchUnpaywallSummaryState; partialResult?: { summary?: BatchUnpaywallSummaryState } } | undefined;
              const partial = raw?.summary ?? raw?.partialResult?.summary;
              setBatchProgress({
                running: true,
                cancelling: ac.signal.aborted,
                done: prog.countedRecords ?? partial?.processed ?? 0,
                total: prog.totalRecords ?? partial?.totalSoughtWithDoi ?? 0,
                summary: partial ?? null,
              });
            },
          }).then((poll) => {
            if (!cancelled) {
              setBatchProgress(null);
              if (poll.ok) void onRefresh();
            }
          });
        }
        const reextractReq = data.requests.find((r) => r.kind === 'RETRIEVAL_REEXTRACT_V2');
        if (reextractReq) {
          setReextractProgress({
            running: true, done: 0, total: 0, reextractedCount: 0, skippedCount: 0, failedCount: 0, failures: [],
          });
          pollGeminiRequest<{
            result: {
              reextractedCount: number; skippedCount: number; failedCount?: number;
              failures?: Array<{ fileId: string; recordId: string; fileName: string; reason: string }>;
            };
          }>(reextractReq.id, {
            intervalMs: 500,
            onProgress: (prog) => {
              const raw = prog.partialResult as { result?: { reextractedCount: number; skippedCount: number; failedCount?: number; failures?: Array<{ fileId: string; recordId: string; fileName: string; reason: string }> }; partialResult?: { result?: { reextractedCount: number; skippedCount: number; failedCount?: number; failures?: Array<{ fileId: string; recordId: string; fileName: string; reason: string }> } } } | undefined;
              const partial = raw?.result ?? raw?.partialResult?.result;
              if (partial) {
                setReextractProgress({
                  running: true, done: prog.countedRecords ?? 0, total: prog.totalRecords ?? 0,
                  reextractedCount: partial.reextractedCount ?? 0, skippedCount: partial.skippedCount ?? 0,
                  failedCount: partial.failedCount ?? 0, failures: partial.failures ?? [],
                });
              }
            },
          }).then((poll) => {
            if (!cancelled) {
              setReextractProgress(null);
              if (poll.ok) void onRefresh();
            }
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeProjectId, onRefresh]);

  const handleCancelBatchUnpaywall = (): void => {
    if (batchAbortRef.current) {
      batchAbortRef.current.abort();
      setBatchProgress((prev) => (prev ? { ...prev, cancelling: true } : null));
    }
  };

  const handleRunBatchUnpaywall = async (limit?: number): Promise<void> => {
    if (!activeProjectId) return;
    const ac = new AbortController();
    batchAbortRef.current = ac;
    setBatchProgress({ running: true, cancelling: false, done: 0, total: 0, summary: null });
    try {
      const res = await fetch(`/api/projects/${activeProjectId}/fulltexts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'batch_unpaywall',
          contactEmail: unpaywallEmail.trim() || undefined,
          limit,
          delayMs: 1000,
          async: true,
        }),
      });

      let summaryData: BatchUnpaywallSummaryState | null = null;

      if (res.status === 202) {
        const acc = (await res.json()) as { requestId: string };
        const poll = await pollGeminiRequest<{ summary: BatchUnpaywallSummaryState }>(acc.requestId, {
          signal: ac.signal,
          intervalMs: 500,
          onProgress: (prog) => {
            const raw = prog.partialResult as { summary?: BatchUnpaywallSummaryState; partialResult?: { summary?: BatchUnpaywallSummaryState } } | undefined;
            const partial = raw?.summary ?? raw?.partialResult?.summary;
            setBatchProgress({
              running: true,
              cancelling: ac.signal.aborted,
              done: prog.countedRecords ?? partial?.processed ?? 0,
              total: prog.totalRecords ?? partial?.totalSoughtWithDoi ?? 0,
              summary: partial ?? null,
            });
          },
        });
        if (!poll.ok) {
          if (poll.errorCode === 'CANCELLED' || ac.signal.aborted) {
            toast.info('Batch Unpaywall cancelled.');
            return;
          }
          throw new Error(poll.error || 'Batch Unpaywall failed');
        }
        summaryData = poll.result?.summary ?? null;
      } else {
        const syncRes = (await res.json().catch(() => ({}))) as { summary?: BatchUnpaywallSummaryState; error?: string };
        if (!res.ok) throw new Error(syncRes.error || 'Batch Unpaywall failed');
        summaryData = syncRes.summary ?? null;
      }

      setBatchProgress({
        running: false,
        cancelling: false,
        done: summaryData?.processed ?? 0,
        total: summaryData?.totalSoughtWithDoi ?? 0,
        summary: summaryData,
      });

      if (summaryData) {
        toast.success(
          `Batch Unpaywall complete: ${summaryData.success} success, ${summaryData.paywalled} paywalled, ${summaryData.notFound} not found, ${summaryData.error} error.`
        );
      }
      await onRefresh();
    } catch (e) {
      if (ac.signal.aborted) {
        toast.info('Batch Unpaywall cancelled.');
      } else {
        toast.error(e instanceof Error ? e.message : String(e));
      }
    } finally {
      batchAbortRef.current = null;
      setBatchProgress((prev) => (prev ? { ...prev, running: false, cancelling: false } : null));
    }
  };

  const handleReextractV2 = async (): Promise<void> => {
    if (!activeProjectId) return;
    try {
      const prev = (await (
        await fetch(`/api/projects/${activeProjectId}/fulltexts/re-extract-v2`)
      ).json()) as {
        preview: {
          totalAttachedFiles: number;
          filesNeedingV2: number;
          needingV2Files?: Array<{ fileId: string; recordId: string; fileName: string }>;
        };
      };
      const total = prev.preview.totalAttachedFiles;
      const count = prev.preview.filesNeedingV2;
      const needing = prev.preview.needingV2Files ?? [];
      let needingDetail = `${count} need v2`;
      if (needing.length > 0 && needing.length <= 3) {
        const fileList = needing
          .map((f) => `Record ${f.recordId.slice(-8)} [${f.fileName}]`)
          .join(', ');
        needingDetail = `${count} need v2: ${fileList}`;
      }
      if (
        !window.confirm(
          `Re-extract full texts (v2) for ${total} files (${needingDetail})? Existing text versions will be preserved.`
        )
      ) {
        return;
      }
      setBusy(true);
      setReextractProgress({
        running: true,
        done: 0,
        total,
        reextractedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        failures: [],
      });

      const res = await fetch(`/api/projects/${activeProjectId}/fulltexts/re-extract-v2`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ async: true }),
      });

      let resultData: {
        reextractedCount: number;
        skippedCount: number;
        failedCount?: number;
        failures?: Array<{ fileId: string; recordId: string; fileName: string; reason: string }>;
      } | null = null;

      if (res.status === 202) {
        const acc = (await res.json()) as { requestId: string };
        const poll = await pollGeminiRequest<{
          result: {
            reextractedCount: number;
            skippedCount: number;
            failedCount?: number;
            failures?: Array<{ fileId: string; recordId: string; fileName: string; reason: string }>;
          };
        }>(acc.requestId, {
          intervalMs: 500,
          onProgress: (prog) => {
            const partial = prog.partialResult?.result;
            if (partial) {
              setReextractProgress({
                running: true,
                done: prog.countedRecords ?? 0,
                total: prog.totalRecords ?? total,
                reextractedCount: partial.reextractedCount ?? 0,
                skippedCount: partial.skippedCount ?? 0,
                failedCount: partial.failedCount ?? 0,
                failures: partial.failures ?? [],
              });
            }
          },
        });
        if (!poll.ok) throw new Error(poll.error || 'Re-extraction failed');
        resultData = poll.result?.result ?? null;
      } else {
        const syncRes = (await res.json()) as { result?: typeof resultData };
        resultData = syncRes.result ?? null;
      }

      setReextractProgress({
        running: false,
        done: total,
        total,
        reextractedCount: resultData?.reextractedCount ?? 0,
        skippedCount: resultData?.skippedCount ?? 0,
        failedCount: resultData?.failedCount ?? 0,
        failures: resultData?.failures ?? [],
      });
      toast.success(
        `Re-extracted ${(resultData?.reextractedCount ?? 0) + (resultData?.skippedCount ?? 0)} PDFs (${resultData?.reextractedCount ?? 0} processed, ${resultData?.skippedCount ?? 0} skipped); ${resultData?.failedCount ?? 0} failed.`
      );
      await onRefresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return {
    batchProgress,
    reextractProgress,
    handleRunBatchUnpaywall,
    handleCancelBatchUnpaywall,
    handleReextractV2,
  };
}
