'use client';

import { useState } from 'react';
import { fetchIdentificationPaperIds, postTrackAAction, type TrackAIrrResult } from './trackAApi';

function triggerJsonDownload(payload: unknown, fileName: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function useTrackAPanel(
  projectId: string,
  protocolVersionId: string | null,
  onUpdated?: () => void,
) {
  const [stage, setStage] = useState<'1' | '2' | '3' | '4'>('1');
  const [reviewerSlotId, setReviewerSlotId] = useState('rev-alice');
  const [paperIdsInput, setPaperIdsInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [irr, setIrr] = useState<TrackAIrrResult | null>(null);

  async function resolvePaperIds(): Promise<string[]> {
    const manual = paperIdsInput.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
    if (manual.length > 0) return manual;
    return fetchIdentificationPaperIds(projectId);
  }

  async function handleExportBlinded(): Promise<void> {
    if (!protocolVersionId) {
      setError('Freeze or select a protocol version first.');
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const paperIds = await resolvePaperIds();
      if (paperIds.length === 0) throw new Error('No records found in project to export.');
      const body = await postTrackAAction<{ blindedRecords?: unknown[] }>(
        projectId,
        {
          action: 'export_blinded_bundle',
          protocolVersionId,
          stage: Number(stage),
          reviewerSlotId: reviewerSlotId.trim() || 'rev-1',
          paperIds,
        },
        'Export failed',
      );
      triggerJsonDownload(body, `${reviewerSlotId.trim() || 'rev'}_stage${stage}.slr-review`);
      setStatus(`Exported blinded Stage ${stage} .slr-review v2.0 bundle (${body.blindedRecords?.length ?? 0} records).`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleComputeIrr(files: FileList | null): Promise<void> {
    if (!files || files.length < 2 || !protocolVersionId) {
      setError('Select at least 2 completed .slr-review v2.0 files.');
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const reviewerBundles = await Promise.all(
        Array.from(files).map(async (f) => JSON.parse(await f.text()) as unknown),
      );
      const body = await postTrackAAction<TrackAIrrResult>(
        projectId,
        { action: 'compute_irr', protocolVersionId, stage: Number(stage), reviewerBundles },
        'IRR check failed',
      );
      setIrr(body);
      setStatus(`Computed Track A IRR across ${body.reviewerIds.length} reviewers (${body.evaluatedPaperCount} papers).`);
      onUpdated?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleImportConsensus(file: File | null): Promise<void> {
    if (!file) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const bundle = JSON.parse(await file.text()) as unknown;
      const body = await postTrackAAction<{
        importedCount?: number;
        provenanceSummary?: { totalIncluded: number; humanVerifiedCount: number };
      }>(projectId, { action: 'import_consensus', bundle }, 'Consensus import failed');
      setStatus(
        `Imported ${body.importedCount ?? 0} HUMAN_VERIFIED consensus decision(s) (included: ${body.provenanceSummary?.totalIncluded ?? 0}).`,
      );
      onUpdated?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return {
    stage, setStage,
    reviewerSlotId, setReviewerSlotId,
    paperIdsInput, setPaperIdsInput,
    busy, status, error, irr,
    handleExportBlinded,
    handleComputeIrr,
    handleImportConsensus,
  };
}
