import type {
  Codebook,
  CodebookCode,
  CodebookFieldType,
  Stage4ResponseSchema,
} from './codebook-types';

const FIELD_KIND_LABELS: Readonly<Record<CodebookFieldType, string>> = {
  single_choice: 'choose exactly one code',
  multi_choice: 'choose one or more codes',
  item_list: 'list items (status CODED or NR)',
  measurement: 'value + unit',
  boolean: 'boolean (true/false or NR)',
  free_text: 'free text (value or NR)',
  numeric: 'numeric value + optional unit',
};

function renderCodesText(
  codes: ReadonlyArray<CodebookCode>,
  indent = '   '
): string {
  const out: string[] = [];
  for (const c of codes) {
    let line = `${indent}- ${c.code}: ${c.label}. ${c.definition}`;
    if (c.include_examples && c.include_examples.length > 0) {
      line += ` Includes: ${c.include_examples.join(', ')}.`;
    }
    if (c.exclude_examples && c.exclude_examples.length > 0) {
      line += ` Excludes: ${c.exclude_examples.join(', ')}.`;
    }
    out.push(line);
  }
  return out.join('\n');
}

/**
 * Pure TypeScript equivalent of docs/prompts_v2/codebook_to_prompt.py (part 1):
 * renders the {{codebook_rendered}} prompt block from a Codebook definition.
 */
export function renderCodebookPromptBlock(codebook: Codebook): string {
  const lines: string[] = [
    `Unit of analysis: ${codebook.unit_of_analysis}`,
    '',
    'Global rules:',
    ...codebook.global_rules.map((rule) => `- ${rule}`),
    '',
  ];

  codebook.fields.forEach((field, index) => {
    const kind = FIELD_KIND_LABELS[field.type];
    lines.push(
      `${index + 1}. ${field.id} [${field.section}] - ${field.question} (${kind})`
    );
    if (field.codes && field.codes.length > 0) {
      lines.push(renderCodesText(field.codes));
    }
    if (field.item_fields) {
      for (const [subKey, subField] of Object.entries(field.item_fields)) {
        if (subField.type === 'evidence_ref') {
          continue;
        }
        const defSuffix = subField.definition ? `: ${subField.definition}` : '';
        lines.push(`   * ${subKey} (${subField.type})${defSuffix}`);
        if (subField.codes && subField.codes.length > 0) {
          lines.push(renderCodesText(subField.codes, '      '));
        }
      }
    }
    if (field.decision_rules) {
      for (const rule of field.decision_rules) {
        lines.push(`   Rule: ${rule}`);
      }
    }
    if (field.consistency) {
      for (const rule of field.consistency) {
        lines.push(`   Must hold: ${rule}`);
      }
    }
    lines.push('');
  });

  return lines.join('\n');
}

export function renderStage4SystemPrompt(
  stage4SystemTemplate: string,
  codebook: Codebook
): string {
  return stage4SystemTemplate.replace(
    '{{codebook_rendered}}',
    renderCodebookPromptBlock(codebook)
  );
}

/**
 * Pure TypeScript equivalent of docs/prompts_v2/codebook_to_prompt.py (part 2):
 * builds the Gemini responseSchema for Stage 4 from the codebook.
 */
export function generateStage4ResponseSchema(
  codebook: Codebook,
  sectionPrefixes?: ReadonlyArray<string>
): Stage4ResponseSchema {
  const stringSchema = { type: 'string' };
  const metaWithEvidence = {
    evidence_ids: { type: 'array', items: stringSchema },
    confidence: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
    needs_review: { type: 'boolean' },
    note: stringSchema,
  };
  const metaWithoutEvidence = {
    confidence: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
    needs_review: { type: 'boolean' },
    note: stringSchema,
  };

  const buildCodeEnum = (codes: ReadonlyArray<CodebookCode>) => ({
    type: 'string',
    enum: codes.map((c) => c.code),
  });

  const filteredFields =
    sectionPrefixes && sectionPrefixes.length > 0
      ? codebook.fields.filter((f) =>
          sectionPrefixes.some((prefix) => f.section.startsWith(prefix))
        )
      : codebook.fields;

  const fieldsMap: Record<string, Record<string, unknown>> = {};

  for (const field of filteredFields) {
    if (field.type === 'single_choice' || field.type === 'multi_choice') {
      const properties = {
        codes: {
          type: 'array',
          items: buildCodeEnum(field.codes ?? []),
        },
        other_text: stringSchema,
        ...metaWithEvidence,
      };
      const required = [
        'codes',
        'other_text',
        'evidence_ids',
        'confidence',
        'needs_review',
      ];
      fieldsMap[field.id] = { type: 'object', properties, required };
    } else if (field.type === 'boolean' || field.type === 'free_text' || field.type === 'numeric') {
      const valueSchema = field.type === 'boolean' ? { type: 'boolean' } : field.type === 'numeric' ? { type: 'number' } : stringSchema;
      const properties = {
        status: { type: 'string', enum: ['CODED', 'NR'] },
        value: valueSchema,
        ...(field.type === 'numeric' ? { unit: stringSchema } : {}),
        ...metaWithEvidence,
      };
      fieldsMap[field.id] = { type: 'object', properties, required: ['status', 'evidence_ids', 'confidence', 'needs_review'] };
    } else {
      const itemProperties: Record<string, unknown> = {};
      const itemRequired: string[] = [];
      for (const [subKey, subField] of Object.entries(
        field.item_fields ?? {}
      )) {
        if (subField.type === 'evidence_ref') {
          itemProperties[subKey] = { type: 'array', items: stringSchema };
        } else if (subField.type === 'boolean') {
          itemProperties[subKey] = { type: 'boolean' };
        } else if (subField.codes && subField.codes.length > 0) {
          itemProperties[subKey] = buildCodeEnum(subField.codes);
        } else {
          itemProperties[subKey] = stringSchema;
        }
        itemRequired.push(subKey);
      }

      if (field.type === 'measurement') {
        const properties = {
          ...itemProperties,
          status: { type: 'string', enum: ['CODED', 'NR'] },
          ...metaWithoutEvidence,
        };
        const required = [
          ...itemRequired,
          'status',
          'confidence',
          'needs_review',
        ];
        fieldsMap[field.id] = { type: 'object', properties, required };
      } else {
        const properties = {
          status: { type: 'string', enum: ['CODED', 'NR'] },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: itemProperties,
              required: itemRequired,
            },
          },
          ...metaWithoutEvidence,
        };
        const required = ['status', 'items', 'confidence', 'needs_review'];
        fieldsMap[field.id] = { type: 'object', properties, required };
      }
    }
  }

  return {
    type: 'object',
    properties: {
      evidence: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: stringSchema,
            quote: stringSchema,
            location: stringSchema,
          },
          required: ['id', 'quote', 'location'],
        },
      },
      fields: {
        type: 'object',
        properties: fieldsMap,
        required: Object.keys(fieldsMap),
      },
    },
    required: ['evidence', 'fields'],
  };
}

export interface CodebookSupplementRow {
  readonly field: string;
  readonly section: string;
  readonly rq: string;
  readonly type: string;
  readonly question: string;
  readonly code: string;
  readonly label: string;
  readonly definition: string;
  readonly decisionRules: string;
}

export function extractCodebookSupplementRows(
  codebook: Codebook
): ReadonlyArray<CodebookSupplementRow> {
  const rows: CodebookSupplementRow[] = [];
  for (const f of codebook.fields) {
    const rules = (f.decision_rules ?? []).join(' | ');
    if (f.codes && f.codes.length > 0) {
      for (const c of f.codes) {
        rows.push({
          field: f.id,
          section: f.section,
          rq: f.rq,
          type: f.type,
          question: f.question,
          code: c.code,
          label: c.label,
          definition: c.definition,
          decisionRules: rules,
        });
      }
    } else if (f.item_fields) {
      for (const [subKey, subField] of Object.entries(f.item_fields)) {
        if (subField.codes && subField.codes.length > 0) {
          for (const c of subField.codes) {
            rows.push({
              field: `${f.id}.${subKey}`,
              section: f.section,
              rq: f.rq,
              type: `${f.type} (${subField.type})`,
              question: f.question,
              code: c.code,
              label: c.label,
              definition: c.definition,
              decisionRules: rules,
            });
          }
        } else {
          rows.push({
            field: `${f.id}.${subKey}`, section: f.section, rq: f.rq, type: `${f.type} (${subField.type})`,
            question: f.question, code: '—', label: subKey, definition: subField.definition ?? '', decisionRules: rules,
          });
        }
      }
    } else if (f.type === 'boolean' || f.type === 'free_text' || f.type === 'numeric') {
      rows.push({ field: f.id, section: f.section, rq: f.rq, type: f.type, question: f.question, code: '—', label: f.id, definition: '', decisionRules: rules });
    }
  }
  return rows;
}
