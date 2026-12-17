'use client';

import { useEffect, useState } from 'react';
import type { ModelVsHumanItem, ModelVsHumanReport } from '@/domain/validation/model-vs-human';
import { workbenchDownload } from '@/ui/lib/workbench-mode';

export interface AvailableRunSummary {
  readonly id: string;
  readonly stage: string;
  readonly modelId: string;
  readonly runKind: string | null;
  readonly createdAt: string;
}

export function useModelVsHumanPanel(
  projectId: string,
  availableRuns: ReadonlyArray<AvailableRunSummary>,
) {
  const screeningRuns = availableRuns.filter(
    (r) => r.stage === 'STAGE_1' || r.stage === 'STAGE_2',
  );
  const [selectedRunId, setSelectedRunId] = useState<string>(screeningRuns[0]?.id ?? '');
  const [report, setReport] = useState<ModelVsHumanReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disagreementsOnly, setDisagreementsOnly] = useState(false);

  useEffect(() => {
    const valid = screeningRuns.some((r) => r.id === selectedRunId);
    if (!valid) {
      setSelectedRunId(screeningRuns[0]?.id ?? '');
    }
  }, [screeningRuns, selectedRunId]);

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
    screeningRuns,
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
