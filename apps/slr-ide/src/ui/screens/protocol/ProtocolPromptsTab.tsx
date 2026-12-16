'use client';

import React, { useState } from 'react';
import type {
  ProtocolPrompts,
  ProtocolSchemas,
  StagePromptPair,
} from '@/domain/protocol/protocol-version';
import { themeTokens } from '@/ui/theme/tokens';
import { Badge } from '@/ui/components/Badge';
import { sha256Hex } from '@/domain/shared/sha256';
import { PromptEditorCard } from './PromptEditorCard';

export interface ProtocolPromptsTabProps {
  readonly isDraft: boolean;
  readonly prompts: ProtocolPrompts;
  readonly schemas: ProtocolSchemas;
  readonly renderedStage4SystemPrompt: string;
  readonly onChangeStagePrompt?: (
    stageKey: keyof ProtocolPrompts,
    updated: StagePromptPair
  ) => void;
}

const STAGE_OPTIONS: ReadonlyArray<{
  readonly key: keyof ProtocolPrompts;
  readonly label: string;
  readonly unitLabel: string;
}> = [
  {
    key: 'stage1',
    label: 'Stage 1 — Title & Abstract Screening (EC-1 to EC-3)',
    unitLabel: 'Unit: record (title + abstract)',
  },
  {
    key: 'stage2',
    label: 'Stage 2 — Full-Text Eligibility (EC-4 to EC-9)',
    unitLabel: 'Unit: full text report',
  },
  {
    key: 'stage3',
    label: 'Stage 3 — Methodological Quality Appraisal (QA-1 to QA-8)',
    unitLabel: 'Unit: included study',
  },
  {
    key: 'stage4',
    label: 'Stage 4 — Codebook-Driven Coding (18 fields)',
    unitLabel: 'Unit: included study',
  },
];

export function ProtocolPromptsTab({
  isDraft,
  prompts,
  schemas,
  renderedStage4SystemPrompt,
  onChangeStagePrompt,
}: ProtocolPromptsTabProps): React.ReactElement {
  const [selectedStage, setSelectedStage] =
    useState<keyof ProtocolPrompts>('stage1');
  const [systemPromptMsg, setSystemPromptMsg] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);
  const [userPromptMsg, setUserPromptMsg] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const currentPrompt = prompts[selectedStage];
  const currentSchema = schemas[selectedStage];
  const currentOption =
    STAGE_OPTIONS.find((o) => o.key === selectedStage) ?? STAGE_OPTIONS[0]!;

  const handleSystemFileUpload = (file: File): void => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawText = typeof reader.result === 'string' ? reader.result : '';
      const normalized = rawText.replace(/\r\n/g, '\n');
      const sha = sha256Hex(normalized);
      setSystemPromptMsg({
        type: 'success',
        text: `Loaded system prompt (${file.name}) — SHA-256: ${sha.slice(0, 16)}…`,
      });
      onChangeStagePrompt?.(selectedStage, {
        ...currentPrompt,
        systemPrompt: normalized,
      });
    };
    reader.readAsText(file);
  };

  const handleUserFileUpload = (file: File): void => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawText = typeof reader.result === 'string' ? reader.result : '';
      const normalized = rawText.replace(/\r\n/g, '\n');
      if (normalized.includes('{{paper_full_text}}')) {
        setUserPromptMsg({
          type: 'error',
          text: 'Prompt template retains {{paper_full_text}}. In M4.1, full text is attached as native PDF and {{paper_full_text}} is forbidden.',
        });
        return;
      }
      const sha = sha256Hex(normalized);
      setUserPromptMsg({
        type: 'success',
        text: `Loaded user prompt (${file.name}) — SHA-256: ${sha.slice(0, 16)}…`,
      });
      onChangeStagePrompt?.(selectedStage, {
        ...currentPrompt,
        userPrompt: normalized,
      });
    };
    reader.readAsText(file);
  };

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label="Stage prompt selector and model configuration"
        className={`${themeTokens.classes.surfaceCard} grid grid-cols-1 md:grid-cols-3 gap-4 items-end`}
      >
        <div>
          <label htmlFor="stage-prompt-select" className={themeTokens.classes.label}>
            Pipeline stage
          </label>
          <select
            id="stage-prompt-select"
            value={selectedStage}
            onChange={(e) =>
              setSelectedStage(e.target.value as keyof ProtocolPrompts)
            }
            className={themeTokens.classes.input}
          >
            {STAGE_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2 flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className={themeTokens.classes.label}>
              Run settings (from Settings → Stages)
            </span>
            <Badge variant="outline" className="text-xs">
              Read-only
            </Badge>
          </div>
          <div className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[var(--text-primary)]">
                {selectedStage === 'stage1' ? 'Stage 1' : selectedStage === 'stage4' ? 'Stage 4' : 'Stages 2–3'}
              </span>
              <span className="text-[var(--text-secondary)]">
                Configured in Project Settings
              </span>
            </div>
            <a
              href="#stages"
              onClick={(e) => {
                e.preventDefault();
                const btn = document.querySelector<HTMLButtonElement>(
                  '[data-testid="settings-trigger"], button[aria-label="Settings"]'
                );
                btn?.click();
              }}
              className="text-xs text-[var(--primary)] hover:underline font-medium"
            >
              Settings → Stages
            </a>
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-4">
        <PromptEditorCard
          id="stage-system-prompt"
          testId="stage-system-prompt"
          label={`System Instruction (${currentOption.label})`}
          unitLabel={currentOption.unitLabel}
          value={currentPrompt.systemPrompt}
          isDraft={isDraft}
          rows={14}
          badgeLabel="Immutable (docs/prompts_v2)"
          replaceButtonLabel="Replace system prompt from file"
          replaceInputTestId="replace-system-prompt-file-input"
          message={systemPromptMsg}
          onFileUpload={handleSystemFileUpload}
          onChange={(val) =>
            onChangeStagePrompt?.(selectedStage, {
              ...currentPrompt,
              systemPrompt: val,
            })
          }
        />

        <PromptEditorCard
          id="stage-user-prompt"
          testId="stage-user-prompt"
          label="User Prompt Template"
          value={currentPrompt.userPrompt}
          isDraft={isDraft}
          rows={5}
          replaceButtonLabel="Replace user prompt from file"
          replaceInputTestId="replace-user-prompt-file-input"
          message={userPromptMsg}
          onFileUpload={handleUserFileUpload}
          onChange={(val) => {
            if (val.includes('{{paper_full_text}}')) {
              setUserPromptMsg({
                type: 'error',
                text: 'Prompt template retains {{paper_full_text}}. In M4.1, full text is attached as native PDF and {{paper_full_text}} is forbidden.',
              });
            } else if (userPromptMsg?.type === 'error') {
              setUserPromptMsg(null);
            }
            onChangeStagePrompt?.(selectedStage, {
              ...currentPrompt,
              userPrompt: val,
            })
          }}
        />

        <div className={themeTokens.classes.surfaceCard}>
          <div className="flex items-center justify-between mb-2">
            <label
              htmlFor="stage-response-schema"
              className="text-sm font-semibold text-[var(--text-primary)]"
            >
              JSON Response Schema (responseSchema)
            </label>
            <span className="text-xs font-mono text-[var(--text-secondary)]">
              Strict structured output
            </span>
          </div>
          <pre
            id="stage-response-schema"
            data-identifier="true"
            tabIndex={0}
            role="region"
            aria-label="JSON Response Schema preview"
            className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] font-mono text-xs overflow-x-auto max-h-72"
          >
            {JSON.stringify(currentSchema, null, 2)}
          </pre>
        </div>

        {selectedStage === 'stage4' && (
          <div className={themeTokens.classes.surfaceCard}>
            <div className="flex items-center justify-between mb-2">
              <label
                htmlFor="stage4-rendered-system"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                Assembled Stage 4 System Prompt (with rendered codebook)
              </label>
              <span className="text-xs font-mono text-[var(--text-secondary)]">
                {renderedStage4SystemPrompt.length} chars
              </span>
            </div>
            <textarea
              id="stage4-rendered-system"
              rows={16}
              readOnly
              value={renderedStage4SystemPrompt}
              className={`${themeTokens.classes.input} font-mono text-xs leading-relaxed bg-[var(--bg-subtle)]`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
