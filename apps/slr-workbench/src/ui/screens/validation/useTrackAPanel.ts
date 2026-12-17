'use client';

import { useEffect, useState } from 'react';
import {
  fetchTrackASamplePools,
  postTrackAAction,
  postTrackABinaryExport,
  postTrackAMultipartIrr,
  stripPdfsFromBundleFile,
  type TrackABundleEstimate,
  type TrackAIrrResult,
  type TrackASamplePoolOption,
} from './trackAApi';

export function useTrackAPanel(
  projectId: string,
  protocolVersionId: string | null,
  onUpdated?: () => void,
) {
  const [stage, setStage] = useState<'1' | '2' | '3' | '4'>('1');
  const [reviewerSlotId, setReviewerSlotId] = useState('rev-alice');
  const [selectedSampleId, setSelectedSampleId] = useState('');
  const [paperIdsInput, setPaperIdsInput] = useState('');
  const [compress, setCompress] = useState(true);
  const [embedPdfs, setEmbedPdfs] = useState(false);
  const [samplePools, setSamplePools] = useState<TrackASamplePoolOption[]>([]);
  const [estimate, setEstimate] = useState<TrackABundleEstimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [irr, setIrr] = useState<TrackAIrrResult | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    void fetchTrackASamplePools(projectId)
      .then((list) => { if (active) setSamplePools(list); })
      .catch(() => {});
    return () => { active = false; };
  }, [projectId]);

  useEffect(() => {
    if (!projectId || !embedPdfs) {
      setEstimate(null);
      return;
    }
    let active = true;
    const manual = paperIdsInput.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
    void postTrackAAction<TrackABundleEstimate>(
      projectId,
      {
        action: 'estimate_blinded_bundle',
        stage: Number(stage),
        ...(selectedSampleId ? { sampleId: selectedSampleId } : {}),
        ...(manual.length > 0 ? { paperIds: manual } : {}),
      },
      'Estimate failed',
    )
      .then((res) => { if (active) setEstimate(res); })
      .catch(() => { if (active) setEstimate(null); });
    return () => { active = false; };
  }, [projectId, stage, selectedSampleId, paperIdsInput, embedPdfs]);

  async function handleExportBlinded(): Promise<void> {
    if (!protocolVersionId) {
      setError('Freeze or select a protocol version first.');
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const manual = paperIdsInput.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
      const slot = reviewerSlotId.trim() || 'rev-1';
      const out = await postTrackABinaryExport(
        projectId,
        {
          action: 'export_blinded_bundle',
          protocolVersionId,
          stage: Number(stage),
          reviewerSlotId: slot,
          ...(selectedSampleId ? { sampleId: selectedSampleId } : {}),
          ...(manual.length > 0 ? { paperIds: manual } : {}),
          compress,
          embedPdfs,
        },
        `${slot}_stage${stage}.slr-review`,
      );
      const mb = (out.byteLength / (1024 * 1024)).toFixed(2);
      setStatus(
        out.pdfCount > 0
          ? `Exported INTERNAL .slr-review (${out.pdfCount} embedded PDFs, ${mb} MB). Strip PDFs before publishing.`
          : `Exported ${compress ? 'compressed ' : ''}Stage ${stage} .slr-review v2.0 (${mb} MB).`,
      );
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
      const body = await postTrackAMultipartIrr(projectId, protocolVersionId, Number(stage), files);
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

  async function handleStripPdfsForPublication(file: File | null): Promise<void> {
    if (!file) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await stripPdfsFromBundleFile(projectId, file);
      const origMb = (res.originalBytes / (1024 * 1024)).toFixed(2);
      const cleanKb = (res.sanitizedBytes / 1024).toFixed(1);
      setStatus(
        `Exported publication-safe ${res.fileName}: stripped ${res.strippedPdfCount} PDFs (${origMb} MB -> ${cleanKb} KB).`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return {
    stage, setStage,
    reviewerSlotId, setReviewerSlotId,
    selectedSampleId, setSelectedSampleId,
    paperIdsInput, setPaperIdsInput,
    compress, setCompress,
    embedPdfs, setEmbedPdfs,
    samplePools, estimate,
    busy, status, error, irr,
    handleExportBlinded,
    handleComputeIrr,
    handleImportConsensus,
    handleStripPdfsForPublication,
  };
}
