import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '@/application/use-cases/project-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import {
  getProjectWorkflowConfig,
  isProjectStageEnabled,
  updateProjectWorkflowConfig,
} from '@/application/use-cases/project-workflow-use-cases';
import { createProtocolFromStarterTemplate } from '@/application/use-cases/custom-protocol-use-cases';
import { freezeProtocol, updateProtocolDraft } from '@/application/use-cases/protocol-use-cases';
import { previewStage1Run, startStage1Run } from '@/application/use-cases/run-use-cases';

describe('M2 application — workflow stage toggles, starter templates, and protocol editing', () => {
  it('manages project workflow config, enforces disabled Stage 3 on runs, and supports starter templates', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const projRes = createProject(container, {
      name: 'Sepsis Biomarkers Scoping Review',
      domainContext: 'biomedical_clinical',
    });
    if (!projRes.ok) throw new Error('project create failed');
    const projectId = projRes.value.id;

    // Default config enables all 4 stages
    const defCfg = getProjectWorkflowConfig(container, projectId);
    expect(defCfg.ok).toBe(true);
    if (defCfg.ok) {
      expect(defCfg.value.enabledStages.stage3).toBe(true);
      expect(defCfg.value.domainContext).toBe('biomedical_clinical');
    }
    expect(getProjectWorkflowConfig(container, 'missing-proj').ok).toBe(false);
    expect(isProjectStageEnabled(container, 'missing-proj', 'STAGE_3')).toBe(true);

    // Update to Scoping Review with Stage 3 disabled + research question
    const updatedCfg = updateProjectWorkflowConfig(container, projectId, {
      reviewType: 'SCOPING_REVIEW',
      domainContext: 'Clinical Sepsis Diagnostics',
      enabledStages: { stage1: true, stage2: true, stage3: false, stage4: true },
      researchQuestions: [{ id: 'RQ1', text: 'Which serum biomarkers predict early sepsis?' }],
    });
    expect(updatedCfg.ok).toBe(true);
    expect(isProjectStageEnabled(container, projectId, 'STAGE_3')).toBe(false);
    expect(isProjectStageEnabled(container, projectId, 'STAGE_1')).toBe(true);

    // Create protocol from PICO starter template
    const picoProto = createProtocolFromStarterTemplate(container, projectId, {
      templateId: 'pico_clinical',
      domainContext: 'Clinical Sepsis Diagnostics',
      researchQuestions: [{ id: 'RQ1', text: 'Which serum biomarkers predict early sepsis?' }],
    });
    expect(picoProto.ok).toBe(true);
    if (!picoProto.ok) return;
    expect(picoProto.value.criteria.length).toBe(5);
    expect(picoProto.value.codebook.fields.length).toBe(4);

    // Edit draft: add criterion and add custom codebook field
    const nextCodebook = {
      ...picoProto.value.codebook,
      fields: [
        ...picoProto.value.codebook.fields,
        {
          id: 'biomarker_class',
          section: 'Biomarkers',
          rq: 'RQ1',
          type: 'single_choice' as const,
          question: 'Primary biomarker class evaluated?',
          codes: [{ code: 'protein', label: 'Protein marker', definition: 'Circulating protein biomarker' }],
        },
      ],
    };
    const editRes = updateProtocolDraft(container, projectId, picoProto.value.id, {
      criteria: [
        ...picoProto.value.criteria,
        { code: 'EC-6', stage: 'STAGE_2_FT', title: 'Pediatric only', excludeIf: 'Pediatric-only study.' },
      ],
      codebook: nextCodebook,
      changeNote: 'Added EC-6 and biomarker_class field',
    });
    expect(editRes.ok).toBe(true);
    if (editRes.ok) {
      expect(editRes.value.criteria).toHaveLength(6);
      expect(editRes.value.codebook.fields).toHaveLength(5);
    }

    const frozen = freezeProtocol(container, projectId, picoProto.value.id);
    expect(frozen.ok).toBe(true);

    createManualRecord(container, projectId, {
      title: 'Procalcitonin in Early Sepsis',
      abstract: 'Adult ICU cohort study.',
    });

    // Stage 3 is blocked by workflow config
    const s3Preview = previewStage1Run(container, projectId, {
      stage: 'STAGE_3',
      protocolVersionId: picoProto.value.id,
      provider: 'OLLAMA',
      modelId: 'qwen3:8b',
      thinkingLevel: 'LOW',
      targetScope: 'ALL_UNSCREENED',
    });
    expect(s3Preview.ok).toBe(false);
    if (!s3Preview.ok) {
      expect(s3Preview.error).toContain('disabled');
    }

    const s3Start = await startStage1Run(container, projectId, {
      stage: 'STAGE_3',
      protocolVersionId: picoProto.value.id,
      runKind: 'PILOT',
      provider: 'OLLAMA',
      modelId: 'qwen3:8b',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(s3Start.ok).toBe(false);

    // Stage 1 preview succeeds
    const s1Preview = previewStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: picoProto.value.id,
      provider: 'OLLAMA',
      modelId: 'qwen3:8b',
      thinkingLevel: 'LOW',
      targetScope: 'ALL_UNSCREENED',
    });
    expect(s1Preview.ok).toBe(true);

    // Re-enabling Stage 3 removes block
    updateProjectWorkflowConfig(container, projectId, {
      enabledStages: { stage1: true, stage2: true, stage3: true, stage4: true },
    });
    expect(isProjectStageEnabled(container, projectId, 'STAGE_3')).toBe(true);

    container.close();
  });
});
