'use client';

import React from 'react';
import type { ModelProfile } from '@slr-magic/contracts';
import { formatProviderDisplayLabel } from '@/domain/llm/model-profile-policy';
import type { LlmProviderName } from '@/domain/screening/types';
import { themeTokens } from '@/ui/theme/tokens';
import type { E2eProviderOptionUi } from './NewRunFormSections';

export function NewRunProviderFields(props: {
  readonly runKind: string;
  readonly onRunKindChange: (val: 'PILOT' | 'PRODUCTION' | 'REPEAT_SAMPLE') => void;
  readonly provider: LlmProviderName;
  readonly onProviderChange: (val: LlmProviderName) => void;
  readonly hasStageSettings: boolean;
  readonly e2eMode?: boolean;
  readonly e2eProviders?: ReadonlyArray<E2eProviderOptionUi>;
  readonly modelProfiles: ReadonlyArray<ModelProfile>;
  readonly modelProfileId: string;
  readonly onSelectModelProfile: (id: string) => void;
}): React.ReactElement {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium mb-1" htmlFor="run-kind-select">Run kind</label>
          <select id="run-kind-select" value={props.runKind} onChange={(e) => props.onRunKindChange(e.target.value as 'PILOT' | 'PRODUCTION' | 'REPEAT_SAMPLE')} className={themeTokens.classes.input}>
            <option value="PILOT">Pilot</option>
            <option value="PRODUCTION">Production</option>
            <option value="REPEAT_SAMPLE">Repeat sample</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1" htmlFor="run-provider-select">Screening provider</label>
          <select id="run-provider-select" aria-label="Screening provider" value={props.provider} onChange={(e) => props.onProviderChange(e.target.value as LlmProviderName)} className={themeTokens.classes.input}>
            {props.e2eMode && (props.e2eProviders ?? []).map((ep) => (
              <option key={ep.id} value={ep.id}>{ep.label}</option>
            ))}
            <option value="OLLAMA">Ollama (Local)</option>
            <option value="LOCAL_OPENAI">OpenAI-Compatible (Local / Custom)</option>
            <option value="OPENAI">OpenAI</option>
            <option value="ANTHROPIC">Anthropic</option>
            <option value="OPENROUTER">OpenRouter</option>
            <option value="GEMINI" disabled={!props.hasStageSettings}>
              {props.hasStageSettings ? 'Google Gemini' : 'Google Gemini (Store stage settings first)'}
            </option>
          </select>
        </div>
      </div>
      {props.modelProfiles.length > 0 && (
        <div>
          <label className="block text-xs font-medium mb-1" htmlFor="run-model-profile-select">Configured model profile (optional)</label>
          <select id="run-model-profile-select" value={props.modelProfileId} onChange={(e) => props.onSelectModelProfile(e.target.value)} className={themeTokens.classes.input}>
            <option value="">Manual provider &amp; model selection</option>
            {props.modelProfiles.map((mp) => (
              <option key={mp.id} value={mp.id}>
                {mp.label} — {formatProviderDisplayLabel(mp.provider, mp.localFlavor)} ({mp.modelId})
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  );
}
