'use client';

import { toast } from 'sonner';
import type { SecondSourceFetchPreviewDto } from '@/domain/snowballing/second-source-types';
import { pollGeminiRequest } from '@/ui/screens/screening/poll-request';

export function useSecondSourceActions(params: {
  readonly activeProjectId: string | null;
  readonly setBusy: (v: boolean) => void;
  readonly setError: (v: string | null) => void;
  readonly setNotice: (v: string | null) => void;
  readonly setSecondSourcePreview: (p: SecondSourceFetchPreviewDto | null) => void;
  readonly loadWorkbench: (projectId: string) => Promise<void>;
}) {
  const {
    activeProjectId,
    setBusy,
    setError,
    setNotice,
    setSecondSourcePreview,
    loadWorkbench,
  } = params;

  const handleFetchSecondSource = async (opts?: {
    readonly seedRecordIds?: ReadonlyArray<string>;
    readonly enableProtocol8Filter?: boolean;
    readonly sources?: ReadonlyArray<'OPENCITATIONS' | 'SEMANTIC_SCHOLAR' | 'OPENALEX'>;
  }): Promise<boolean> => {
    if (!activeProjectId) return false;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${activeProjectId}/snowballing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'FETCH_SECOND_SOURCE',
          seedRecordIds: opts?.seedRecordIds,
          enableProtocol8Filter: opts?.enableProtocol8Filter,
          sources: opts?.sources,
          async: true,
        }),
      });
      if (res.status === 202) {
        const acc = (await res.json()) as { requestId: string };
        const polled = await pollGeminiRequest<SecondSourceFetchPreviewDto>(
          acc.requestId,
          { maxWaitMs: 15 * 60 * 1000, intervalMs: 1500 }
        );
        if (!polled.ok || !polled.result) {
          setError(polled.error ?? 'Second-source citation fetch failed.');
          return false;
        }
        setSecondSourcePreview(polled.result);
        toast.success(
          `Preview ready: ${polled.result.newDoisCount} new DOI(s), ${polled.result.alreadyPresentCount} already present.`
        );
        await loadWorkbench(activeProjectId);
        return true;
      }
      const data = (await res.json()) as SecondSourceFetchPreviewDto & { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Second-source citation fetch failed.');
        return false;
      }
      setSecondSourcePreview(data);
      toast.success(
        `Preview ready: ${data.newDoisCount} new DOI(s), ${data.alreadyPresentCount} already present.`
      );
      await loadWorkbench(activeProjectId);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error fetching second-source citations.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleImportSecondSource = async (fetchRunId: string): Promise<boolean> => {
    if (!activeProjectId) return false;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${activeProjectId}/snowballing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'IMPORT_SECOND_SOURCE', fetchRunId }),
      });
      const data = (await res.json()) as {
        error?: string;
        batchesCreated?: number;
        totalNewRecords?: number;
        totalDuplicatesMatched?: number;
        totalAutomationRemoved?: number;
      };
      if (!res.ok) {
        setError(data.error ?? 'Failed to import second-source records.');
        return false;
      }
      toast.success(
        `Imported ${data.totalNewRecords ?? 0} new record(s) across ${data.batchesCreated ?? 0} batch(es) (${data.totalDuplicatesMatched ?? 0} duplicates, ${data.totalAutomationRemoved ?? 0} Protocol §8 removed).`
      );
      await loadWorkbench(activeProjectId);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error importing second-source records.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return { handleFetchSecondSource, handleImportSecondSource };
}
