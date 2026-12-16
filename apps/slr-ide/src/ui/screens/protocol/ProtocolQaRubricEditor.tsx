'use client';

import React from 'react';
import {
  parseQaRubricFromStage3Prompt,
  renderQaRubricIntoStage3Prompt,
  type QaRubricItem,
} from '@/domain/protocol/qa-rubric-policy';
import type { QaThresholds } from '@/domain/protocol/protocol-version';
import { themeTokens } from '@/ui/theme/tokens';

export interface ProtocolQaRubricEditorProps {
  readonly isDraft: boolean;
  readonly stage3Enabled?: boolean;
  readonly qaThresholds: QaThresholds;
  readonly stage3PromptText?: string;
  readonly onChangeStage3Prompt?: (nextPrompt: string) => void;
}

export function ProtocolQaRubricEditor({
  isDraft,
  stage3Enabled = true,
  qaThresholds,
  stage3PromptText = '',
  onChangeStage3Prompt,
}: ProtocolQaRubricEditorProps): React.ReactElement | null {
  const qaItems = parseQaRubricFromStage3Prompt(stage3PromptText);
  if (!isDraft && qaItems.length === 0) return null;

  const commitItems = (nextItems: QaRubricItem[]): void => {
    if (!onChangeStage3Prompt) return;
    onChangeStage3Prompt(renderQaRubricIntoStage3Prompt(stage3PromptText, nextItems));
  };

  const handleAddItem = (): void => {
    const nextNum = qaItems.length + 1;
    commitItems([
      ...qaItems,
      {
        code: `QA-${nextNum}`,
        title: `Quality criterion ${nextNum}`,
        rubric: '1.0 if fully met; 0.5 if partially met; 0.0 if unmet or not reported.',
      },
    ]);
  };

  const handleUpdate = (idx: number, patch: Partial<QaRubricItem>): void => {
    commitItems(qaItems.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleRemove = (idx: number): void => {
    commitItems(qaItems.filter((_, i) => i !== idx));
  };

  return (
    <section aria-labelledby="qa-items-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="qa-items-heading" className="text-base font-semibold">
            Quality Appraisal Rubric ({qaItems.length} items)
          </h2>
          <p className="text-sm text-[var(--text-secondary)] readable-measure">
            Methodological appraisal checklist scored at Stage 3 (1.0 fully met, 0.5 partially met, 0.0 unmet).
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="p-1 px-2 rounded bg-[var(--bg-subtle)] border border-[var(--border-default)]">
            High &ge; {qaThresholds.highMin}
          </span>
          <span className="p-1 px-2 rounded bg-[var(--bg-subtle)] border border-[var(--border-default)]">
            Moderate &ge; {qaThresholds.moderateMin}
          </span>
          {isDraft && onChangeStage3Prompt && (
            <button type="button" onClick={handleAddItem} className={themeTokens.classes.buttonSecondary}>
              Add QA Item
            </button>
          )}
        </div>
      </div>

      {!stage3Enabled && (
        <div
          data-testid="stage3-disabled-banner"
          className="rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/20 p-3 text-xs text-[var(--status-warning-text)]"
        >
          Stage 3 Quality Appraisal is currently disabled in Workflow &amp; Stages. Enable Stage 3 if you intend to run quality scoring.
        </div>
      )}

      {qaItems.length > 0 && (
        <div className="overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="py-2.5 px-4 w-28">Item</th>
                <th className="py-2.5 px-4 w-64">Criterion / Focus</th>
                <th className="py-2.5 px-4">Evaluation Rubric</th>
                {isDraft && onChangeStage3Prompt && <th className="py-2.5 px-4 w-24 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {qaItems.map((qa, idx) => (
                <tr key={`${qa.code}-${idx}`}>
                  <td className="py-2.5 px-4 font-mono font-semibold align-top">
                    {isDraft && onChangeStage3Prompt ? (
                      <input
                        type="text"
                        aria-label={`QA item ${idx + 1} code`}
                        value={qa.code}
                        onChange={(e) => handleUpdate(idx, { code: e.target.value })}
                        className={`${themeTokens.classes.input} font-mono`}
                      />
                    ) : (
                      qa.code
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-medium align-top">
                    {isDraft && onChangeStage3Prompt ? (
                      <input
                        type="text"
                        aria-label={`${qa.code} title`}
                        value={qa.title}
                        onChange={(e) => handleUpdate(idx, { title: e.target.value })}
                        className={themeTokens.classes.input}
                      />
                    ) : (
                      qa.title
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-[var(--text-secondary)] align-top leading-relaxed whitespace-pre-wrap">
                    {isDraft && onChangeStage3Prompt ? (
                      <textarea
                        rows={2}
                        aria-label={`${qa.code} rubric`}
                        value={qa.rubric}
                        onChange={(e) => handleUpdate(idx, { rubric: e.target.value })}
                        className={themeTokens.classes.input}
                      />
                    ) : (
                      qa.rubric
                    )}
                  </td>
                  {isDraft && onChangeStage3Prompt && (
                    <td className="py-2.5 px-4 text-right align-top">
                      <button
                        type="button"
                        disabled={qaItems.length <= 1}
                        onClick={() => handleRemove(idx)}
                        className="px-2 py-1 rounded border border-[var(--status-error-border)] text-xs text-[var(--status-error-text)] disabled:opacity-40"
                      >
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
