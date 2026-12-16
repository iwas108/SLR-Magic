import { describe, expect, it } from 'vitest';
import type { Codebook } from '../protocol/codebook-types';
import {
  convertContractsCodebookToIdeCodebook,
  convertIdeCodebookToContractsCodebook,
} from '../protocol/contracts-codebook-adapter';
import {
  generateStage4ResponseSchema,
  renderCodebookPromptBlock,
} from '../protocol/codebook-renderer';
import {
  buildDynamicStage1Schema,
  buildDynamicStage2Schema,
  buildDynamicStage3Schema,
} from '../protocol/stage-schema-builder';
import {
  parseQaRubricFromStage3Prompt,
  renderQaRubricIntoStage3Prompt,
} from '../protocol/qa-rubric-policy';
import { buildStarterTemplateBlueprint } from '../protocol/protocol-starter-templates';
import {
  isLegacyRmnCodebook,
  validateProjectWorkflowConfig,
} from '../project/workflow-config';
import {
  formatProviderDisplayLabel,
  validateModelProfileInput,
} from '../llm/model-profile-policy';
import { deriveStage1ScreeningResult } from '../screening/stage1-deriver';
import {
  buildStage2QuoteChecks,
  deriveStage2ScreeningResult,
} from '../screening/stage2-deriver';
import { deriveStage3QualityResult } from '../screening/stage3-deriver';

describe('R8 Universal SLR Domain Coverage', () => {
  it('converts and renders all 7 CodebookFieldType variants including boolean, numeric, free_text', () => {
    const ideCodebook: Codebook = {
      codebook_id: 'universal_cb_v1',
      version: '1.0.0',
      unit_of_analysis: 'Primary study',
      global_rules: ['Cite verbatim [Page N] quotes.'],
      fields: [
        {
          id: 'design',
          section: 'Overview',
          rq: 'RQ1',
          type: 'single_choice',
          question: 'Study design?',
          codes: [{ code: 'RCT', label: 'RCT', definition: 'Randomized controlled trial' }],
        },
        {
          id: 'outcomes',
          section: 'Overview',
          rq: 'RQ1',
          type: 'multi_choice',
          question: 'Outcomes?',
          codes: [{ code: 'HBA1C', label: 'HbA1c', definition: 'Glycated hemoglobin' }],
        },
        {
          id: 'is_multicenter',
          section: 'Design',
          rq: 'RQ1',
          type: 'boolean',
          question: 'Multicenter?',
        },
        {
          id: 'sample_n',
          section: 'Design',
          rq: 'RQ1',
          type: 'numeric',
          question: 'Sample size?',
        },
        {
          id: 'notes',
          section: 'Notes',
          rq: 'RQ2',
          type: 'free_text',
          question: 'Qualitative notes?',
        },
        {
          id: 'duration',
          section: 'Measures',
          rq: 'RQ2',
          type: 'measurement',
          question: 'Follow-up duration?',
          item_fields: {
            value: { type: 'text', definition: 'Numeric value' },
            unit: { type: 'text', definition: 'Unit' },
          },
        },
        {
          id: 'findings',
          section: 'Findings',
          rq: 'RQ2',
          type: 'item_list',
          question: 'Key findings?',
          item_fields: {
            finding: { type: 'text', definition: 'Summary' },
            evidence_ref: { type: 'evidence_ref', definition: 'Quote' },
          },
        },
      ],
    };

    const contractsCb = convertIdeCodebookToContractsCodebook(ideCodebook);
    expect(contractsCb.fields.map((f) => f.type)).toEqual([
      'enum',
      'multi_enum',
      'boolean',
      'number_with_unit',
      'string',
      'number_with_unit',
      'quote_anchored_text',
    ]);

    const roundTrip = convertContractsCodebookToIdeCodebook(contractsCb, {
      codebookId: 'rt',
      unitOfAnalysis: 'Study',
    });
    expect(roundTrip.fields).toHaveLength(7);

    const rendered = renderCodebookPromptBlock(ideCodebook);
    expect(rendered).toContain('boolean (true/false or NR)');
    expect(rendered).toContain('free text (value or NR)');
    expect(rendered).toContain('numeric value + optional unit');

    const schema = generateStage4ResponseSchema(ideCodebook);
    expect(schema.properties.fields).toBeDefined();
  });

  it('builds dynamic Stage 1/2/3 schemas for empty, custom options, integer/decimal/wide numeric scales', () => {
    const s1Empty = buildDynamicStage1Schema([]);
    expect((s1Empty.properties as Record<string, { required: string[] }>).criteria?.required).toEqual(['EC1']);

    const s2Empty = buildDynamicStage2Schema([]);
    expect((s2Empty.properties as Record<string, { required: string[] }>).criteria?.required).toEqual(['EC1']);

    const s3 = buildDynamicStage3Schema([
      { code: 'QA-1', title: 'Custom options', rubric: 'High/Low', options: ['High', 'Low'] },
      { code: 'QA-2', title: 'Int range', rubric: '0-4', minScore: 0, maxScore: 4, step: 1 },
      { code: 'QA-3', title: 'Dec range', rubric: '0-2 by 0.5', minScore: 0, maxScore: 2, step: 0.5 },
      { code: 'QA-4', title: 'Wide range', rubric: '0-100', minScore: 0, maxScore: 100, step: 1 },
      { code: 'QA-5', title: 'Default', rubric: '1/0.5/0' },
    ]);
    const itemsProps = (s3.properties as Record<string, { properties: Record<string, { properties: { score: Record<string, unknown> } }> }>).items!.properties;
    expect(itemsProps.QA1?.properties.score).toEqual({ type: 'string', enum: ['High', 'Low'] });
    expect(itemsProps.QA2?.properties.score).toEqual({ type: 'string', enum: ['4', '3', '2', '1', '0'] });
    expect(itemsProps.QA3?.properties.score).toEqual({ type: 'string', enum: ['2.0', '1.5', '1.0', '0.5', '0.0'] });
    expect(itemsProps.QA4?.properties.score).toEqual({ type: 'string' });
    expect(itemsProps.QA5?.properties.score).toEqual({ type: 'string', enum: ['1.0', '0.5', '0.0'] });

    const s3Empty = buildDynamicStage3Schema([]);
    expect((s3Empty.properties as Record<string, { required: string[] }>).items?.required).toEqual(['QA1']);
  });

  it('parses and renders QA rubrics across prefixes and empty inputs', () => {
    expect(parseQaRubricFromStage3Prompt(null)).toEqual([]);
    expect(parseQaRubricFromStage3Prompt('')).toEqual([]);
    const parsed = parseQaRubricFromStage3Prompt('Intro line\n\n**ROB-1 Bias.** Low/High.\n\n**QA2 Design.** Valid.');
    expect(parsed.map((i) => i.code)).toEqual(['ROB-1', 'QA2']);
    const updated = renderQaRubricIntoStage3Prompt('Header text\n\n**QA-1 Old.** x', [
      { code: 'QA-1', title: 'New', rubric: 'Updated rubric.' },
    ]);
    expect(updated).toContain('Header text');
    expect(updated).toContain('**QA-1 New.** Updated rubric.');
  });

  it('builds all starter templates with and without options and validates workflow configs', () => {
    for (const tid of ['blank_generic', 'pico_clinical', 'cs_engineering', 'social_science'] as const) {
      const bp = buildStarterTemplateBlueprint(tid);
      expect(bp.criteria.length).toBeGreaterThan(0);
      expect(bp.prompts.stage1.systemPrompt.length).toBeGreaterThan(10);
    }

    const wfNoSnowball = validateProjectWorkflowConfig({
      reviewType: 'SCOPING_REVIEW',
      domainContext: '  ',
      enabledStages: { stage2: true, stage3: false, stage4: true, snowballing: false },
      researchQuestions: [{ id: 'RQ1', text: 'Scope?' }],
      starterTemplateId: 'blank_generic',
    });
    expect(wfNoSnowball.ok).toBe(true);
    if (wfNoSnowball.ok) {
      expect(wfNoSnowball.value.domainContext).toBe('general');
      expect(wfNoSnowball.value.enabledStages.snowballing).toBe(false);
    }

    const wfBadRq = validateProjectWorkflowConfig({
      researchQuestions: [{ id: '', text: 'Missing ID' }],
    });
    expect(wfBadRq.ok).toBe(false);

    expect(isLegacyRmnCodebook(null)).toBe(false);
    expect(isLegacyRmnCodebook({ fields: [{ id: 'study_design' }] })).toBe(false);
    expect(
      isLegacyRmnCodebook({ fields: [{ id: 'hardware_units' }, { id: 'runtime_measurements' }] })
    ).toBe(true);
  });

  it('validates model profiles and provider display labels', () => {
    expect(formatProviderDisplayLabel('OLLAMA')).toBe('Ollama (Local)');
    expect(formatProviderDisplayLabel('LOCAL_OPENAI', 'llama_server')).toBe('llama-server (Local)');
    expect(formatProviderDisplayLabel('LOCAL_OPENAI', 'lm_studio')).toBe('LM Studio (Local)');
    expect(formatProviderDisplayLabel('LOCAL_OPENAI', 'vllm')).toBe('vLLM (Local)');
    expect(formatProviderDisplayLabel('LOCAL_OPENAI')).toBe('OpenAI-Compatible');
    expect(formatProviderDisplayLabel('OPENAI')).toBe('OpenAI');
    expect(formatProviderDisplayLabel('ANTHROPIC')).toBe('Anthropic');
    expect(formatProviderDisplayLabel('OPENROUTER')).toBe('OpenRouter');
    expect(formatProviderDisplayLabel('GEMINI')).toBe('Google Gemini');

    const badUrl = validateModelProfileInput({
      id: 'p1',
      label: 'Bad LAN',
      provider: 'OLLAMA',
      modelId: 'gemma4:12b',
      baseUrl: 'not-a-url',
    });
    expect(badUrl.ok).toBe(false);

    const lanUrl = validateModelProfileInput({
      id: 'p2',
      label: 'LAN Ollama',
      provider: 'OLLAMA',
      modelId: 'gemma4:12b',
      baseUrl: 'http://192.168.0.193:11434',
    });
    expect(lanUrl.ok).toBe(true);
  });

  it('handles fallback empty criteria/items in Stage 1, Stage 2, and Stage 3 derivers', () => {
    const s1 = deriveStage1ScreeningResult({
      payload: { criteria: {} },
      title: 'Title',
      abstract: 'Abstract',
    });
    expect(s1.decision).toBe('INCLUDE');

    const s2Checks = buildStage2QuoteChecks({
      criteria: {},
      fullText: 'Full text',
    });
    expect(s2Checks.quoteChecks).toHaveLength(0);

    const s2 = deriveStage2ScreeningResult({
      payload: { criteria: {} },
      fullText: 'Sufficiently long full text content for Stage 2 screening evaluation.',
    });
    expect(s2.decision).toBe('INCLUDE');

    const s3 = deriveStage3QualityResult({
      payload: { items: {} },
      fullText: 'Full text',
      qaThresholds: { highMin: 3.0, moderateMin: 2.0 },
    });
    expect(s3.qaTotal).toBe(0);
  });
});
