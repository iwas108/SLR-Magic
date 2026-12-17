import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalJsonStringify, sha256Hex } from '../shared/sha256';
import { type Codebook, validateCodebook } from '../protocol/codebook-types';
import {
  extractCodebookSupplementRows,
  generateStage4ResponseSchema,
  renderCodebookPromptBlock,
  renderStage4SystemPrompt,
} from '../protocol/codebook-renderer';
import {
  DEFAULT_ELIGIBILITY_CRITERIA,
  DEFAULT_QA_THRESHOLDS,
  type ProtocolPrompts,
  validateProtocolContent,
} from '../protocol/protocol-version';

const repoRoot = path.resolve(__dirname, '../../../');
const codebookV1Json = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'docs/codebook_v1.json'), 'utf8')
) as Codebook;
const expectedRenderedMd = fs
  .readFileSync(
    path.join(repoRoot, 'docs/prompts_v2/stage4_codebook_rendered.md'),
    'utf8'
  )
  .replace(/\r\n/g, '\n');
const expectedStage4Schema = JSON.parse(
  fs.readFileSync(
    path.join(repoRoot, 'docs/prompts_v2/stage4_schema.json'),
    'utf8'
  )
) as Record<string, unknown>;

const samplePrompts: ProtocolPrompts = {
  stage1: {
    systemPrompt: 'Stage 1 system',
    userPrompt: 'Stage 1 user {{paper_title}}',
  },
  stage2: {
    systemPrompt: 'Stage 2 system',
    userPrompt: 'Stage 2 user {{paper_full_text}}',
  },
  stage3: {
    systemPrompt: 'Stage 3 system',
    userPrompt: 'Stage 3 user {{paper_full_text}}',
  },
  stage4: {
    systemPrompt: 'Stage 4 header\n{{codebook_rendered}}\nFooter',
    userPrompt: 'Stage 4 user {{paper_full_text}}',
  },
};

describe('domain/shared/sha256 and canonicalJsonStringify', () => {
  it('computes SHA-256 identical to Node crypto and canonicalizes nested JSON', () => {
    const samples = [
      '',
      'abc',
      'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
      'SLR Workbench µs ± ≤ ≥ — ﬁ ﬂ '.repeat(25),
    ];
    for (const s of samples) {
      const expected = createHash('sha256').update(s, 'utf8').digest('hex');
      expect(sha256Hex(s)).toBe(expected);
    }
    expect(canonicalJsonStringify({ b: 1, a: [{ y: true, x: null }, 'str'] })).toBe(
      '{"a":[{"x":null,"y":true},"str"],"b":1}'
    );
  });
});

describe('domain/protocol/codebook-renderer (Acceptance Test #1)', () => {
  it('renders docs/codebook_v1.json byte-for-byte equal to docs/prompts_v2/stage4_codebook_rendered.md', () => {
    expect(renderCodebookPromptBlock(codebookV1Json)).toBe(expectedRenderedMd);
  });

  it('generates Stage 4 responseSchema identical to docs/prompts_v2/stage4_schema.json', () => {
    expect(generateStage4ResponseSchema(codebookV1Json)).toEqual(expectedStage4Schema);
  });

  it('supports optional section prefix filtering and measurement field rendering', () => {
    const customCodebook: Codebook = {
      codebook_id: 'custom-cb',
      version: '1.0.0',
      unit_of_analysis: 'Unit',
      global_rules: ['Rule 1'],
      fields: [
        {
          id: 'choice_no_codes',
          section: 'A. Context',
          rq: 'RQ1',
          type: 'single_choice',
          question: 'Q?',
        },
        {
          id: 'meas_field',
          section: 'D. Runtime',
          rq: 'RQ2',
          type: 'measurement',
          question: 'Measured latency?',
          item_fields: {
            val: { type: 'text', definition: 'Numeric value' },
            flag: { type: 'boolean' },
            unit: {
              type: 'single_choice',
              codes: [
                {
                  code: 'MS',
                  label: 'ms',
                  definition: 'milliseconds',
                  include_examples: ['10 ms'],
                  exclude_examples: ['10 Hz'],
                },
              ],
            },
            evidence_ids: { type: 'evidence_ref' },
          },
        },
        {
          id: 'empty_item_list',
          section: 'D. Runtime',
          rq: 'RQ2',
          type: 'item_list',
          question: 'Items?',
        },
      ],
    };

    const rendered = renderCodebookPromptBlock(customCodebook);
    expect(rendered).toContain('meas_field [D. Runtime] - Measured latency? (value + unit)');
    expect(rendered).toContain('* val (text): Numeric value');
    expect(rendered).toContain('* flag (boolean)');

    const splitA = generateStage4ResponseSchema(customCodebook, ['A.']);
    expect(Object.keys(splitA.properties.fields.properties)).toEqual(['choice_no_codes']);

    const splitD = generateStage4ResponseSchema(customCodebook, ['D.']);
    expect(Object.keys(splitD.properties.fields.properties)).toEqual([
      'meas_field',
      'empty_item_list',
    ]);

    expect(
      renderStage4SystemPrompt('Header\n{{codebook_rendered}}\nFooter', customCodebook)
    ).toContain('Unit of analysis: Unit');

    const rows = extractCodebookSupplementRows(customCodebook);
    expect(rows.some((r) => r.field === 'meas_field.val')).toBe(true);
    expect(rows.some((r) => r.field === 'meas_field.unit' && r.code === 'MS')).toBe(true);
  });
});

describe('domain/protocol/codebook-types & protocol-version validation', () => {
  it('validates codebook_v1.json and rejects malformed codebooks', () => {
    expect(validateCodebook(codebookV1Json).ok).toBe(true);
    expect(validateCodebook({ ...codebookV1Json, version: '' }).ok).toBe(false);
    expect(validateCodebook({ ...codebookV1Json, codebook_id: '  ' }).ok).toBe(false);
    expect(validateCodebook({ ...codebookV1Json, unit_of_analysis: '' }).ok).toBe(false);
    expect(validateCodebook({ ...codebookV1Json, global_rules: [] }).ok).toBe(false);
    expect(validateCodebook({ ...codebookV1Json, fields: [] }).ok).toBe(false);
    expect(
      validateCodebook({
        ...codebookV1Json,
        fields: [{ id: '', section: 'A', rq: 'RQ1', type: 'single_choice', question: 'Q' }],
      }).ok
    ).toBe(false);

    const dupField = codebookV1Json.fields[0]!;
    expect(validateCodebook({ ...codebookV1Json, fields: [dupField, dupField] }).ok).toBe(false);
    expect(
      validateCodebook({
        ...codebookV1Json,
        fields: [{ ...dupField, type: 'unknown_type' as never }],
      }).ok
    ).toBe(false);
    expect(
      validateCodebook({ ...codebookV1Json, fields: [{ ...dupField, codes: [] }] }).ok
    ).toBe(false);
    expect(
      validateCodebook({
        ...codebookV1Json,
        fields: [{ ...dupField, codes: [{ code: '', label: 'L', definition: 'D' }] }],
      }).ok
    ).toBe(false);
    expect(
      validateCodebook({
        ...codebookV1Json,
        fields: [
          {
            ...dupField,
            codes: [
              { code: 'A', label: 'L1', definition: 'D1' },
              { code: 'A', label: 'L2', definition: 'D2' },
            ],
          },
        ],
      }).ok
    ).toBe(false);
    expect(
      validateCodebook({
        ...codebookV1Json,
        fields: [
          { id: 'list_f', section: 'A', rq: 'RQ1', type: 'item_list', question: 'Q', item_fields: {} },
        ],
      }).ok
    ).toBe(false);
    expect(
      validateCodebook({
        ...codebookV1Json,
        fields: [
          {
            ...dupField,
            codes: [{ code: 'code', label: 'label', definition: 'D' }],
          },
        ],
      }).ok
    ).toBe(false);
    expect(
      validateCodebook({
        ...codebookV1Json,
        fields: [
          {
            ...dupField,
            codes: [{ code: 'NR', label: 'NR', definition: 'D' }],
          },
        ],
      }).ok
    ).toBe(false);
    expect(
      validateCodebook({
        ...codebookV1Json,
        fields: [
          {
            id: 'list_f',
            section: 'A',
            rq: 'RQ1',
            type: 'item_list',
            question: 'Q',
            item_fields: {
              scope: {
                type: 'single_choice',
                codes: [{ code: 'code', label: 'label', definition: 'D' }],
              },
            },
          },
        ],
      }).ok
    ).toBe(false);
  });

  it('validates protocol content and rejects invalid semver, criteria, thresholds, or prompts', () => {
    const base = {
      semver: '1.0.0',
      criteria: DEFAULT_ELIGIBILITY_CRITERIA,
      prompts: samplePrompts,
      codebook: codebookV1Json,
      qaThresholds: DEFAULT_QA_THRESHOLDS,
    };
    expect(validateProtocolContent(base).ok).toBe(true);
    expect(validateProtocolContent({ ...base, semver: 'v1.0' }).ok).toBe(false);
    expect(validateProtocolContent({ ...base, criteria: [] }).ok).toBe(false);
    expect(
      validateProtocolContent({
        ...base,
        criteria: [{ code: '', stage: 'STAGE_1_TA', title: 'T', excludeIf: 'E' }],
      }).ok
    ).toBe(false);
    expect(
      validateProtocolContent({ ...base, qaThresholds: { highMin: 4.0, moderateMin: 5.0 } }).ok
    ).toBe(false);
    expect(
      validateProtocolContent({
        ...base,
        prompts: { ...samplePrompts, stage1: { ...samplePrompts.stage1, systemPrompt: '  ' } },
      }).ok
    ).toBe(false);
    expect(
      validateProtocolContent({
        ...base,
        prompts: { ...samplePrompts, stage4: { ...samplePrompts.stage4, systemPrompt: 'No placeholder' } },
      }).ok
    ).toBe(false);
    expect(
      validateProtocolContent({ ...base, codebook: { ...codebookV1Json, fields: [] } }).ok
    ).toBe(false);
  });
});
