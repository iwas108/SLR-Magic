'use client';

import { useEffect, useState } from 'react';
import type { ModelVsHumanItem, ModelVsHumanReport } from '@/domain/validation/model-vs-human';
import { workbenchDownload } from '@/ui/lib/workbench-mode';

export function useModelVsHumanPanel(
  projectId: string,
  availableRuns: ReadonlyArray<{ readonly id: string }>,
) {
  const [selectedRunId, setSelectedRunId] = useState<string>(availableRuns[0]?.id ?? '');
  const [report, setReport] = useState<ModelVsHumanReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disagreementsOnly, setDisagreementsOnly] = useState(false);

  useEffect(() => {
    if (!selectedRunId && availableRuns.length > 0 && availableRuns[0]) {
      setSelectedRunId(availableRuns[0].id);
    }
  }, [availableRuns, selectedRunId]);

  useEffect(() => {
    if (!selectedRunId) return;
    let cancelled = false;
    setBusy(true);
    setError(null);

    fetch(`/api/projects/${projectId}/validation?runId=${selectedRunId}`)
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? 'Failed to load model vs human report');
        }
        return res.json() as Promise<ModelVsHumanReport>;
      })
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, selectedRunId]);

  const handleDownloadCsv = () => {
    if (!selectedRunId) return;
    void workbenchDownload(
      `/api/projects/${projectId}/validation?runId=${selectedRunId}&format=csv`,
      `model-vs-human-${selectedRunId}.csv`
    );
  };

  const displayedItems = (report?.items ?? []).filter((item: ModelVsHumanItem) =>
    disagreementsOnly ? item.isDisagreement : true
  );

  return {
    selectedRunId,
    setSelectedRunId,
    report,
    busy,
    error,
    disagreementsOnly,
    setDisagreementsOnly,
    displayedItems,
    handleDownloadCsv,
  };
}
