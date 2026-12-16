'use client';

import { useCallback, useEffect, useState } from 'react';
import type { JourneyProtocolDiffResult } from '@/domain/journey/protocol-diff';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import type { JourneyArm, JourneyProtocolOption } from './journey-types';

export function useRecordJourneyDiff(params: {
  readonly activeProjectId: string | null;
  readonly activeProtocolId: string;
  readonly protocols: readonly JourneyProtocolOption[];
  readonly arm: JourneyArm;
}) {
  const { isReadOnly } = useWorkbenchMode();
  const { activeProjectId, activeProtocolId, protocols, arm } = params;
  const [compareEnabled, setCompareEnabled] = useState(false);
  const [compareProtocolId, setCompareProtocolId] = useState('');
  const [diffResult, setDiffResult] = useState<JourneyProtocolDiffResult | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  useEffect(() => {
    if (protocols.length < 2) {
      setCompareEnabled(false);
      setCompareProtocolId('');
      return;
    }
    const other = protocols.find((p) => p.id !== activeProtocolId)?.id ?? '';
    setCompareProtocolId((prev) => (prev && prev !== activeProtocolId && protocols.some((p) => p.id === prev) ? prev : other));
  }, [protocols, activeProtocolId]);

  const loadDiff = useCallback(async () => {
    if (isReadOnly || !compareEnabled || !activeProjectId || !activeProtocolId || !compareProtocolId) {
      setDiffResult(null);
      return;
    }
    setLoadingDiff(true);
    setDiffError(null);
    try {
      const qs = new URLSearchParams({
        view: 'diff',
        protocolVersionId: activeProtocolId,
        compareProtocolVersionId: compareProtocolId,
        arm,
      });
      const res = await fetch(`/api/projects/${activeProjectId}/journey?${qs.toString()}`);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error ?? 'Failed to compare protocol versions');
      }
      setDiffResult((await res.json()) as JourneyProtocolDiffResult);
    } catch (err) {
      setDiffError(err instanceof Error ? err.message : 'Failed to compare protocol versions');
      setDiffResult(null);
    } finally {
      setLoadingDiff(false);
    }
  }, [isReadOnly, compareEnabled, activeProjectId, activeProtocolId, compareProtocolId, arm]);

  useEffect(() => {
    void loadDiff();
  }, [loadDiff]);

  return {
    canCompare: !isReadOnly && protocols.length >= 2,
    compareEnabled,
    setCompareEnabled,
    compareProtocolId,
    setCompareProtocolId,
    diffResult,
    loadingDiff,
    diffError,
  };
}
