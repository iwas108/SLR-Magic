'use client';

import React from 'react';
import {
  getRuntimeDimensionCodes,
  resolveCodebookLabel,
} from '@/domain/coding/codebook-form-helpers';
import type { CodingDerivedVariables } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { isEdgeDtCodebook } from '@/domain/coding/generic-consistency-dsl';
import { formatEnumLabel } from '@/ui/lib/enum-labels';

function toCodeStr(v: unknown): string {
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return String(o.code ?? o.label ?? o.value ?? 'NR');
  }
  return String(v ?? 'NR');
}

function formatCodeList(
  raw: unknown,
  codebook: CodebookDef | undefined,
  fieldId: string,
  subKey: string
): string {
  if (!Array.isArray(raw)) return formatEnumLabel(toCodeStr(raw));
  if (raw.length === 0) return 'None';
  return raw
    .map((code) =>
      codebook ? resolveCodebookLabel(codebook, fieldId, toCodeStr(code), subKey) : formatEnumLabel(toCodeStr(code))
    )
    .join(', ');
}

export function CodingDerivedVariablesCard({
  derived,
  codebook,
}: {
  readonly derived: CodingDerivedVariables;
  readonly codebook?: CodebookDef;
}): React.ReactElement | null {
  if (codebook && !isEdgeDtCodebook(codebook)) {
    return null;
  }
  const isV2 = derived.footprint_status !== undefined;
  const dimensions = codebook
    ? getRuntimeDimensionCodes(codebook)
    : isV2
      ? (['LATENCY', 'MEMORY', 'ENERGY', 'THERMAL', 'NETWORK', 'COMPUTE_UTIL'] as const)
      : (['LATENCY', 'MEMORY', 'ENERGY', 'THERMAL', 'NETWORK', 'COMPUTE_UTIL', 'SIZE_MASS'] as const);

  return (
    <div className="p-3.5 rounded border border-default bg-subtle space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-primary">
          Automated derived variables (computed)
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {Boolean(derived.TARGET_NOT_EDGE_TWIN_HOST) && (
            <span
              data-testid="flag-badge-target-not-edge"
              className="px-2 py-0.5 rounded text-xs font-medium bg-[var(--color-danger-bg)] text-[var(--color-danger-fg)] border border-[var(--color-danger-border)]"
            >
              <span data-identifier="true">TARGET</span> on non-edge twin host (Review)
            </span>
          )}
          {Boolean(derived.NO_R_DESPITE_EC6) && (
            <span
              data-testid="flag-badge-no-r-ec6"
              className="px-2 py-0.5 rounded text-xs font-medium bg-[var(--color-warning-bg)] text-[var(--color-warning-fg)] border border-[var(--color-warning-border)]"
            >
              No R despite EC-6 (Review)
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="p-2 rounded bg-surface border border-default">
          <span className="text-muted block text-xs">Lowest Twin Tier</span>
          <span className="font-semibold text-primary font-mono">
            {formatEnumLabel(derived.lowest_twin_tier)}
          </span>
        </div>
        <div className="p-2 rounded bg-surface border border-default">
          <span className="text-muted block text-xs">Agri Label</span>
          <span className="font-semibold text-primary font-mono">
            {derived.agri_label || '—'}
          </span>
        </div>
        <div className="p-2 rounded bg-surface border border-default">
          <span className="text-muted block text-xs">
            {isV2 ? 'Core Triad R' : 'Full Footprint'}
          </span>
          <span className="font-semibold text-primary font-mono">
            {(derived.core_triad_R ?? derived.full_footprint) ? 'Yes' : 'No'}
          </span>
        </div>
        <div className="p-2 rounded bg-surface border border-default">
          <span className="text-muted block text-xs">
            {isV2 ? 'Footprint Status' : 'HIL Flag'}
          </span>
          <span className="font-semibold text-primary font-mono">
            {isV2
              ? formatEnumLabel(String(derived.footprint_status ?? 'NR'))
              : derived.hil_flag
                ? 'Yes'
                : 'No'}
          </span>
        </div>
      </div>

      {isV2 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="p-2 rounded bg-surface border border-default">
            <span className="text-muted block text-xs">Off-Edge Twin Host</span>
            <span className="font-semibold text-primary font-mono">
              {derived.off_edge_twin_host ? 'Yes' : 'No'}
            </span>
          </div>
          <div className="p-2 rounded bg-surface border border-default">
            <span className="text-muted block text-xs">HIL Flag</span>
            <span className="font-semibold text-primary font-mono">
              {derived.hil_flag ? 'Yes' : 'No'}
            </span>
          </div>
          <div className="p-2 rounded bg-surface border border-default">
            <span className="text-muted block text-xs">Partial Emulation</span>
            <span className="font-semibold text-primary font-mono">
              {derived.partial_emulation_flag ? 'Yes' : 'No'}
            </span>
          </div>
          <div className="p-2 rounded bg-surface border border-default">
            <span className="text-muted block text-xs">Updated On Edge</span>
            <span className="font-semibold text-primary font-mono">
              {derived.updated_on_edge === true
                ? 'Yes'
                : derived.updated_on_edge === false
                  ? 'No'
                  : formatEnumLabel(String(derived.updated_on_edge ?? 'NR'))}
            </span>
          </div>
        </div>
      )}

      {isV2 && (derived.edge_functions !== undefined || derived.accuracy_on_edge_level !== undefined) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 text-xs">
          {derived.edge_functions !== undefined && (
            <div className="p-2 rounded bg-surface border border-default">
              <span className="text-muted block text-xs">Edge Functions</span>
              <span className="font-semibold text-primary truncate block">
                {formatCodeList(derived.edge_functions, codebook, 'models', 'function')}
              </span>
            </div>
          )}
          {derived.edge_model_families !== undefined && (
            <div className="p-2 rounded bg-surface border border-default">
              <span className="text-muted block text-xs">Edge Model Families</span>
              <span className="font-semibold text-primary truncate block">
                {formatCodeList(derived.edge_model_families, codebook, 'models', 'family')}
              </span>
            </div>
          )}
          {derived.accuracy_on_edge_level !== undefined && (
            <div className="p-2 rounded bg-surface border border-default">
              <span className="text-muted block text-xs">Accuracy On Edge</span>
              <span className="font-semibold text-primary">
                {formatEnumLabel(String(derived.accuracy_on_edge_level ?? 'NA'))}
              </span>
            </div>
          )}
          {derived.accuracy_off_target_after_optimisation !== undefined && (
            <div className="p-2 rounded bg-surface border border-default">
              <span className="text-muted block text-xs">Off-Target After Opt</span>
              <span className="font-semibold text-primary font-mono">
                {derived.accuracy_off_target_after_optimisation === true
                  ? 'Yes'
                  : derived.accuracy_off_target_after_optimisation === false
                    ? 'No'
                    : formatEnumLabel(String(derived.accuracy_off_target_after_optimisation ?? 'NR'))}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
        <span className="text-muted mr-1">Dimensions:</span>
        {dimensions.map((dim) => {
          const st = (derived[`status_${dim}` as keyof typeof derived] as string) ?? 'N';
          const resolved = codebook
            ? resolveCodebookLabel(codebook, 'runtime_measurements', dim, 'dimension')
            : dim;
          const dimLabel = resolved !== dim ? resolved : formatEnumLabel(dim);
          return (
            <span
              key={dim}
              className="px-1.5 py-0.5 rounded border border-default bg-surface font-mono text-xs font-medium text-secondary"
            >
              {dimLabel}: {st}
            </span>
          );
        })}
      </div>
    </div>
  );
}
