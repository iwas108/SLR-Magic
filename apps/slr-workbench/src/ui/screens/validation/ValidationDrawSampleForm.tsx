'use client';

import React, { useState } from 'react';
import { SAMPLE_TYPES, type SampleType } from '@/domain/validation/types';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { UiSamplePopulationCounts } from '../../validation-types';

export interface ValidationDrawSampleFormProps {
  readonly busy: boolean;
  readonly populationCounts: UiSamplePopulationCounts;
  readonly onDrawSample: (params: { sampleType: SampleType; targetSize: number; seed: string }) => Promise<void>;
}

export function ValidationDrawSampleForm(props: ValidationDrawSampleFormProps): React.ReactElement {
  const [sampleType, setSampleType] = useState<SampleType>('STAGE1_EXCLUSION_AUDIT');
  const [targetSize, setTargetSize] = useState<string>('100');
  const [seed, setSeed] = useState<string>('');

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs">
        <span className="font-medium text-muted">Sample Type</span>
        <select
          aria-label="Sample Type"
          value={sampleType}
          onChange={(e) => {
            const next = e.target.value as SampleType;
            setSampleType(next);
            if (next === 'STAGE2_EXCLUSION_AUDIT') setTargetSize('30');
            else if (next === 'STAGE1_EXCLUSION_AUDIT') setTargetSize('100');
          }}
          className="border border-default rounded px-2 py-1 bg-surface text-xs text-primary w-full"
        >
          {SAMPLE_TYPES.map((t) => (
            <option key={t} value={t}>
              {formatEnumLabel(t)}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-muted">Size (n)</span>
          <Input
            aria-label="Target Size (n)"
            type="number"
            min={1}
            value={targetSize}
            onChange={(e) => setTargetSize(e.target.value)}
            className="h-7 text-xs bg-surface"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-muted">Seed</span>
          <Input
            aria-label="Explicit Seed"
            type="text"
            placeholder="e.g. audit-2026"
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
            className="h-7 text-xs bg-surface"
          />
        </label>
      </div>

      <div className="flex items-center justify-between text-xs text-muted pt-1 border-t border-default">
        <span className="truncate">
          {(() => {
            const c = props.populationCounts;
            if (sampleType === 'STAGE2_EXCLUSION_AUDIT') return <>Stage 2 exclusions: <strong className="text-primary font-semibold">{c.stage2Exclusions ?? 0}</strong></>;
            if (sampleType === 'STAGE1_PILOT') return <>Canonical records: <strong className="text-primary font-semibold">{c.canonicalRecords}</strong></>;
            if (sampleType === 'STAGE2_PILOT') return <>Stage 1 includes: <strong className="text-primary font-semibold">{c.stage1Included}</strong></>;
            if (sampleType === 'REPEAT_RUN') return <>Stage 1 screened: <strong className="text-primary font-semibold">{c.stage1Screened}</strong></>;
            if (sampleType === 'INTRA_RATER') return <>Human reviewed: <strong className="text-primary font-semibold">{c.stage1HumanReviewed}</strong></>;
            if (sampleType === 'STAGE3_4_PILOT' || sampleType === 'BLIND_CODING' || sampleType === 'STAGE4_INDEPENDENT_CORE') {
              return <>Stage 2 includes: <strong className="text-primary font-semibold">{c.stage2Included}</strong></>;
            }
            return <>Stage 1 exclusions: <strong className="text-primary font-semibold">{c.stage1Exclusions}</strong></>;
          })()}
        </span>
        <Button
          size="sm"
          disabled={props.busy}
          onClick={() =>
            void props.onDrawSample({
              sampleType,
              targetSize: Number.parseInt(targetSize, 10) || 0,
              seed,
            })
          }
          className="text-xs h-7 px-3 font-semibold"
        >
          Draw Sample
        </Button>
      </div>
    </div>
  );
}
