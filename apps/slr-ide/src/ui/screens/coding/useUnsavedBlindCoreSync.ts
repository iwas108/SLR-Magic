'use client';

import { useEffect } from 'react';
import {
  clearTabBlindCoreDirty,
  setBlindCoreRecordDirty,
} from '@/ui/lib/blind-core-draft-state';

export function useUnsavedBlindCoreSync(params: {
  readonly projectId?: string;
  readonly recordId?: string | null;
  readonly dirty: boolean;
  readonly active: boolean;
}): void {
  const { projectId, recordId, dirty, active } = params;

  useEffect(() => {
    if (!projectId || !recordId) return;
    setBlindCoreRecordDirty(projectId, recordId, active && dirty);
    return () => {
      setBlindCoreRecordDirty(projectId, recordId, false);
    };
  }, [projectId, recordId, dirty, active]);

  useEffect(() => {
    if (!projectId || typeof window === 'undefined') return;
    const handleUnload = () => clearTabBlindCoreDirty(projectId);
    window.addEventListener('beforeunload', handleUnload);
    return () => window.removeEventListener('beforeunload', handleUnload);
  }, [projectId]);
}
