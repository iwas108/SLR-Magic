import { describe, expect, it } from 'vitest';
import type { CodebookDefinition } from '@slr-magic/contracts';
import {
  buildDefaultStagePromptsForDomain,
  convertContractsCodebookToIdeCodebook,
  convertIdeCodebookToContractsCodebook,
} from '../protocol/contracts-codebook-adapter';

describe('contracts-codebook-adapter', () => {
  it('converts @slr-magic/contracts CodebookDefinition to IDE Codebook and back', () => {
    const def: CodebookDefinition = {
      version: '2.0.0',
      fields: [
        {
          key: 'study_design',
          label: 'Study Design',
          description: 'Primary empirical methodology',
          type: 'enum',
          required: true,
          enumValues: ['RCT', 'COHORT', 'NR'],
          requireQuoteGrounding: true,
        },
        {
          key: 'biomarkers',
          label: 'Biomarkers',
          description: 'Measured clinical biomarkers',
          type: 'multi_enum',
          required: true,
          enumValues: ['CRP', 'PCT'],
          requireQuoteGrounding: true,
        },
        {
          key: 'is_multicenter',
          label: 'Is Multicenter',
          description: 'Whether study is multicenter',
          type: 'boolean',
          required: true,
          requireQuoteGrounding: true,
        },
        {
          key: 'sample_size',
          label: 'Sample Size',
          description: 'Number of patients',
          type: 'number_with_unit',
          unit: 'patients',
          required: true,
          requireQuoteGrounding: true,
        },
        {
          key: 'inclusion_quote',
          label: 'Inclusion Quote',
          description: 'Key clinical finding',
          type: 'quote_anchored_text',
          required: true,
          requireQuoteGrounding: true,
        },
      ],
    };

    const ideCb = convertContractsCodebookToIdeCodebook(def, {
      codebookId: 'clinical_sepsis',
      unitOfAnalysis: 'Clinical study',
      globalRules: ['Rule 1'],
    });
    expect(ideCb.codebook_id).toBe('clinical_sepsis');
    expect(ideCb.fields).toHaveLength(5);
    expect(ideCb.fields[0]?.type).toBe('single_choice');
    expect(ideCb.fields[1]?.type).toBe('multi_choice');
    expect(ideCb.fields[2]?.codes?.map((c) => c.code)).toEqual(['TRUE', 'FALSE', 'NR']);
    expect(ideCb.fields[3]?.type).toBe('measurement');
    expect(ideCb.fields[4]?.type).toBe('item_list');

    const roundTrip = convertIdeCodebookToContractsCodebook(ideCb);
    expect(roundTrip.version).toBe('2.0.0');
    expect(roundTrip.fields).toHaveLength(5);
    expect(roundTrip.fields[0]?.type).toBe('enum');
    expect(roundTrip.fields[1]?.type).toBe('multi_enum');
    expect(roundTrip.fields[3]?.type).toBe('number_with_unit');
    expect(roundTrip.fields[4]?.type).toBe('quote_anchored_text');

    const fallbackCb = convertContractsCodebookToIdeCodebook(
      {
        version: '1.0.0',
        fields: [
          {
            key: 'empty_enum',
            label: 'Empty Enum',
            description: 'Fallback enum',
            type: 'enum',
            required: true,
            requireQuoteGrounding: true,
          },
        ],
      },
      { codebookId: ' ', unitOfAnalysis: ' ' }
    );
    expect(fallbackCb.codebook_id).toBe('custom_codebook');
    expect(fallbackCb.unit_of_analysis).toBe('Included primary study');
    expect(fallbackCb.fields[0]?.codes?.map((c) => c.code)).toEqual(['YES', 'NO', 'NR']);
  });

  it('builds domain-agnostic Stage 1-4 prompts', () => {
    const prompts = buildDefaultStagePromptsForDomain({
      domainContext: 'biomedical_clinical',
      researchQuestions: [{ id: 'RQ1', question: 'Diagnostic accuracy of PCT?' }],
      criteria: [
        { code: 'EC1', stage: 'STAGE_1_TA', title: 'Not human', excludeIf: 'Animal study' },
      ],
    });
    expect(prompts.stage1.systemPrompt).toContain('biomedical_clinical');
    expect(prompts.stage1.systemPrompt).toContain('RQ1');
    expect(prompts.stage4.systemPrompt).toContain('{{codebook_rendered}}');

    const emptyPrompts = buildDefaultStagePromptsForDomain({
      domainContext: 'general',
      researchQuestions: [],
      criteria: [],
    });
    expect(emptyPrompts.stage1.systemPrompt).toContain('EC1');
  });
});
