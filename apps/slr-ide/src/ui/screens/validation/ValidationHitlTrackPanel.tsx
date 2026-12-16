'use client';

import { ValidationTrackAPanel } from './ValidationTrackAPanel';
import { ValidationTrackBPanel } from './ValidationTrackBPanel';

export function ValidationHitlTrackPanel({
  projectId,
  protocolVersionId,
  onUpdated,
}: {
  readonly projectId: string;
  readonly protocolVersionId: string | null;
  readonly onUpdated?: () => void;
}): React.ReactElement {
  return (
    <div className="p-5 overflow-y-auto h-full space-y-5">
      <ValidationTrackAPanel
        projectId={projectId}
        protocolVersionId={protocolVersionId}
        onUpdated={onUpdated}
      />
      <ValidationTrackBPanel
        projectId={projectId}
        protocolVersionId={protocolVersionId}
        onUpdated={onUpdated}
      />
    </div>
  );
}
