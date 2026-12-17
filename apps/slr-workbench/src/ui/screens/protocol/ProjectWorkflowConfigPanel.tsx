'use client';

import React, { useEffect, useState } from 'react';
import {
  DEFAULT_WORKFLOW_CONFIG,
  getReviewTypeStagePreset,
  type ProjectWorkflowConfig,
  type ResearchQuestionItem,
  type ReviewType,
} from '@/domain/project/workflow-config';
import { themeTokens } from '@/ui/theme/tokens';

const REVIEW_TYPES: ReadonlyArray<{ readonly value: ReviewType; readonly label: string; readonly hint: string }> = [
  { value: 'SYSTEMATIC_REVIEW', label: 'Systematic review', hint: 'All 4 stages active including Stage 3 Quality Appraisal' },
  { value: 'SCOPING_REVIEW', label: 'Scoping review', hint: 'Stage 3 Quality Appraisal disabled by default' },
  { value: 'RAPID_REVIEW', label: 'Rapid review', hint: 'Streamlined screening & extraction (Stage 3 off by default)' },
  { value: 'MAPPING_STUDY', label: 'Mapping study', hint: 'Classification & taxonomy focus (Stage 3 off by default)' },
];

export interface ProjectWorkflowConfigPanelProps {
  readonly projectId: string;
  readonly isReadOnly?: boolean;
  readonly onConfigSaved?: (next: ProjectWorkflowConfig) => void;
}

export function ProjectWorkflowConfigPanel({
  projectId,
  isReadOnly = false,
  onConfigSaved,
}: ProjectWorkflowConfigPanelProps): React.ReactElement {
  const [config, setConfig] = useState<ProjectWorkflowConfig>(DEFAULT_WORKFLOW_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetch(`/api/projects/${encodeURIComponent(projectId)}/config`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { config?: ProjectWorkflowConfig } | null) => {
        if (active && data?.config) {
          setConfig(data.config);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [projectId]);

  const handleReviewTypeChange = (nextType: ReviewType): void => {
    setConfig((prev) => ({
      ...prev,
      reviewType: nextType,
      enabledStages: getReviewTypeStagePreset(nextType),
    }));
  };

  const handleAddRq = (): void => {
    const nextNum = config.researchQuestions.length + 1;
    setConfig((prev) => ({
      ...prev,
      researchQuestions: [...prev.researchQuestions, { id: `RQ${nextNum}`, text: '' }],
    }));
  };

  const handleUpdateRq = (idx: number, patch: Partial<ResearchQuestionItem>): void => {
    setConfig((prev) => ({
      ...prev,
      researchQuestions: prev.researchQuestions.map((rq, i) => (i === idx ? { ...rq, ...patch } : rq)),
    }));
  };

  const handleRemoveRq = (idx: number): void => {
    setConfig((prev) => ({
      ...prev,
      researchQuestions: prev.researchQuestions.filter((_, i) => i !== idx),
    }));
  };

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/config`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      const data = (await res.json()) as { ok?: boolean; config?: ProjectWorkflowConfig; error?: string };
      if (!res.ok || !data.config) {
        setError(data.error ?? 'Failed to save workflow configuration.');
        return;
      }
      setConfig(data.config);
      setMessage('Project workflow configuration saved.');
      onConfigSaved?.(data.config);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Network error saving workflow configuration.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="p-4 text-xs text-[var(--text-secondary)]">Loading project workflow configuration...</div>;
  }

  return (
    <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-5 text-xs">
      <div className={`${themeTokens.classes.surfaceCard} space-y-4`}>
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Workflow &amp; Stage Configuration</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Customize review methodology, active pipeline stages, domain context, and research questions for this project.
          </p>
        </div>

        {error && (
          <div role="alert" className="rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-2.5 text-[var(--status-error-text)]">
            {error}
          </div>
        )}
        {message && (
          <div role="status" className="rounded border border-[var(--status-include-border)] bg-[var(--status-include-bg)]/20 p-2.5 text-[var(--status-include-fg)]">
            {message}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="wf-review-type" className={themeTokens.classes.label}>Review Methodology</label>
            <select
              id="wf-review-type"
              value={config.reviewType}
              onChange={(e) => handleReviewTypeChange(e.target.value as ReviewType)}
              className={themeTokens.classes.input}
            >
              {REVIEW_TYPES.map((rt) => (
                <option key={rt.value} value={rt.value}>{rt.label}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {REVIEW_TYPES.find((r) => r.value === config.reviewType)?.hint}
            </p>
          </div>
          <div>
            <label htmlFor="wf-domain-context" className={themeTokens.classes.label}>Research Domain Context</label>
            <input
              id="wf-domain-context"
              type="text"
              value={config.domainContext}
              onChange={(e) => setConfig((prev) => ({ ...prev, domainContext: e.target.value }))}
              className={themeTokens.classes.input}
              placeholder="e.g. Clinical Oncology, Software Engineering, Education Policy"
            />
          </div>
        </div>

        <div className="space-y-2 border-t border-[var(--border-default)] pt-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Active Pipeline Stages</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 opacity-80">
              <input type="checkbox" checked={true} disabled />
              <span>Stage 1: Title &amp; Abstract Screening (Required)</span>
            </label>
            <label className="flex items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 cursor-pointer">
              <input
                type="checkbox"
                data-testid="toggle-stage-2"
                checked={config.enabledStages.stage2}
                onChange={(e) => setConfig((p) => ({ ...p, enabledStages: { ...p.enabledStages, stage2: e.target.checked } }))}
              />
              <span>Stage 2: Full-Text Eligibility</span>
            </label>
            <label className="flex items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 cursor-pointer">
              <input
                type="checkbox"
                data-testid="toggle-stage-3"
                checked={config.enabledStages.stage3}
                onChange={(e) => setConfig((p) => ({ ...p, enabledStages: { ...p.enabledStages, stage3: e.target.checked } }))}
              />
              <span>Stage 3: Quality Appraisal (QA Rubric)</span>
            </label>
            <label className="flex items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 cursor-pointer">
              <input
                type="checkbox"
                data-testid="toggle-stage-4"
                disabled={isReadOnly}
                checked={config.enabledStages.stage4}
                onChange={(e) => setConfig((p) => ({ ...p, enabledStages: { ...p.enabledStages, stage4: e.target.checked } }))}
              />
              <span>Stage 4: Structured Extraction &amp; Coding</span>
            </label>
            <label className="flex items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 cursor-pointer">
              <input
                type="checkbox"
                data-testid="toggle-stage-snowballing"
                disabled={isReadOnly}
                checked={config.enabledStages.snowballing !== false}
                onChange={(e) => setConfig((p) => ({ ...p, enabledStages: { ...p.enabledStages, snowballing: e.target.checked } }))}
              />
              <span>Snowballing: Backward &amp; Forward Citation Chasing</span>
            </label>
          </div>
        </div>

        <div className="space-y-2.5 border-t border-[var(--border-default)] pt-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Research Questions</h3>
            <button type="button" onClick={handleAddRq} className={themeTokens.classes.buttonSecondary}>
              Add Research Question
            </button>
          </div>
          {config.researchQuestions.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No research questions added yet.</p>
          ) : (
            <div className="space-y-2">
              {config.researchQuestions.map((rq, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label={`Research question ${idx + 1} ID`}
                    value={rq.id}
                    onChange={(e) => handleUpdateRq(idx, { id: e.target.value })}
                    className={`${themeTokens.classes.input} w-24 font-mono`}
                  />
                  <input
                    type="text"
                    aria-label={`Research question ${idx + 1} text`}
                    value={rq.text}
                    onChange={(e) => handleUpdateRq(idx, { text: e.target.value })}
                    placeholder="Enter research question..."
                    className={themeTokens.classes.input}
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveRq(idx)}
                    className="px-2 py-1 rounded border border-[var(--status-error-border)] text-[var(--status-error-text)] hover:bg-[var(--status-error-bg)]"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {!isReadOnly && (
          <div className="flex justify-end pt-2">
            <button type="submit" disabled={saving} data-testid="save-workflow-config-btn" className={themeTokens.classes.buttonPrimary}>
              {saving ? 'Saving...' : 'Save Workflow Configuration'}
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
