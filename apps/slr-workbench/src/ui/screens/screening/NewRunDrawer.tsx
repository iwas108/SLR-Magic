'use client';

import React from 'react';
import { Drawer } from '@/ui/primitives/Drawer';
import { NewRunConfirmDialog } from './NewRunConfirmDialog';
import {
  formatStageNumber,
  FrozenProtocolNotice,
  GeminiConfigFields,
  NewRunDrawerProps,
  NewRunProviderFields,
  RunExecutionFields,
  RunScopeAndThinkingFields,
} from './NewRunFormSections';
import { themeTokens } from '@/ui/theme/tokens';
import { NewRunPreviewCard } from './NewRunPreviewCard';
import { DepartureReasonField } from './DepartureReasonField';
import { NewRunRepeatSampleFields } from './NewRunRepeatSampleFields';
import type { RunStageUi } from '@/ui/types';
import { getProviderVaultMissingReason } from './newRunFormHelpers';
import { useNewRunForm } from './useNewRunForm';

export function NewRunDrawer(props: NewRunDrawerProps): React.ReactElement {
  const { open, onClose, frozenProtocols, pricing, preview, busy } = props;
  const form = useNewRunForm(props);
  const stageLabel = formatStageNumber(form.stage);
  const providerKeyMissingReason = getProviderVaultMissingReason({
    provider: form.provider,
    workerOnline: props.workerOnline,
    workerHasKey: props.workerHasKey,
    workerVaultUnlocked: props.workerVaultUnlocked,
    vaultSecrets: props.vaultSecrets,
  });

  return (
    <Drawer open={open} title={`New ${stageLabel} Screening Run`} onClose={onClose}>
      {frozenProtocols.length === 0 ? (
        <FrozenProtocolNotice />
      ) : (
        <form onSubmit={(e) => void form.handleSubmit(e)} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1" htmlFor="run-stage-select">Screening stage</label>
            <select id="run-stage-select" value={form.stage} onChange={(e) => form.handleStageChange(e.target.value as RunStageUi)} className={themeTokens.classes.input}>
              <option value="STAGE_1">Stage 1 (Title / Abstract)</option>
              <option value="STAGE_2" disabled={!form.enabledStages.stage2}>Stage 2 (Full text){!form.enabledStages.stage2 ? ' (Disabled in Workflow)' : ''}</option>
              <option value="STAGE_3" disabled={!form.enabledStages.stage3}>Stage 3 (Quality appraisal){!form.enabledStages.stage3 ? ' (Disabled in Workflow)' : ''}</option>
              <option value="STAGE_4" disabled={!form.enabledStages.stage4}>Stage 4 (Data extraction / coding){!form.enabledStages.stage4 ? ' (Disabled in Workflow)' : ''}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1" htmlFor="run-protocol-select">Frozen protocol version</label>
            <select id="run-protocol-select" value={form.effectiveProtocolId} onChange={(e) => form.setProtocolVersionId(e.target.value)} disabled={form.noOwnStage4Protocol} className={themeTokens.classes.input}>
              {form.availableProtocols.length === 0 ? (
                <option value="">No frozen protocol with own Stage 4</option>
              ) : (
                form.availableProtocols.map((p) => (
                  <option key={p.id} value={p.id}>v{p.semver} (Frozen — {p.contentSha256.slice(0, 8)})</option>
                ))
              )}
            </select>
            {form.noOwnStage4Protocol && (
              <div data-testid="no-own-stage4-protocol-notice" className="mt-1.5 p-2 rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-xs text-[var(--status-warning-text)]">
                No frozen protocol version has its own Stage 4 definition yet. Freeze a new version after updating Stage 4 settings or codebook first.
              </div>
            )}
          </div>

          {form.autoSwitchedMessage && (
            <div data-testid="protocol-auto-switched-notice" className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
              {form.autoSwitchedMessage}
            </div>
          )}

          {form.inheritedMessage && (
            <div className="p-3 rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/10 text-xs text-[var(--status-warning-text)]">
              {form.inheritedMessage}
            </div>
          )}

          <NewRunProviderFields
            runKind={form.runKind} onRunKindChange={form.handleRunKindChange}
            provider={form.provider} onProviderChange={form.handleProviderChange}
            hasStageSettings={Boolean(form.currentStageSettings)}
            e2eMode={props.e2eMode} e2eProviders={props.e2eProviders}
            modelProfiles={form.modelProfiles} modelProfileId={form.modelProfileId}
            onSelectModelProfile={form.handleSelectModelProfile}
          />

          {form.provider === 'GEMINI' && !form.currentStageSettings && (
            <div className="p-3 rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/10 text-xs text-[var(--status-warning-text)]">
              Store stage settings first in Settings → Stages before starting a Gemini run.
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1" htmlFor="run-model-input">Model ID</label>
            {form.provider !== 'GEMINI' ? (
              <input id="run-model-input" type="text" value={form.modelId} onChange={(e) => form.setModelId(e.target.value)} className={themeTokens.classes.input} />
            ) : (
              <select id="run-model-input" value={form.modelId} onChange={(e) => form.setModelId(e.target.value)} className={themeTokens.classes.input}>
                {Array.from(
                  new Set([
                    ...(form.modelId ? [form.modelId] : []),
                    ...pricing.map((p) => p.modelId),
                  ])
                ).map((mId) => (
                  <option key={mId} value={mId}>{mId}</option>
                ))}
              </select>
            )}
          </div>

          <RunScopeAndThinkingFields
            thinkingLevel={form.thinkingLevel} setThinkingLevel={form.setThinkingLevel}
            targetScope={form.targetScope} setTargetScope={form.handleTargetScopeChange}
            stage={form.stage} stage2PilotLabel={form.stage2PilotOptionLabel}
          />

          {form.provider === 'GEMINI' ? (
            <GeminiConfigFields
              stage={form.stage}
              serviceTier={form.serviceTier} setServiceTier={form.setServiceTier}
              batchFallbackTier={form.batchFallbackTier} setBatchFallbackTier={form.setBatchFallbackTier}
              temperature={form.temperature} setTemperature={form.setTemperature}
              maxOutputTokens={form.maxOutputTokens} setMaxOutputTokens={form.setMaxOutputTokens}
              stream={form.stream} setStream={form.setStream}
              fromProtocolSnapshot={form.fromProtocolSnapshot}
              stageSettingsVersion={form.currentStageSettings?.version}
              tempError={form.tempError} maxTokensError={form.maxTokensError}
            />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1" htmlFor="run-temp-input">Temperature</label>
                <input
                  id="run-temp-input" type="number" step="0.1" min={0} max={2}
                  value={form.temperature} onChange={(e) => form.setTemperature(e.target.value)}
                  className={themeTokens.classes.input}
                />
                {form.tempError && <span className="text-xs text-[var(--status-error-text)] block mt-0.5">{form.tempError}</span>}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" htmlFor="run-max-tokens">Max output tokens</label>
                <input
                  id="run-max-tokens" type="number" step="128" min={128}
                  value={form.maxOutputTokens} onChange={(e) => form.setMaxOutputTokens(e.target.value)}
                  className={themeTokens.classes.input}
                />
                {form.maxTokensError && <span className="text-xs text-[var(--status-error-text)] block mt-0.5">{form.maxTokensError}</span>}
              </div>
            </div>
          )}

          {form.isDeparted && <DepartureReasonField value={form.departureReason} onChange={form.setDepartureReason} />}

          <NewRunRepeatSampleFields
            targetScope={form.targetScope}
            primaryRunId={form.primaryRunId} setPrimaryRunId={form.setPrimaryRunId}
            candidatePrimaryRuns={form.candidatePrimaryRuns} selectedPrimaryRun={form.selectedPrimaryRun ?? null}
            computedRepeatSampleSize={form.computedRepeatSampleSize} primaryRecordCount={form.primaryRecordCount}
            repeatSeedPlaceholder={form.repeatSeedPlaceholder} sampleSeed={form.sampleSeed}
            setSampleSeed={form.setSampleSeed} sampleSeedError={form.sampleSeedError}
            maxRecords={form.maxRecords} setMaxRecords={form.setMaxRecords} maxRecordsError={form.maxRecordsError}
          />

          <RunExecutionFields
            concurrency={form.concurrency} setConcurrency={form.setConcurrency} concurrencyError={form.concurrencyError}
            minDelayMs={form.minDelayMs} setMinDelayMs={form.setMinDelayMs}
            budgetCapUsd={form.budgetCapUsd} setBudgetCapUsd={form.setBudgetCapUsd}
          />

          <NewRunPreviewCard
            projectId={props.projectId} preview={preview} busy={busy} stage={form.stage}
            provider={form.provider} modelId={form.modelId} serviceTier={form.serviceTier}
            thinkingLevel={form.thinkingLevel} temperature={form.temperature}
            maxOutputTokens={form.maxOutputTokens} stream={form.stream} budgetCapUsd={form.budgetCapUsd}
            workerOnline={props.workerOnline} workerHasKey={props.workerHasKey}
            workerVaultUnlocked={props.workerVaultUnlocked} vaultSecrets={props.vaultSecrets}
            isInheritedStage={form.isInheritedStage} inheritedReason={form.inheritedButtonReason}
            onEstimate={() => void form.handlePreviewClick()}
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            {providerKeyMissingReason && (
              <span data-testid="start-locked-key-reason" className="text-xs text-[var(--status-warning-text)] mr-auto">
                {providerKeyMissingReason}
              </span>
            )}
            <button type="button" onClick={onClose} className={themeTokens.classes.buttonSecondary}>Cancel</button>
            <button
              type="submit"
              disabled={
                busy || !form.isFormValid || form.isInheritedStage ||
                (form.isDeparted && !form.departureReason.trim()) ||
                Boolean(providerKeyMissingReason) ||
                (form.provider === 'GEMINI' && !form.currentStageSettings)
              }
              className={themeTokens.classes.buttonPrimary}
            >
              {busy ? 'Starting Run...' : `Start ${stageLabel} Run`}
            </button>
          </div>
        </form>
      )}

      <NewRunConfirmDialog
        open={form.confirmCostOpen} provider={form.provider} modelId={form.modelId} serviceTier={form.serviceTier}
        thinkingLevel={form.thinkingLevel} temperature={form.temperature}
        maxOutputTokens={form.maxOutputTokens} stream={form.stream} targetScope={form.targetScope}
        maxRecords={form.maxRecords} budgetCapUsd={form.budgetCapUsd} preview={preview}
        onConfirm={() => { form.setConfirmCostOpen(false); void form.executeStartRun(); }}
        onCancel={() => form.setConfirmCostOpen(false)}
      />
    </Drawer>
  );
}
