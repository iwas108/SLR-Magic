'use client';

import React from 'react';
import Link from 'next/link';
import type { LlmProviderName, PricingEntry, RunRecord, RunThinkingLevel, ServiceTier, BatchFallbackTier } from '@/domain/screening/types';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { themeTokens } from '@/ui/theme/tokens';
import type {
  ProtocolVersionUiDto,
  RunStageUi,
  RunTargetScopeUi,
  Stage1RunPreviewUiDto,
  StartStage1RunUiInput,
  VaultStatusUiDto,
} from '@/ui/types';

export { GeminiConfigFields } from './GeminiConfigFields';
export { NewRunProviderFields } from './NewRunProviderFields';
export { formatStageNumber, resolveInheritedStageAutoSwitch } from './newRunFormHelpers';

export interface E2eProviderOptionUi {
  readonly id: LlmProviderName;
  readonly label: string;
  readonly defaultModelsByStage: Readonly<Record<string, string>>;
}

export interface NewRunDrawerProps {
  readonly projectId?: string;
  readonly open: boolean;
  readonly initialStage?: RunStageUi;
  readonly onClose: () => void;
  readonly frozenProtocols: ReadonlyArray<ProtocolVersionUiDto>;
  readonly runs?: ReadonlyArray<RunRecord>;
  readonly pricing: ReadonlyArray<PricingEntry>;
  readonly preview: Stage1RunPreviewUiDto | null;
  readonly busy: boolean;
  readonly workerOnline?: boolean;
  readonly workerHasKey?: boolean;
  readonly workerVaultUnlocked?: boolean;
  readonly vaultSecrets?: VaultStatusUiDto['secrets'];
  readonly e2eMode?: boolean;
  readonly e2eProviders?: ReadonlyArray<E2eProviderOptionUi>;
  readonly onPreview: (input: {
    readonly stage?: RunStageUi;
    readonly protocolVersionId: string;
    readonly provider: LlmProviderName;
    readonly modelId: string;
    readonly modelProfileId?: string;
    readonly thinkingLevel?: RunThinkingLevel;
    readonly serviceTier?: ServiceTier;
    readonly batchFallbackTier?: BatchFallbackTier;
    readonly temperature?: number;
    readonly maxOutputTokens?: number;
    readonly stream?: boolean;
    readonly targetScope: RunTargetScopeUi;
    readonly maxRecords?: number;
    readonly sampleSeed?: string;
    readonly primaryRunId?: string;
    readonly sampleId?: string;
    readonly sourceRunId?: string;
  }) => Promise<Stage1RunPreviewUiDto | null>;
  readonly onStartRun: (input: StartStage1RunUiInput) => Promise<void>;
}

export function FrozenProtocolNotice(): React.ReactElement {
  return (
    <div className="p-4 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] space-y-3">
      <StatusBadge status="needs_review" label="Frozen protocol required" />
      <p className="text-sm text-[var(--text-secondary)]">
        Every screening run must reference an immutable frozen protocol version so prompts, schemas, and criteria hashes are locked.
      </p>
      <Link href="/?screen=protocol" className={themeTokens.classes.buttonPrimary}>
        Go to Protocol to Freeze Version
      </Link>
    </div>
  );
}

export function RunScopeAndThinkingFields(props: {
  readonly thinkingLevel: RunThinkingLevel;
  readonly setThinkingLevel: (val: RunThinkingLevel) => void;
  readonly targetScope: RunTargetScopeUi;
  readonly setTargetScope: (val: RunTargetScopeUi) => void;
  readonly stage?: RunStageUi;
  readonly stage2PilotLabel?: string;
}): React.ReactElement {
  return (
    <div className="grid grid-cols-2 gap-3">
      <div>
        <label className="block text-xs font-medium mb-1" htmlFor="run-thinking-select">
          Thinking level
        </label>
        <select
          id="run-thinking-select"
          value={props.thinkingLevel}
          onChange={(e) => props.setThinkingLevel(e.target.value as RunThinkingLevel)}
          className={themeTokens.classes.input}
        >
          <option value="MINIMAL">Minimal</option>
          <option value="LOW">Low</option>
          <option value="MEDIUM">Medium</option>
          <option value="HIGH">High</option>
        </select>
      </div>
      <div>
        <label className="block text-xs font-medium mb-1" htmlFor="run-scope-select">
          Target scope
        </label>
        <select
          id="run-scope-select"
          value={props.targetScope}
          onChange={(e) => props.setTargetScope(e.target.value as RunTargetScopeUi)}
          className={themeTokens.classes.input}
        >
          <option value="ALL_UNSCREENED">All unscreened eligible records</option>
          {(!props.stage || props.stage === 'STAGE_2') && (
            <option value="STAGE2_PILOT_82">
              {props.stage2PilotLabel ?? 'Stage 2 pilot (82 reference records)'}
            </option>
          )}
          {(props.stage === 'STAGE_3' || props.stage === 'STAGE_4') && (
            <option value="STAGE3_4_PILOT">
              Stage 3 & 4 pilot sample
            </option>
          )}
          <option value="RANDOM_SAMPLE">Random sample of N unscreened records</option>
          <option value="REPEAT_SAMPLE">5% Repeat Run (screened records, non-overwriting)</option>
          <option value="ALL_CANONICAL">All eligible records for stage</option>
          <option value="NOT_ASSESSED_ONLY">Not-assessed records only</option>
          <option value="BENCHMARK_ONLY">Benchmark-tagged records only</option>
          <option value="CUSTOM_LIMIT">Custom record limit (N)</option>
        </select>
      </div>
    </div>
  );
}

export function RunExecutionFields(props: {
  readonly concurrency: string;
  readonly setConcurrency: (val: string) => void;
  readonly concurrencyError?: string | null;
  readonly minDelayMs: string;
  readonly setMinDelayMs: (val: string) => void;
  readonly budgetCapUsd: string;
  readonly setBudgetCapUsd: (val: string) => void;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium mb-1" htmlFor="run-concurrency">
            Concurrency
          </label>
          <input
            id="run-concurrency"
            type="number"
            min={1}
            max={10}
            value={props.concurrency}
            onChange={(e) => props.setConcurrency(e.target.value)}
            className={themeTokens.classes.input}
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1" htmlFor="run-delay-ms">
            Min delay (ms)
          </label>
          <input
            id="run-delay-ms"
            type="number"
            min={0}
            value={props.minDelayMs}
            onChange={(e) => props.setMinDelayMs(e.target.value)}
            className={themeTokens.classes.input}
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1" htmlFor="run-budget-usd">
            Budget cap ($)
          </label>
          <input
            id="run-budget-usd"
            type="number"
            step="0.01"
            min={0}
            value={props.budgetCapUsd}
            onChange={(e) => props.setBudgetCapUsd(e.target.value)}
            className={themeTokens.classes.input}
          />
        </div>
      </div>
      {props.concurrencyError && (
        <p className="text-xs text-rose-500">{props.concurrencyError}</p>
      )}
    </div>
  );
}
