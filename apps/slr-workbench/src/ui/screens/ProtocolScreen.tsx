'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { renderCodebookPromptBlock, renderStage4SystemPrompt } from '@/domain/protocol/codebook-renderer';
import { AppShell } from '@/ui/shell/AppShell';
import {
  getWorkbenchSearchParams, syncWorkbenchSearchParams, useWorkbenchMode, WorkbenchLink,
} from '@/ui/lib/workbench-mode';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { Badge } from '@/ui/components/Badge';
import { Tabs } from '@/ui/primitives/Tabs';
import { themeTokens } from '@/ui/theme/tokens';
import { useProtocolWorkbench } from './protocol/useProtocolWorkbench';
import { ProtocolVersionBar } from './protocol/ProtocolVersionBar';
import { ProtocolCriteriaTab } from './protocol/ProtocolCriteriaTab';
import { ProjectWorkflowConfigPanel } from './protocol/ProjectWorkflowConfigPanel';
import { ProtocolPromptsTab } from './protocol/ProtocolPromptsTab';
import { ProtocolCodebookTab } from './protocol/ProtocolCodebookTab';
import { ProtocolDiffExportTab } from './protocol/ProtocolDiffExportTab';
import { ProtocolStarterTemplatePicker } from './protocol/ProtocolStarterTemplatePicker';
import { ProtocolVersionsTab } from './protocol/ProtocolVersionsTab';
import type { BreadcrumbItem } from '@/ui/components/Breadcrumb';

const TAB_LABELS: Record<string, string> = {
  workflow: 'Workflow & Stages',
  criteria: 'Criteria & QA',
  codebook: 'Codebook',
  prompts: 'Prompts & Schemas',
  diff_export: 'Diff & Export',
  versions: 'Versions',
};

export function ProtocolScreen(): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const [activeTab, setActiveTab] = useState('criteria');
  const wb = useProtocolWorkbench();
  const { activeProject, activeVersion } = wb;
  const isDraft = activeVersion?.status === 'DRAFT';

  const effectiveActiveVersion = useMemo(() => {
    if (!activeVersion) return null;
    if (!isDraft) return activeVersion;
    return {
      ...activeVersion,
      prompts: wb.draftPrompts ?? activeVersion.prompts,
      criteria: wb.draftCriteria ?? activeVersion.criteria,
      qaThresholds: wb.draftQaThresholds ?? activeVersion.qaThresholds,
      codebook: wb.draftCodebook ?? activeVersion.codebook,
      changeNote: wb.draftChangeNote ?? activeVersion.changeNote,
    };
  }, [
    activeVersion,
    isDraft,
    wb.draftPrompts,
    wb.draftCriteria,
    wb.draftQaThresholds,
    wb.draftCodebook,
    wb.draftChangeNote,
  ]);

  const statusLabel = activeVersion?.status === 'FROZEN' ? 'Frozen' : activeVersion?.status === 'DRAFT' ? 'Draft' : null;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = getWorkbenchSearchParams();
    const tabParam = sp.get('tab');
    const normalizedTab = tabParam === 'diff' ? 'diff_export' : tabParam;
    if (normalizedTab && ['workflow', 'criteria', 'codebook', 'prompts', 'diff_export', 'versions'].includes(normalizedTab)) {
      setActiveTab(normalizedTab);
    }
  }, []);

  const handleSelectTab = (tab: string) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const sp = getWorkbenchSearchParams();
      sp.set('tab', tab);
      if (activeVersion?.id) sp.set('version', activeVersion.id);
      syncWorkbenchSearchParams(sp);
    }
  };

  const breadcrumbs = useMemo(() => {
    const items: BreadcrumbItem[] = [
      {
        label: 'Protocol',
        href: '?screen=protocol',
        onClick: () => handleSelectTab('criteria'),
      },
    ];
    if (activeVersion) {
      items.push({ label: `v${activeVersion.semver}` });
      items.push({ label: TAB_LABELS[activeTab] ?? activeTab });
    }
    return items;
  }, [activeVersion, activeTab]);

  return (
    <AppShell
      activeNavId="protocol"
      activeProjectName={activeProject?.name ?? null}
      activeProtocolLabel={
        activeVersion && statusLabel ? `v${activeVersion.semver} ${statusLabel}` : null
      }
      activeProtocolStatus={activeVersion?.status ?? null}
      onDataRestored={() => void wb.loadProjectsAndProtocols()}
    >
      <ScreenLayout
        breadcrumbs={breadcrumbs}
        title="Protocol Version & Codebook"
        badge={
          activeVersion && statusLabel ? (
            <Badge variant="outline" className="text-xs">
              v{activeVersion.semver} {statusLabel}
            </Badge>
          ) : undefined
        }
        description="Configure workflow stages, eligibility criteria, quality appraisal rubrics, dynamic extraction codebook, and Stage 1–4 prompts."
        primaryAction={
          <WorkbenchLink href="/?screen=prompt-lab" className={themeTokens.classes.buttonSecondary}>
            Open Prompt Lab
          </WorkbenchLink>
        }
      >
        <div className="flex flex-col h-full overflow-y-auto p-6 gap-4">
          {wb.error && (
            <div role="alert" className="p-3 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs">
              {wb.error}
            </div>
          )}

          {wb.busy && !activeVersion ? (
            <div className={themeTokens.classes.surfaceCard}>
              <p className="text-sm text-[var(--text-secondary)]">Loading protocol...</p>
            </div>
          ) : !activeProject ? (
            <div className={themeTokens.classes.surfaceCard}>
              <p className="text-sm text-[var(--text-secondary)]">No project exists yet. Create a project on the Projects screen first.</p>
            </div>
          ) : !activeVersion ? (
            <div className="flex flex-col gap-4">
              {activeTab === 'workflow' && (
                <ProjectWorkflowConfigPanel projectId={activeProject.id} onConfigSaved={(cfg) => wb.setWorkflowConfig(cfg)} />
              )}
              <ProtocolStarterTemplatePicker projectName={activeProject.name} busy={wb.busy} isReadOnly={isReadOnly} onSelectTemplate={(tplId) => void wb.handleCreateFromTemplate(tplId)} />
            </div>
          ) : (
            <>
              <ProtocolVersionBar
                activeVersion={effectiveActiveVersion ?? activeVersion}
                versions={wb.versions}
                busy={wb.busy}
                onSelectVersion={(next) => {
                  wb.setSelectedVersionId(next.id);
                  wb.syncFormState(next);
                  if (typeof window !== 'undefined') {
                    const sp = getWorkbenchSearchParams();
                    sp.set('version', next.id);
                    syncWorkbenchSearchParams(sp);
                  }
                }}
                onSaveDraft={() => void wb.handleSaveDraft()}
                onFreezeConfirm={() => void wb.handleFreezeConfirm()}
                onDiscardDraft={wb.handleDiscardDraft}
                onCreateAmendment={wb.handleCreateAmendment}
                onFetchDocsDiff={wb.handleFetchDocsDiff}
              />

              <Tabs
                ariaLabel="Protocol sections"
                activeTabId={activeTab}
                onSelectTab={handleSelectTab}
                items={[
                  {
                    id: 'workflow',
                    label: 'Workflow & Stages',
                    content: (
                      <ProjectWorkflowConfigPanel
                        projectId={activeProject.id}
                        isReadOnly={isReadOnly}
                        onConfigSaved={(cfg) => wb.setWorkflowConfig(cfg)}
                      />
                    ),
                  },
                  {
                    id: 'criteria',
                    label: 'Criteria & QA',
                    content: wb.draftQaThresholds ? (
                      <ProtocolCriteriaTab
                        isDraft={Boolean(isDraft)}
                        stage3Enabled={wb.workflowConfig?.enabledStages.stage3 ?? true}
                        changeNote={wb.draftChangeNote}
                        qaThresholds={wb.draftQaThresholds}
                        criteria={wb.draftCriteria}
                        componentHashes={activeVersion.componentHashes}
                        stageSettingsSnapshot={activeVersion.stageSettingsSnapshot}
                        stage3PromptText={wb.draftPrompts?.stage3?.systemPrompt ?? activeVersion.prompts?.stage3?.systemPrompt}
                        onChangeNote={(n) => { wb.setDraftChangeNote(n); wb.setDirty(true); }}
                        onChangeQaThresholds={(q) => { wb.setDraftQaThresholds(q); wb.setDirty(true); }}
                        onChangeCriterion={(idx, c) => {
                          wb.setDraftCriteria((prev) => prev.map((item, i) => (i === idx ? c : item)));
                          wb.setDirty(true);
                        }}
                        onAddCriterion={() => {
                          const nextNum = wb.draftCriteria.length + 1;
                          wb.setDraftCriteria((prev) => [...prev, { code: `EC-${nextNum}`, stage: 'STAGE_2_FT', title: `Custom criterion ${nextNum}`, excludeIf: 'Specify exclusion rule...' }]);
                          wb.setDirty(true);
                        }}
                        onRemoveCriterion={(idx) => { wb.setDraftCriteria((prev) => prev.filter((_, i) => i !== idx)); wb.setDirty(true); }}
                        onChangeStage3Prompt={(nextPrompt) => {
                          wb.setDraftPrompts((prev) => prev ? { ...prev, stage3: { ...prev.stage3, systemPrompt: nextPrompt } } : prev);
                          wb.setDirty(true);
                        }}
                      />
                    ) : null,
                  },
                  {
                    id: 'codebook',
                    label: `Codebook (${(wb.draftCodebook ?? activeVersion.codebook).fields.length} fields)`,
                    content: wb.draftCodebook ? (
                      <ProtocolCodebookTab
                        isDraft={Boolean(isDraft)}
                        codebook={wb.draftCodebook}
                        renderedCodebookBlock={isDraft ? renderCodebookPromptBlock(wb.draftCodebook) : activeVersion.renderedCodebookBlock}
                        consistencyRules={wb.draftConsistencyRules}
                        onChangeCodebook={(cb) => { wb.setDraftCodebook(cb); wb.setDirty(true); }}
                        onChangeConsistencyRules={(rules) => { wb.setDraftConsistencyRules(rules); wb.setDirty(true); }}
                      />
                    ) : null,
                  },
                  {
                    id: 'prompts',
                    label: 'Prompts & Schemas',
                    content: wb.draftPrompts ? (
                      <ProtocolPromptsTab
                        isDraft={Boolean(isDraft)}
                        prompts={wb.draftPrompts}
                        schemas={activeVersion.schemas}
                        renderedStage4SystemPrompt={
                          isDraft && wb.draftCodebook
                            ? renderStage4SystemPrompt(wb.draftPrompts.stage4.systemPrompt, wb.draftCodebook)
                            : activeVersion.renderedStage4SystemPrompt
                        }
                        onChangeStagePrompt={(stage, nextPrompt) => {
                          wb.setDraftPrompts((prev) => (prev ? { ...prev, [stage]: nextPrompt } : prev));
                          wb.setDirty(true);
                        }}
                      />
                    ) : null,
                  },
                  {
                    id: 'versions',
                    label: `Versions (${wb.versions.length})`,
                    content: (
                      <ProtocolVersionsTab
                        versions={wb.versions}
                        activeVersionId={activeVersion.id}
                        isReadOnly={isReadOnly}
                        onSelectVersion={(v) => { wb.setSelectedVersionId(v.id); wb.syncFormState(v); }}
                        onFreezeConfirm={() => void wb.handleFreezeConfirm()}
                        onOpenAmendmentDrawer={(parentVer) => {
                          const target = parentVer ?? wb.versions.find((v) => v.status === 'DRAFT') ?? activeVersion;
                          wb.setSelectedVersionId(target.id);
                          wb.syncFormState(target);
                        }}
                      />
                    ),
                  },
                  {
                    id: 'diff_export',
                    label: 'Diff & Export',
                    content: (
                      <ProtocolDiffExportTab
                        projectId={activeProject.id}
                        activeVersion={activeVersion}
                        versions={wb.versions}
                      />
                    ),
                  },
                ]}
              />
            </>
          )}
        </div>
      </ScreenLayout>
    </AppShell>
  );
}
