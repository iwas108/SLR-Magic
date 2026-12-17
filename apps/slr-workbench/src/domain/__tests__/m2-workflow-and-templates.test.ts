import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORKFLOW_CONFIG,
  formatReviewTypeLabel,
  getReviewTypeStagePreset,
  isLegacyRmnCodebook,
  isStageEnabledInConfig,
  validateProjectWorkflowConfig,
} from '@/domain/project/workflow-config';
import {
  parseQaRubricFromStage3Prompt,
  renderQaRubricIntoStage3Prompt,
  validateQaRubricItems,
} from '@/domain/protocol/qa-rubric-policy';
import {
  buildStarterTemplateBlueprint,
  STARTER_TEMPLATE_SUMMARIES,
} from '@/domain/protocol/protocol-starter-templates';
import { validateCodebook } from '@/domain/protocol/codebook-types';
import { validateProtocolContent } from '@/domain/protocol/protocol-version';

describe('M2 domain — workflow-config, qa-rubric-policy & starter templates', () => {
  it('computes review-type stage presets, labels, legacy RMN checks, and stage checks', () => {
    expect(getReviewTypeStagePreset('SYSTEMATIC_REVIEW')).toEqual({
      stage1: true, stage2: true, stage3: true, stage4: true, snowballing: true,
    });
    expect(getReviewTypeStagePreset('SCOPING_REVIEW').stage3).toBe(false);
    expect(getReviewTypeStagePreset('RAPID_REVIEW').stage3).toBe(false);
    expect(getReviewTypeStagePreset('MAPPING_STUDY').stage3).toBe(false);

    expect(formatReviewTypeLabel('SYSTEMATIC_REVIEW')).toBe('Systematic review');
    expect(formatReviewTypeLabel('SCOPING_REVIEW')).toBe('Scoping review');
    expect(formatReviewTypeLabel('RAPID_REVIEW')).toBe('Rapid review');
    expect(formatReviewTypeLabel('MAPPING_STUDY')).toBe('Mapping study');

    expect(isStageEnabledInConfig(DEFAULT_WORKFLOW_CONFIG, 'STAGE_1')).toBe(true);
    expect(isStageEnabledInConfig(DEFAULT_WORKFLOW_CONFIG, 'STAGE_2')).toBe(true);
    expect(isStageEnabledInConfig(DEFAULT_WORKFLOW_CONFIG, 'STAGE_3')).toBe(true);
    expect(isStageEnabledInConfig(DEFAULT_WORKFLOW_CONFIG, 'STAGE_4')).toBe(true);

    expect(isLegacyRmnCodebook(null)).toBe(false);
    expect(isLegacyRmnCodebook({ fields: [{ id: 'study_design' }] })).toBe(false);
    expect(isLegacyRmnCodebook({ fields: [{ id: 'system_goal' }] })).toBe(true);
    expect(isLegacyRmnCodebook({ fields: [{ id: 'edge_hardware' }] })).toBe(true);
    expect(isLegacyRmnCodebook({ fields: [{ id: 'latency_reported' }] })).toBe(true);
  });

  it('validates project workflow configurations and rejects malformed inputs', () => {
    expect(validateProjectWorkflowConfig(null).ok).toBe(false);
    expect(validateProjectWorkflowConfig([]).ok).toBe(false);
    expect(validateProjectWorkflowConfig({ reviewType: 'INVALID' }).ok).toBe(false);
    expect(validateProjectWorkflowConfig({ researchQuestions: 'not-array' }).ok).toBe(false);
    expect(validateProjectWorkflowConfig({ researchQuestions: [null] }).ok).toBe(false);
    expect(validateProjectWorkflowConfig({ researchQuestions: [{ id: '', text: 'Q' }] }).ok).toBe(false);
    expect(validateProjectWorkflowConfig({
      researchQuestions: [
        { id: 'RQ1', text: 'First?' },
        { id: 'rq1', text: 'Duplicate?' },
      ],
    }).ok).toBe(false);

    const valid = validateProjectWorkflowConfig({
      reviewType: 'SCOPING_REVIEW',
      domainContext: 'Clinical Oncology',
      enabledStages: { stage1: false, stage2: true, stage3: false, stage4: true },
      researchQuestions: [{ id: 'RQ1', text: 'What biomarkers exist?' }],
      starterTemplateId: 'pico_clinical',
      updatedAt: '2026-12-11T00:00:00.000Z',
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.enabledStages.stage1).toBe(true);
      expect(valid.value.enabledStages.stage3).toBe(false);
      expect(valid.value.researchQuestions).toHaveLength(1);
    }

    const emptyStages = validateProjectWorkflowConfig({
      domainContext: '   ',
      enabledStages: {},
    });
    expect(emptyStages.ok).toBe(true);
    if (emptyStages.ok) {
      expect(emptyStages.value.domainContext).toBe('general');
      expect(emptyStages.value.enabledStages).toEqual({
        stage1: true, stage2: true, stage3: true, stage4: true, snowballing: true,
      });
    }
  });

  it('parses, renders, and validates Stage 3 QA rubric items', () => {
    expect(parseQaRubricFromStage3Prompt(null)).toEqual([]);
    const base = 'Intro instruction.\n\n**QA-1 Clarity.** Score 1.0 if clear.\n\n**QA-2 Rigor.** Score 1.0 if rigorous.';
    const parsed = parseQaRubricFromStage3Prompt(base);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.code).toBe('QA-1');

    const replaced = renderQaRubricIntoStage3Prompt(base, [
      { code: 'QA-1', title: 'Updated', rubric: 'New rubric' },
    ]);
    expect(replaced).toContain('Intro instruction.');
    expect(replaced).toContain('**QA-1 Updated.** New rubric');
    expect(replaced).not.toContain('QA-2');

    const replacedNoPrefix = renderQaRubricIntoStage3Prompt('**QA-1 Old.** Desc', [
      { code: 'QA-1', title: 'New', rubric: 'R' },
    ]);
    expect(replacedNoPrefix).toBe('**QA-1 New.** R');

    const appended = renderQaRubricIntoStage3Prompt('', [
      { code: 'QA-1', title: 'First', rubric: 'Rubric 1' },
    ]);
    expect(appended).toContain('## Quality Appraisal Rubric');

    const appendedWithPrefix = renderQaRubricIntoStage3Prompt('Instructions here.', [
      { code: 'QA-1', title: 'First', rubric: 'Rubric 1' },
    ]);
    expect(appendedWithPrefix).toContain('Instructions here.');

    expect(validateQaRubricItems([{ code: '', title: 'A', rubric: 'B' }]).ok).toBe(false);
    expect(validateQaRubricItems([
      { code: 'QA-1', title: 'A', rubric: 'R' },
      { code: 'qa-1', title: 'B', rubric: 'R2' },
    ]).ok).toBe(false);
    expect(validateQaRubricItems([{ code: 'qa-1', title: 'A', rubric: 'R' }]).ok).toBe(true);
  });

  it('builds valid domain-neutral starter templates passing validateProtocolContent and validateCodebook', () => {
    expect(STARTER_TEMPLATE_SUMMARIES).toHaveLength(5);
    const blankNoRq = buildStarterTemplateBlueprint('blank_generic', { domainContext: 'General' });
    expect(blankNoRq.prompts.stage1.systemPrompt).not.toContain('Research Questions:');
    const ids = ['blank_generic', 'pico_clinical', 'cs_engineering', 'social_science'] as const;
    for (const id of ids) {
      const bp = buildStarterTemplateBlueprint(id, {
        domainContext: 'Custom Research Area',
        researchQuestions: [{ id: 'RQ1', text: 'What is the primary evidence?' }],
      });
      expect(validateCodebook(bp.codebook).ok).toBe(true);
      expect(
        validateProtocolContent({
          semver: '1.0.0',
          criteria: bp.criteria,
          prompts: bp.prompts,
          codebook: bp.codebook,
          qaThresholds: bp.qaThresholds,
        }).ok
      ).toBe(true);
      expect(bp.prompts.stage1.systemPrompt).toContain('RQ1');
    }
  });
});
