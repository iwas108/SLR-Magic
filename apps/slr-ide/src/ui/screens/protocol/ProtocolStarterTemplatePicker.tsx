'use client';

import React from 'react';
import {
  STARTER_TEMPLATE_SUMMARIES,
  type StarterTemplateId,
} from '@/domain/protocol/protocol-starter-templates';
import { themeTokens } from '@/ui/theme/tokens';

export interface ProtocolStarterTemplatePickerProps {
  readonly projectName: string;
  readonly busy: boolean;
  readonly isReadOnly: boolean;
  readonly onSelectTemplate: (templateId: StarterTemplateId) => void;
}

export function ProtocolStarterTemplatePicker({
  projectName,
  busy,
  isReadOnly,
  onSelectTemplate,
}: ProtocolStarterTemplatePickerProps): React.ReactElement {
  return (
    <div className={`${themeTokens.classes.surfaceCard} flex flex-col gap-4`}>
      <div>
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          Initialize Protocol for &ldquo;{projectName}&rdquo;
        </h2>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Choose a starter template to populate eligibility criteria, quality appraisal rubric, typed codebook, and Stage 1–4 prompts. Everything remains editable in draft mode.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {STARTER_TEMPLATE_SUMMARIES.map((tpl) => (
          <div
            key={tpl.id}
            data-testid={`starter-template-${tpl.id}`}
            className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 flex flex-col justify-between gap-3"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">{tpl.name}</span>
                <span className="px-1.5 py-0.5 rounded border border-[var(--border-default)] bg-[var(--bg-base)] text-xs text-[var(--text-secondary)]">
                  {tpl.category}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {tpl.description}
              </p>
            </div>
            <div className="space-y-2 pt-2 border-t border-[var(--border-default)]">
              <div className="text-xs font-mono text-[var(--text-secondary)]">
                {tpl.criteriaCount} EC · {tpl.qaCount} QA · {tpl.codebookFieldCount} fields
              </div>
              {!isReadOnly && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSelectTemplate(tpl.id)}
                  className={`${themeTokens.classes.buttonPrimary} w-full`}
                >
                  {busy ? 'Initializing...' : 'Use Starter Template'}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
