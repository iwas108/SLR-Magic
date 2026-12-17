'use client';

import React from 'react';
import type { BatchFallbackTier, RunThinkingLevel, ServiceTier } from '@/domain/screening/types';
import { themeTokens } from '@/ui/theme/tokens';
import type { RunStageUi } from '@/ui/types';
import { BatchFallbackTierNotice } from './BatchFallbackTierNotice';

export function GeminiConfigFields(props: {
  readonly stage?: RunStageUi;
  readonly serviceTier: ServiceTier;
  readonly setServiceTier: (val: ServiceTier) => void;
  readonly batchFallbackTier?: BatchFallbackTier;
  readonly setBatchFallbackTier?: (val: BatchFallbackTier) => void;
  readonly temperature: string;
  readonly setTemperature: (val: string) => void;
  readonly maxOutputTokens: string;
  readonly setMaxOutputTokens: (val: string) => void;
  readonly stream: boolean;
  readonly setStream: (val: boolean) => void;
  readonly fromProtocolSnapshot?: boolean;
  readonly stageSettingsVersion?: number | null;
  readonly tempError?: string | null;
  readonly maxTokensError?: string | null;
}): React.ReactElement {
  const isBatch = props.serviceTier === 'batch';

  return (
    <div className="grid grid-cols-3 gap-3">
      {(props.fromProtocolSnapshot || (props.stageSettingsVersion !== undefined && props.stageSettingsVersion !== null)) && (
        <div className="col-span-3 text-xs text-[var(--text-secondary)] font-medium">
          {props.fromProtocolSnapshot
            ? 'From frozen protocol stage snapshot'
            : `From Settings → Stages, version ${props.stageSettingsVersion}`}
        </div>
      )}
      <div>
        <label className="block text-xs font-medium mb-1" htmlFor="run-tier-select">
          Service tier
        </label>
        <select
          id="run-tier-select"
          value={props.serviceTier}
          onChange={(e) => props.setServiceTier(e.target.value as ServiceTier)}
          className={themeTokens.classes.input}
        >
          <option value="standard">Standard</option>
          <option value="flex">Flex</option>
          <option value="batch">Batch (24h async, 50% off)</option>
        </select>
      </div>
      {isBatch && props.stage === 'STAGE_4' && props.setBatchFallbackTier && (
        <BatchFallbackTierNotice batchFallbackTier={props.batchFallbackTier} setBatchFallbackTier={props.setBatchFallbackTier} />
      )}
      <div>
        <label className="block text-xs font-medium mb-1" htmlFor="run-temp-input">
          Temperature
        </label>
        <input
          id="run-temp-input"
          type="number"
          step="0.1"
          min={0}
          max={2}
          value={props.temperature}
          onChange={(e) => props.setTemperature(e.target.value)}
          className={themeTokens.classes.input}
        />
        {props.tempError && (
          <span className="text-[11px] text-[var(--status-error-text)] block mt-0.5">
            {props.tempError}
          </span>
        )}
      </div>
      <div>
        <label className="block text-xs font-medium mb-1" htmlFor="run-max-tokens">
          Max tokens
        </label>
        <input
          id="run-max-tokens"
          type="number"
          step="128"
          min={128}
          max={isBatch ? 32768 : 65536}
          value={props.maxOutputTokens}
          onChange={(e) => props.setMaxOutputTokens(e.target.value)}
          className={themeTokens.classes.input}
        />
        {props.maxTokensError && (
          <span className="text-[11px] text-[var(--status-error-text)] block mt-0.5">
            {props.maxTokensError}
          </span>
        )}
      </div>
      <div className="col-span-3 flex items-center gap-2 pt-0.5">
        <input
          id="run-stream-checkbox"
          type="checkbox"
          checked={isBatch ? false : props.stream}
          disabled={isBatch}
          onChange={(e) => props.setStream(e.target.checked)}
          className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
        />
        <label htmlFor="run-stream-checkbox" className="text-xs text-[var(--text-secondary)] select-none">
          {isBatch
            ? 'Disabled for Batch (non-streaming, 32,768-token cap; Stage 4 cutoffs automatically use the fallback live streaming tier)'
            : 'Stream output (recommended for large 65,536-token Stage 4 outputs)'}
        </label>
      </div>
    </div>
  );
}

export type { RunThinkingLevel };
