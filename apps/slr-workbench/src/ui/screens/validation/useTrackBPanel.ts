'use client';

import { useState } from 'react';
import {
  fetchTrackBCohort,
  postTrackBAction,
  type ProvenanceSummary,
  type RevealProposalsResponse,
} from './trackBApi';

export function useTrackBPanel(
  projectId: string,
  protocolVersionId: string | null,
  onUpdated?: () => void,
) {
  const [stage, setStage] = useState<'1' | '2' | '3' | '4'>('2');
  const [reviewerId, setReviewerId] = useState('lead-researcher');
  const [paperId, setPaperId] = useState('');
  const [decision, setDecision] = useState<'INCLUDE' | 'EXCLUDE'>('INCLUDE');
  const [rationale, setRationale] = useState('');
  const [runGroupId, setRunGroupId] = useState('');
  const [signOffNote, setSignOffNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [provenance, setProvenance] = useState<ProvenanceSummary | null>(null);
  const [revealedGating, setRevealedGating] = useState<RevealProposalsResponse | null>(null);

  async function refreshCohort(): Promise<void> {
    if (!protocolVersionId) return;
    setBusy(true);
    setError(null);
    try {
      const body = await fetchTrackBCohort(projectId, protocolVersionId, stage);
      if (body.provenanceSummary) setProvenance(body.provenanceSummary);
      setStatus(`Loaded ${body.decisions?.length ?? 0} authoritative Track A/B decisions for Stage ${stage}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function postTrackB(payload: Record<string, unknown>, okMsg: string): Promise<void> {
    if (!protocolVersionId) {
      setError('Select or freeze a protocol version first.');
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await postTrackBAction<RevealProposalsResponse>(projectId, protocolVersionId, stage, payload);
      if (payload.action === 'reveal_proposals') {
        setRevealedGating(res);
      }
      setStatus(okMsg);
      await refreshCohort();
      onUpdated?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return {
    stage, setStage,
    reviewerId, setReviewerId,
    paperId, setPaperId,
    decision, setDecision,
    rationale, setRationale,
    runGroupId, setRunGroupId,
    signOffNote, setSignOffNote,
    busy, status, error, provenance, revealedGating,
    refreshCohort,
    postTrackB,
  };
}
