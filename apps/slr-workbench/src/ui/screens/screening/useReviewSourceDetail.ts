'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import type { RecordSourceDetailUiDto } from '@/ui/types';

export function useReviewSourceDetail(
  projectId: string | null,
  recordId: string | null,
  stage?: string | null,
  protocolVersionId?: string | null
): {
  readonly sourceDetail: RecordSourceDetailUiDto | null;
  readonly sourceLoading: boolean;
  readonly reloadSource: () => Promise<void>;
} {
  const [sourceDetail, setSourceDetail] = useState<RecordSourceDetailUiDto | null>(null);
  const [sourceLoading, setSourceLoading] = useState<boolean>(false);
  const reqIdRef = useRef(0);

  const fetchSource = useCallback(async () => {
    const myReqId = ++reqIdRef.current;
    if (!projectId || !recordId) {
      setSourceDetail(null);
      setSourceLoading(false);
      return;
    }
    setSourceLoading(true);
    try {
      const sp = new URLSearchParams({ recordId });
      if (stage) sp.set('stage', stage);
      if (protocolVersionId) sp.set('protocolVersionId', protocolVersionId);
      const res = await fetch(`/api/projects/${projectId}/review/source?${sp.toString()}`);
      if (myReqId !== reqIdRef.current) return;
      if (res.ok) {
        const data = (await res.json()) as RecordSourceDetailUiDto;
        if (myReqId !== reqIdRef.current) return;
        setSourceDetail(data);
      } else {
        setSourceDetail(null);
      }
    } catch {
      if (myReqId === reqIdRef.current) {
        setSourceDetail(null);
      }
    } finally {
      if (myReqId === reqIdRef.current) {
        setSourceLoading(false);
      }
    }
  }, [projectId, recordId, stage, protocolVersionId]);

  useEffect(() => {
    void fetchSource();
  }, [fetchSource]);

  const effectiveSourceDetail =
    sourceDetail && sourceDetail.recordId === recordId ? sourceDetail : null;

  return { sourceDetail: effectiveSourceDetail, sourceLoading, reloadSource: fetchSource };
}
