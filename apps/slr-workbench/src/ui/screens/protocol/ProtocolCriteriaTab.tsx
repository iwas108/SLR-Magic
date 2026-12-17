'use client';

import React from 'react';
import type {
  CriterionStage,
  EligibilityCriterion,
  ProtocolComponentHashes,
  ProtocolStageSettingsSnapshot,
  QaThresholds,
} from '@/domain/protocol/protocol-version';
import { themeTokens } from '@/ui/theme/tokens';
import { ProtocolQaRubricEditor } from './ProtocolQaRubricEditor';
import { ProtocolStageSettingsCard } from './ProtocolStageSettingsCard';

export interface ProtocolCriteriaTabProps {
  readonly isDraft: boolean;
  readonly stage3Enabled?: boolean;
  readonly changeNote: string;
  readonly qaThresholds: QaThresholds;
  readonly criteria: ReadonlyArray<EligibilityCriterion>;
  readonly componentHashes: ProtocolComponentHashes;
  readonly stageSettingsSnapshot?: ProtocolStageSettingsSnapshot | null;
  readonly stage3PromptText?: string;
  readonly onChangeNote: (note: string) => void;
  readonly onChangeQaThresholds: (next: QaThresholds) => void;
  readonly onChangeCriterion: (
    index: number,
    updated: EligibilityCriterion
  ) => void;
  readonly onAddCriterion?: () => void;
  readonly onRemoveCriterion?: (index: number) => void;
  readonly onChangeStage3Prompt?: (nextPrompt: string) => void;
}

export function ProtocolCriteriaTab({
  isDraft,
  stage3Enabled = true,
  changeNote,
  qaThresholds,
  criteria,
  componentHashes,
  stageSettingsSnapshot,
  stage3PromptText,
  onChangeNote,
  onChangeQaThresholds,
  onChangeCriterion,
  onAddCriterion,
  onRemoveCriterion,
  onChangeStage3Prompt,
}: ProtocolCriteriaTabProps): React.ReactElement {
  const hashEntries: ReadonlyArray<{ label: string; sha256: string }> = [
    { label: 'Overall protocol content', sha256: componentHashes.overallSha256 },
    { label: 'Eligibility criteria', sha256: componentHashes.criteriaSha256 },
    { label: 'Stage 4 codebook JSON', sha256: componentHashes.codebookSha256 },
    { label: 'Stage 4 rendered codebook block', sha256: componentHashes.renderedCodebookSha256 },
    { label: 'Stage 1 system prompt', sha256: componentHashes.stage1SystemSha256 },
    { label: 'Stage 1 responseSchema', sha256: componentHashes.stage1SchemaSha256 },
    { label: 'Stage 2 system prompt', sha256: componentHashes.stage2SystemSha256 },
    { label: 'Stage 2 responseSchema', sha256: componentHashes.stage2SchemaSha256 },
    { label: 'Stage 3 system prompt', sha256: componentHashes.stage3SystemSha256 },
    { label: 'Stage 3 responseSchema', sha256: componentHashes.stage3SchemaSha256 },
    { label: 'Stage 4 system prompt (rendered)', sha256: componentHashes.stage4SystemRenderedSha256 },
    { label: 'Stage 4 responseSchema', sha256: componentHashes.stage4SchemaSha256 },
    ...(componentHashes.stageSettingsSha256
      ? [{ label: 'Stage settings snapshot (Scheme 2)', sha256: componentHashes.stageSettingsSha256 }]
      : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label="Version metadata and quality appraisal thresholds"
        className={`${themeTokens.classes.surfaceCard} flex flex-col gap-4`}
      >
        <div className="w-full">
          <label htmlFor="protocol-change-note" className={themeTokens.classes.label}>
            Version change note
          </label>
          {isDraft ? (
            <input
              id="protocol-change-note"
              type="text"
              value={changeNote}
              onChange={(e) => onChangeNote(e.target.value)}
              className={`${themeTokens.classes.input} w-full min-w-[360px]`}
            />
          ) : (
            <p
              id="protocol-change-note"
              data-identifier="true"
              className="mt-1 text-sm text-[var(--text-primary)] font-medium"
            >
              {changeNote || 'Initial protocol seed from specification documents'}
            </p>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label htmlFor="qa-high-min" className={themeTokens.classes.label}>
            Stage 3 High quality band minimum (&gt;=)
          </label>
          {isDraft ? (
            <input
              id="qa-high-min"
              type="number"
              step="0.5"
              value={qaThresholds.highMin}
              onChange={(e) =>
                onChangeQaThresholds({
                  ...qaThresholds,
                  highMin: Number.parseFloat(e.target.value) || 0,
                })
              }
              className={themeTokens.classes.input}
            />
          ) : (
            <p
              id="qa-high-min"
              className="mt-1 text-sm text-[var(--text-primary)] font-medium font-mono"
            >
              {qaThresholds.highMin}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="qa-moderate-min" className={themeTokens.classes.label}>
            Stage 3 Moderate quality band minimum (&gt;=)
          </label>
          {isDraft ? (
            <input
              id="qa-moderate-min"
              type="number"
              step="0.5"
              value={qaThresholds.moderateMin}
              onChange={(e) =>
                onChangeQaThresholds({
                  ...qaThresholds,
                  moderateMin: Number.parseFloat(e.target.value) || 0,
                })
              }
              className={themeTokens.classes.input}
            />
          ) : (
            <p
              id="qa-moderate-min"
              className="mt-1 text-sm text-[var(--text-primary)] font-medium font-mono"
            >
              {qaThresholds.moderateMin}
            </p>
          )}
        </div>
        </div>
      </section>

      <section aria-labelledby="criteria-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="criteria-heading" className="text-base font-semibold">
              Eligibility Criteria ({criteria.length})
            </h2>
            <p className="text-sm text-[var(--text-secondary)] readable-measure">
              Primary exclusion reason is derived in evaluation order across Stage 1 (title/abstract) and Stage 2 (full text) criteria.
            </p>
          </div>
          {isDraft && onAddCriterion && (
            <button type="button" data-testid="add-criterion-btn" onClick={onAddCriterion} className={themeTokens.classes.buttonSecondary}>
              Add Criterion
            </button>
          )}
        </div>
        <div className="overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="py-2.5 px-4 w-24">Code</th>
                <th className="py-2.5 px-4 w-44">Stage</th>
                <th className="py-2.5 px-4 min-w-[280px] w-80">Criterion</th>
                <th className="py-2.5 px-4 min-w-[340px]">Exclude if...</th>
                {isDraft && onRemoveCriterion && <th className="py-2.5 px-4 w-20 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {criteria.map((c, idx) => (
                <tr key={`criterion-row-${idx}`}>
                  <td className="py-2.5 px-4 font-mono font-semibold align-top">
                    {isDraft ? (
                      <input type="text" aria-label={`Criterion ${idx + 1} code`} value={c.code} onChange={(e) => onChangeCriterion(idx, { ...c, code: e.target.value })} className={`${themeTokens.classes.input} font-mono`} />
                    ) : c.code}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-[var(--text-secondary)] align-top">
                    {isDraft ? (
                      <select aria-label={`${c.code} stage`} value={c.stage} onChange={(e) => onChangeCriterion(idx, { ...c, stage: e.target.value as CriterionStage })} className={themeTokens.classes.input}>
                        <option value="STAGE_1_TA">Stage 1 (T/A)</option>
                        <option value="STAGE_2_FT">Stage 2 (FT)</option>
                        <option value="STAGE_1_2_BOTH">Stage 1 &amp; 2</option>
                      </select>
                    ) : (
                      c.stage === 'STAGE_1_2_BOTH' ? 'Stage 1 & 2 (T/A, FT)' : c.stage === 'STAGE_1_TA' ? 'Stage 1 (T/A)' : 'Stage 2 (FT)'
                    )}
                  </td>
                  <td className="py-2.5 px-4 align-top">
                    {isDraft ? (
                      <input type="text" aria-label={`${c.code} title`} value={c.title} onChange={(e) => onChangeCriterion(idx, { ...c, title: e.target.value })} className={themeTokens.classes.input} />
                    ) : (
                      <span className="font-medium">{c.title}</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 align-top">
                    {isDraft ? (
                      <textarea rows={2} aria-label={`${c.code} exclusion definition`} value={c.excludeIf} onChange={(e) => onChangeCriterion(idx, { ...c, excludeIf: e.target.value })} className={themeTokens.classes.input} />
                    ) : (
                      <span className="readable-measure block text-[var(--text-secondary)]">{c.excludeIf}</span>
                    )}
                  </td>
                  {isDraft && onRemoveCriterion && (
                    <td className="py-2.5 px-4 text-right align-top">
                      <button type="button" disabled={criteria.length <= 1} onClick={() => onRemoveCriterion(idx)} className="px-2 py-1 rounded border border-[var(--status-error-border)] text-xs text-[var(--status-error-text)] disabled:opacity-40">
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ProtocolQaRubricEditor
        isDraft={isDraft}
        stage3Enabled={stage3Enabled}
        qaThresholds={qaThresholds}
        stage3PromptText={stage3PromptText}
        onChangeStage3Prompt={onChangeStage3Prompt}
      />

      <section aria-labelledby="hashes-heading" className="flex flex-col gap-3">
        <h2 id="hashes-heading" className="text-base font-semibold">
          Component SHA-256 Digests
        </h2>
        <div className="overflow-x-auto border border-[var(--border-default)] rounded bg-[var(--bg-surface)]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="py-2 px-4">Protocol component</th>
                <th className="py-2 px-4">SHA-256 digest</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {hashEntries.map((entry) => (
                <tr key={entry.label}>
                  <td className="py-2 px-4 font-medium">{entry.label}</td>
                  <td className="py-2 px-4 font-mono text-xs text-[var(--text-secondary)]">
                    {entry.sha256}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ProtocolStageSettingsCard stageSettingsSnapshot={stageSettingsSnapshot} />
    </div>
  );
}
