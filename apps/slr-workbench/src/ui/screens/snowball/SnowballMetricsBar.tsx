import React from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type { SnowballPrismaMetrics } from '@/domain/snowballing/types';

interface SnowballMetricsBarProps {
  readonly metrics: SnowballPrismaMetrics;
  readonly seedCount: number;
}

export function SnowballMetricsBar({
  metrics,
  seedCount,
}: SnowballMetricsBarProps): React.ReactElement {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
      <div className={themeTokens.classes.surfaceCardCompact}>
        <div className="text-xs text-[var(--text-secondary)] font-medium">
          Included Seeds
        </div>
        <div className="text-2xl font-bold tracking-tight mt-1 text-[var(--text-primary)]">
          {seedCount}
        </div>
        <div className="text-xs text-[var(--text-tertiary)] mt-0.5">
          Eligible studies
        </div>
      </div>

      <div className={themeTokens.classes.surfaceCardCompact}>
        <div className="text-xs text-[var(--text-secondary)] font-medium">
          Backward Chasing
        </div>
        <div className="text-2xl font-bold tracking-tight mt-1 text-[var(--text-primary)]">
          {metrics.backwardIterations}
        </div>
        <div className="text-xs text-[var(--text-tertiary)] mt-0.5">
          Reference lists
        </div>
      </div>

      <div className={themeTokens.classes.surfaceCardCompact}>
        <div className="text-xs text-[var(--text-secondary)] font-medium">
          Forward Chasing
        </div>
        <div className="text-2xl font-bold tracking-tight mt-1 text-[var(--text-primary)]">
          {metrics.forwardIterations}
        </div>
        <div className="text-xs text-[var(--text-tertiary)] mt-0.5">
          Cited-by batches
        </div>
      </div>

      <div className={themeTokens.classes.surfaceCardCompact}>
        <div className="text-xs text-[var(--text-secondary)] font-medium">
          Citations Found
        </div>
        <div className="text-2xl font-bold tracking-tight mt-1 text-[var(--accent-primary)]">
          {metrics.totalCitationsIdentified}
        </div>
        <div className="text-xs text-[var(--text-tertiary)] mt-0.5">
          Total identified
        </div>
      </div>

      <div className={themeTokens.classes.surfaceCardCompact}>
        <div className="text-xs text-[var(--text-secondary)] font-medium">
          New Records Queued
        </div>
        <div className="text-2xl font-bold tracking-tight mt-1 text-[var(--status-success-text)]">
          {metrics.uniqueRecordsAdded}
        </div>
        <div className="text-xs text-[var(--text-tertiary)] mt-0.5">
          Added to screening
        </div>
      </div>

      <div className={themeTokens.classes.surfaceCardCompact}>
        <div className="text-xs text-[var(--text-secondary)] font-medium">
          Existing Matched
        </div>
        <div className="text-2xl font-bold tracking-tight mt-1 text-[var(--text-primary)]">
          {metrics.overlapWithDbSearches}
        </div>
        <div className="text-xs text-[var(--text-tertiary)] mt-0.5">
          Pre-existing in SLR
        </div>
      </div>

      <div className={themeTokens.classes.surfaceCardCompact}>
        <div className="text-xs text-[var(--text-secondary)] font-medium">
          Seed Overlaps
        </div>
        <div className="text-2xl font-bold tracking-tight mt-1 text-[var(--text-primary)]">
          {metrics.crossSeedOverlaps}
        </div>
        <div className="text-xs text-[var(--text-tertiary)] mt-0.5">
          Shared by $\ge 2$ seeds
        </div>
      </div>
    </div>
  );
}
