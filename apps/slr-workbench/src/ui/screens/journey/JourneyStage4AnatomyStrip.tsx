'use client';

import React from 'react';
import type { RecordJourneyDetailDto } from '@/domain/journey/types';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { WorkbenchLink } from '@/ui/lib/workbench-mode';
import { labelJourneyEnum as labelEnum } from './JourneyScreeningProofSection';

const ANATOMY_VITAL_DOTS = [
  { key: 'LATENCY', short: 'Lat', title: 'Latency' },
  { key: 'MEMORY', short: 'Mem', title: 'Memory' },
  { key: 'ENERGY', short: 'Eng', title: 'Energy and power' },
  { key: 'THERMAL', short: 'Thm', title: 'Thermal' },
  { key: 'NETWORK', short: 'Net', title: 'Network' },
  { key: 'COMPUTE_UTIL', short: 'Cpu', title: 'Compute utilisation' },
] as const;

export interface JourneyStage4AnatomyStripProps {
  readonly recordId: string;
  readonly stage4: RecordJourneyDetailDto['stage4'];
}

export function JourneyStage4AnatomyStrip({
  recordId,
  stage4,
}: JourneyStage4AnatomyStripProps): React.ReactElement | null {
  if (stage4.status !== 'CODED' || (!stage4.rmnDimensions && !stage4.hostTier && !stage4.topology)) {
    return null;
  }

  const rmn = stage4.rmnDimensions ?? {};
  const hostTierLabel = stage4.hostTier ? labelEnum(stage4.hostTier) : 'Not reported';
  const topologyLabel = stage4.topology ? labelEnum(stage4.topology) : 'Not reported';

  return (
    <div
      data-testid="journey-stage4-anatomy-strip"
      className="rounded-md border border-default bg-subtle p-4 flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-primary">3D &amp; Visual Studio summary</span>
        <Button asChild size="sm" variant="outline" className="h-6 px-2 text-xs">
          <WorkbenchLink
            href={`/?screen=anatomy&record=${encodeURIComponent(recordId)}`}
            data-testid="journey-open-anatomy-link"
          >
            Open in 3D &amp; Visual Studio
          </WorkbenchLink>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label="Six vital dimensions">
        {ANATOMY_VITAL_DOTS.map((dim) => {
          const status = rmn[dim.key] ?? 'N';
          const dotClass =
            status === 'R'
              ? 'bg-[var(--status-include-text)] border-[var(--status-include-text)]'
              : status === 'M'
                ? 'bg-[var(--status-review-bg)] border-dashed border-[var(--status-review-text)]'
                : 'bg-transparent border-default';
          return (
            <span
              key={dim.key}
              title={`${dim.title}: ${status}`}
              className="inline-flex items-center gap-1 text-xs text-secondary"
            >
              <span className={`inline-block h-2.5 w-2.5 rounded-full border ${dotClass}`} />
              <span>{dim.short}</span>
            </span>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Badge variant="outline" className="text-xs">
          Host tier: {hostTierLabel}
        </Badge>
        <Badge variant="outline" className="text-xs">
          Topology: {topologyLabel}
        </Badge>
        <Badge variant={stage4.coreTriadR ? 'include' : 'neutral'} className="text-xs">
          Core triad R: {stage4.coreTriadR ? 'Yes' : 'No'}
        </Badge>
      </div>
    </div>
  );
}
