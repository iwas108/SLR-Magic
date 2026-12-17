'use client';

import { useEffect, useMemo, useReducer, useRef } from 'react';
import type { ModelProfile } from '@slr-magic/contracts';
import { isLocalLlmProvider, isRealLlmProvider } from '@/domain/llm/model-profile-policy';
import type { BatchFallbackTier, LlmProviderName, RunKind, RunRecord, RunThinkingLevel, ServiceTier } from '@/domain/screening/types';
import type { NewRunDrawerProps } from './NewRunFormSections';
import {
  buildRunPayloadBase, computeInheritanceUiBanner, computeNextRunDefaults, computeRepeatSampleState,
  computeRunFormValidation, filterProtocolsForStage, isPaidCloudProvider, isRunFormDeparted, pickStageModelProfile,
  pickStageSettings, resolveBaselineStageSettings, resolveEffectiveMaxRecords,
  resolveInheritedStageAutoSwitch,
} from './newRunFormHelpers';
import { fetchNewRunBootstrapData } from './newRunFormApi';
import { createInitialNewRunFormState, newRunFormReducer, type NewRunFormState } from './newRunFormReducer';
import type { RunStageUi, RunTargetScopeUi, Stage1RunPreviewUiDto } from '@/ui/types';

export { resolveEffectiveMaxRecords };

export function useNewRunForm({
  projectId, open, initialStage, frozenProtocols, runs, preview, e2eMode, e2eProviders, onPreview, onStartRun,
}: Pick<NewRunDrawerProps, 'projectId' | 'open' | 'initialStage' | 'frozenProtocols' | 'runs' | 'preview' | 'e2eMode' | 'e2eProviders' | 'onPreview' | 'onStartRun'>) {
  const defaultProtocolId = frozenProtocols[0]?.id ?? '';
  const [state, dispatch] = useReducer(
    newRunFormReducer,
    { initialStage, defaultProtocolId },
    (init) => createInitialNewRunFormState(init.initialStage, init.defaultProtocolId)
  );
  const patch = (p: Partial<NewRunFormState>): void => dispatch({ type: 'PATCH', patch: p });

  const { protocols: availableProtocols, noOwnStage4: noOwnStage4Protocol } = useMemo(
    () => filterProtocolsForStage(frozenProtocols, state.stage),
    [frozenProtocols, state.stage]
  );

  const effectiveProtocolId = useMemo(() => {
    if (availableProtocols.some((p) => p.id === state.protocolVersionId)) return state.protocolVersionId;
    return availableProtocols[0]?.id ?? '';
  }, [availableProtocols, state.protocolVersionId]);

  const selectedProtocol = useMemo(
    () => availableProtocols.find((p) => p.id === effectiveProtocolId) ?? null,
    [availableProtocols, effectiveProtocolId]
  );

  const currentStageSettings = pickStageSettings(state.stageSettingsData, state.stage);
  const baselineSettings = useMemo(
    () => resolveBaselineStageSettings(selectedProtocol, state.stageSettingsData, state.stage),
    [selectedProtocol, state.stageSettingsData, state.stage]
  );

  const latestFormRef = useRef({ stage: state.stage, provider: state.provider, selectedProtocol, e2eProviders });
  latestFormRef.current = { stage: state.stage, provider: state.provider, selectedProtocol, e2eProviders };
  const latestConfirmedPreviewRef = useRef<Stage1RunPreviewUiDto | null>(null);

  const buildDefaultsPatch = (st: RunStageUi, prov: LlmProviderName, base: ReturnType<typeof resolveBaselineStageSettings>): Partial<NewRunFormState> => {
    const next = computeNextRunDefaults({ stage: st, provider: prov, base, e2eProviders: latestFormRef.current.e2eProviders });
    return {
      ...(next.modelId !== undefined ? { modelId: next.modelId } : {}),
      ...(next.serviceTier !== undefined ? { serviceTier: next.serviceTier } : {}),
      ...(next.thinkingLevel !== undefined ? { thinkingLevel: next.thinkingLevel } : {}),
      ...(next.temperature !== undefined ? { temperature: next.temperature } : {}),
      ...(next.maxOutputTokens !== undefined ? { maxOutputTokens: next.maxOutputTokens } : {}),
      stream: next.stream,
    };
  };

  const applyModelProfile = (chosen: ModelProfile, extraPatch: Partial<NewRunFormState> = {}): void => {
    latestFormRef.current = { ...latestFormRef.current, provider: chosen.provider };
    patch({
      ...extraPatch,
      provider: chosen.provider,
      modelId: chosen.modelId,
      modelProfileId: chosen.id,
      maxOutputTokens: String(chosen.maxOutputTokens),
      temperature: String(chosen.temperature),
      budgetCapUsd: isLocalLlmProvider(chosen.provider) ? '0' : '2.00',
    });
  };

  useEffect(() => {
    if (!open || !projectId) return;
    let active = true;
    void fetchNewRunBootstrapData(projectId)
      .then(({ stageSettings, modelProfiles, enabledStages }) => {
        if (!active) return;
        const nextPatch: Partial<NewRunFormState> = {};
        if (modelProfiles.length > 0) nextPatch.modelProfiles = modelProfiles;
        if (enabledStages) {
          nextPatch.enabledStages = enabledStages;
          const curStage = latestFormRef.current.stage;
          if ((curStage === 'STAGE_2' && !enabledStages.stage2) || (curStage === 'STAGE_3' && !enabledStages.stage3) || (curStage === 'STAGE_4' && !enabledStages.stage4)) {
            nextPatch.stage = 'STAGE_1';
          }
        }
        if (!stageSettings) {
          if (Object.keys(nextPatch).length > 0) patch(nextPatch);
          return;
        }
        nextPatch.stageSettingsData = stageSettings;
        const current = latestFormRef.current;
        const assignedProfile = pickStageModelProfile(stageSettings, current.stage);
        if (assignedProfile) { applyModelProfile(assignedProfile, nextPatch); return; }
        patch({
          ...nextPatch,
          ...buildDefaultsPatch(current.stage, current.provider, resolveBaselineStageSettings(current.selectedProtocol, stageSettings, current.stage)),
        });
      })
      .catch(() => {});
    return () => { active = false; };
  }, [open, projectId]);

  const { isInheritedStage, inheritedMessage, inheritedButtonReason } = useMemo(
    () => computeInheritanceUiBanner(state.stage, selectedProtocol),
    [state.stage, selectedProtocol]
  );

  useEffect(() => {
    if (!open || state.userPickedProtocol) return;
    const sw = resolveInheritedStageAutoSwitch(state.stage, effectiveProtocolId, frozenProtocols);
    if (sw.autoSwitchedMessage) {
      patch({ protocolVersionId: sw.targetProtocolId, autoSwitchedMessage: sw.autoSwitchedMessage });
    }
  }, [open, frozenProtocols, effectiveProtocolId, state.stage, state.userPickedProtocol]);

  const priorStage2PilotRun = useMemo(
    () => (runs ?? []).find((r: RunRecord) => r.stage === 'STAGE_2' && (r.runKind === 'PILOT' || Boolean(r.sampleId))) ?? null,
    [runs]
  );
  const stage2PilotOptionLabel = priorStage2PilotRun
    ? `Use persisted pilot sample from run ${priorStage2PilotRun.id.slice(-8)} (82 records)`
    : 'Stage 2 pilot (82 reference records)';

  const {
    candidatePrimaryRuns, defaultPrimaryRun, selectedPrimaryRun,
    primaryRecordCount, computedRepeatSampleSize, repeatSeedPlaceholder,
  } = useMemo(
    () => computeRepeatSampleState(runs, state.stage, effectiveProtocolId, state.primaryRunId),
    [runs, state.stage, effectiveProtocolId, state.primaryRunId]
  );

  useEffect(() => {
    if (defaultPrimaryRun && (!state.primaryRunId || !candidatePrimaryRuns.some((r: RunRecord) => r.id === state.primaryRunId))) {
      patch({ primaryRunId: defaultPrimaryRun.id });
    }
  }, [defaultPrimaryRun, state.primaryRunId, candidatePrimaryRuns]);

  const handleProtocolChange = (nextProtocolId: string): void => {
    const nextProto = availableProtocols.find((p) => p.id === nextProtocolId) ?? null;
    latestFormRef.current = { ...latestFormRef.current, selectedProtocol: nextProto };
    patch({
      userPickedProtocol: true,
      autoSwitchedMessage: null,
      protocolVersionId: nextProtocolId,
      ...buildDefaultsPatch(state.stage, state.provider, resolveBaselineStageSettings(nextProto, state.stageSettingsData, state.stage)),
    });
  };

  const handleStageChange = (nextStage: RunStageUi): void => {
    const sw = resolveInheritedStageAutoSwitch(nextStage, effectiveProtocolId, frozenProtocols);
    const targetProtoId = sw.autoSwitchedMessage ? sw.targetProtocolId : effectiveProtocolId;
    const targetProto = filterProtocolsForStage(frozenProtocols, nextStage).protocols.find((p) => p.id === targetProtoId) ?? null;
    latestFormRef.current = { ...latestFormRef.current, stage: nextStage, selectedProtocol: targetProto };
    const resetScope =
      (nextStage !== 'STAGE_2' && state.targetScope === 'STAGE2_PILOT_82') ||
      (nextStage !== 'STAGE_3' && nextStage !== 'STAGE_4' && state.targetScope === 'STAGE3_4_PILOT');
    patch({
      stage: nextStage,
      ...(sw.autoSwitchedMessage ? { protocolVersionId: targetProtoId } : {}),
      autoSwitchedMessage: sw.autoSwitchedMessage,
      ...(resetScope ? { targetScope: 'ALL_UNSCREENED' } : {}),
      ...buildDefaultsPatch(nextStage, latestFormRef.current.provider, resolveBaselineStageSettings(targetProto, state.stageSettingsData, nextStage)),
    });
  };

  useEffect(() => {
    if (!open || !initialStage) return;
    handleStageChange(initialStage);
  }, [open, initialStage]);

  const handleProviderChange = (next: LlmProviderName): void => {
    if (!isRealLlmProvider(next) && !e2eMode) return;
    latestFormRef.current = { ...latestFormRef.current, provider: next };
    patch({
      provider: next,
      modelProfileId: '',
      budgetCapUsd: isLocalLlmProvider(next) || !isRealLlmProvider(next) ? '0' : '2.00',
      ...buildDefaultsPatch(latestFormRef.current.stage, next, resolveBaselineStageSettings(latestFormRef.current.selectedProtocol, state.stageSettingsData, latestFormRef.current.stage)),
    });
  };

  const handleSelectModelProfile = (nextProfileId: string): void => {
    const chosen = state.modelProfiles.find((p) => p.id === nextProfileId);
    if (chosen) applyModelProfile(chosen);
    else patch({ modelProfileId: nextProfileId });
  };

  const handleTargetScopeChange = (nextScope: RunTargetScopeUi): void => {
    if (nextScope === 'REPEAT_SAMPLE') patch({ targetScope: nextScope, runKind: 'REPEAT_SAMPLE', sampleSeed: '' });
    else patch({ targetScope: nextScope, ...(state.runKind === 'REPEAT_SAMPLE' ? { runKind: 'PRODUCTION' } : {}) });
  };

  const handleRunKindChange = (nextKind: RunKind): void => {
    if (nextKind === 'REPEAT_SAMPLE' && state.targetScope !== 'REPEAT_SAMPLE') patch({ runKind: nextKind, targetScope: 'REPEAT_SAMPLE', sampleSeed: '' });
    else if (nextKind !== 'REPEAT_SAMPLE' && state.targetScope === 'REPEAT_SAMPLE') patch({ runKind: nextKind, targetScope: 'ALL_UNSCREENED' });
    else patch({ runKind: nextKind });
  };

  const isDeparted = isRunFormDeparted(state.provider, baselineSettings, state);
  const validation = computeRunFormValidation({
    provider: state.provider, temperature: state.temperature, maxOutputTokens: state.maxOutputTokens,
    targetScope: state.targetScope, maxRecords: state.maxRecords, sampleSeed: state.sampleSeed, concurrency: state.concurrency,
    isInheritedStage, noOwnStage4Protocol, hasBaselineSettings: Boolean(baselineSettings),
  });
  const effectiveMaxRecords = resolveEffectiveMaxRecords(state.targetScope, state.maxRecords, primaryRecordCount);
  const runPayloadBase = buildRunPayloadBase({
    stage: state.stage, protocolVersionId: effectiveProtocolId, provider: state.provider, modelId: state.modelId,
    modelProfileId: state.modelProfileId || undefined, thinkingLevel: state.thinkingLevel, serviceTier: state.serviceTier,
    batchFallbackTier: state.batchFallbackTier, temperature: validation.tempNum, maxOutputTokens: validation.maxTokensNum,
    stream: state.stream, targetScope: state.targetScope, maxRecords: effectiveMaxRecords, sampleSeed: state.sampleSeed,
    primaryRunId: state.primaryRunId, priorStage2PilotSampleId: priorStage2PilotRun?.sampleId, priorStage2PilotRunId: priorStage2PilotRun?.id,
  });

  const handlePreviewClick = async (): Promise<Stage1RunPreviewUiDto | null> => {
    if (!effectiveProtocolId || !validation.isFormValid || isInheritedStage) return null;
    return await onPreview(runPayloadBase);
  };

  const executeStartRun = async (): Promise<void> => {
    if (!effectiveProtocolId || !validation.isFormValid || isInheritedStage) return;
    const activePreview = latestConfirmedPreviewRef.current ?? preview;
    latestConfirmedPreviewRef.current = null;
    await onStartRun({
      ...runPayloadBase,
      runKind: state.runKind, concurrency: Number(state.concurrency), minDelayMs: Number(state.minDelayMs), budgetCapUsd: Number(state.budgetCapUsd),
      departureReason: isDeparted ? state.departureReason.trim() : undefined,
      confirmedEstimate: isPaidCloudProvider(state.provider) && activePreview?.confirmationHash
        ? { estimatedCostUsd: activePreview.estimatedCostUsd, confirmationHash: activePreview.confirmationHash }
        : undefined,
    });
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!effectiveProtocolId || !validation.isFormValid || isInheritedStage) return;
    if (isPaidCloudProvider(state.provider)) {
      const fresh = await handlePreviewClick();
      if (!fresh) return;
      latestConfirmedPreviewRef.current = fresh;
      patch({ confirmCostOpen: true });
      return;
    }
    await executeStartRun();
  };

  return {
    ...state,
    effectiveProtocolId, availableProtocols, noOwnStage4Protocol,
    setProtocolVersionId: handleProtocolChange,
    setRunKind: (v: RunKind) => patch({ runKind: v }),
    setModelId: (v: string) => patch({ modelId: v }),
    handleSelectModelProfile,
    setThinkingLevel: (v: RunThinkingLevel) => patch({ thinkingLevel: v }),
    setServiceTier: (v: ServiceTier) => {
      if (v === 'batch') {
        const curTokens = Number(state.maxOutputTokens);
        patch({
          serviceTier: 'batch',
          stream: false,
          ...(!Number.isNaN(curTokens) && curTokens > 32768 ? { maxOutputTokens: '32768' } : {}),
        });
      } else {
        patch({ serviceTier: v });
      }
    },
    setBatchFallbackTier: (v: BatchFallbackTier) => patch({ batchFallbackTier: v }),
    setTemperature: (v: string) => patch({ temperature: v }),
    setMaxOutputTokens: (v: string) => patch({ maxOutputTokens: v }),
    setStream: (v: boolean) => patch({ stream: v }),
    setTargetScope: (v: RunTargetScopeUi) => patch({ targetScope: v }),
    fromProtocolSnapshot: baselineSettings?.fromProtocolSnapshot ?? false,
    setMaxRecords: (v: string) => patch({ maxRecords: v }),
    setSampleSeed: (v: string) => patch({ sampleSeed: v }),
    setPrimaryRunId: (v: string) => patch({ primaryRunId: v }),
    candidatePrimaryRuns, selectedPrimaryRun, primaryRecordCount, computedRepeatSampleSize, repeatSeedPlaceholder,
    setConcurrency: (v: string) => patch({ concurrency: v }),
    setMinDelayMs: (v: string) => patch({ minDelayMs: v }),
    setBudgetCapUsd: (v: string) => patch({ budgetCapUsd: v }),
    setConfirmCostOpen: (v: boolean) => patch({ confirmCostOpen: v }),
    setDepartureReason: (v: string) => patch({ departureReason: v }),
    currentStageSettings, isDeparted,
    ...validation,
    isInheritedStage, inheritedMessage, inheritedButtonReason, priorStage2PilotRun, stage2PilotOptionLabel,
    handleStageChange, handleProviderChange, handleTargetScopeChange, handleRunKindChange, handlePreviewClick, executeStartRun, handleSubmit,
  };
}
