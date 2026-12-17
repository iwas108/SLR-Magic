import type { Result } from '../shared/result';
import { err, ok } from '../shared/result';

export type CodebookFieldType =
  | 'single_choice'
  | 'multi_choice'
  | 'item_list'
  | 'measurement'
  | 'boolean'
  | 'free_text'
  | 'numeric';

export type CodebookItemFieldType =
  | 'text'
  | 'boolean'
  | 'single_choice'
  | 'evidence_ref';

export interface CodebookCode {
  readonly code: string;
  readonly label: string;
  readonly definition: string;
  readonly include_examples?: ReadonlyArray<string>;
  readonly exclude_examples?: ReadonlyArray<string>;
}

export interface CodebookItemField {
  readonly type: CodebookItemFieldType;
  readonly definition?: string;
  readonly codes?: ReadonlyArray<CodebookCode>;
}

export interface CodebookField {
  readonly id: string;
  readonly section: string;
  readonly rq: string;
  readonly type: CodebookFieldType;
  readonly question: string;
  readonly codes?: ReadonlyArray<CodebookCode>;
  readonly item_fields?: Readonly<Record<string, CodebookItemField>>;
  readonly decision_rules?: ReadonlyArray<string>;
  readonly consistency?: ReadonlyArray<string>;
  readonly tier_order_low_to_high?: ReadonlyArray<string>;
  readonly derived?: ReadonlyArray<string> | Readonly<Record<string, string>>;
}

export interface CodebookDerivedVariable {
  readonly id: string;
  readonly rule: string;
}

export interface Codebook {
  readonly codebook_id: string;
  readonly version: string;
  readonly status?: string;
  readonly created_at?: string;
  readonly unit_of_analysis: string;
  readonly global_rules: ReadonlyArray<string>;
  readonly fields: ReadonlyArray<CodebookField>;
  readonly derived_variables?: ReadonlyArray<CodebookDerivedVariable>;
  readonly content_sha256?: string;
}

export interface Stage4ResponseSchema {
  readonly type: 'object';
  readonly properties: {
    readonly evidence: Record<string, unknown>;
    readonly fields: {
      readonly type: 'object';
      readonly properties: Record<string, Record<string, unknown>>;
      readonly required: ReadonlyArray<string>;
    };
  };
  readonly required: readonly ['evidence', 'fields'];
  readonly [key: string]: unknown;
}

function validateCodes(
  codes: ReadonlyArray<CodebookCode>,
  fieldId: string
): Result<null> {
  const seenCodes = new Set<string>();
  for (const codeItem of codes) {
    const trimmedCode = codeItem.code.trim();
    const trimmedLabel = codeItem.label.trim();
    if (!trimmedCode || !trimmedLabel) {
      return err(
        'VALIDATION_ERROR',
        `Choice field "${fieldId}" contains a code without code or label.`
      );
    }
    if (trimmedCode === 'code' || trimmedLabel === trimmedCode) {
      return err(
        'VALIDATION_ERROR',
        `Field "${fieldId}" contains placeholder code "${trimmedCode}" (label "${trimmedLabel}").`
      );
    }
    if (seenCodes.has(codeItem.code)) {
      return err(
        'VALIDATION_ERROR',
        `Duplicate code "${codeItem.code}" in field "${fieldId}".`
      );
    }
    seenCodes.add(codeItem.code);
  }
  return ok(null);
}

const VALID_FIELD_TYPES: ReadonlyArray<CodebookFieldType> = [
  'single_choice',
  'multi_choice',
  'item_list',
  'measurement',
  'boolean',
  'free_text',
  'numeric',
];

export function validateCodebook(codebook: Codebook): Result<Codebook> {
  if (!codebook.version.trim() || !codebook.codebook_id.trim()) {
    return err(
      'VALIDATION_ERROR',
      'Codebook version and codebook_id are required.'
    );
  }
  if (!codebook.unit_of_analysis.trim()) {
    return err(
      'VALIDATION_ERROR',
      'Codebook unit_of_analysis must be non-empty.'
    );
  }
  if (codebook.global_rules.length === 0) {
    return err(
      'VALIDATION_ERROR',
      'Codebook must define at least one global rule.'
    );
  }
  if (codebook.fields.length === 0) {
    return err('VALIDATION_ERROR', 'Codebook must define at least one field.');
  }

  const seenFieldIds = new Set<string>();
  for (const field of codebook.fields) {
    if (!field.id.trim() || !field.section.trim() || !field.question.trim()) {
      return err(
        'VALIDATION_ERROR',
        `Codebook field "${field.id || '<unnamed>'}" is missing id, section, or question.`
      );
    }
    if (seenFieldIds.has(field.id)) {
      return err(
        'VALIDATION_ERROR',
        `Duplicate codebook field id "${field.id}".`
      );
    }
    seenFieldIds.add(field.id);

    if (!VALID_FIELD_TYPES.includes(field.type)) {
      return err(
        'VALIDATION_ERROR',
        `Codebook field "${field.id}" has unsupported type "${String(field.type)}".`
      );
    }

    if (field.type === 'single_choice' || field.type === 'multi_choice') {
      if (!field.codes || field.codes.length === 0) {
        return err(
          'VALIDATION_ERROR',
          `Choice field "${field.id}" must define at least one code.`
        );
      }
      const codeCheck = validateCodes(field.codes, field.id);
      if (!codeCheck.ok) return codeCheck;
    } else if (field.type === 'boolean' || field.type === 'free_text' || field.type === 'numeric') {
      // Scalar types do not require codes or item_fields.
    } else if (
      !field.item_fields ||
      Object.keys(field.item_fields).length === 0
    ) {
      return err(
        'VALIDATION_ERROR',
        `Field "${field.id}" of type "${field.type}" must define item_fields.`
      );
    } else {
      for (const [subKey, subField] of Object.entries(field.item_fields)) {
        if (subField.codes && subField.codes.length > 0) {
          const subCheck = validateCodes(subField.codes, `${field.id}.${subKey}`);
          if (!subCheck.ok) return subCheck;
        }
      }
    }
  }

  return ok(codebook);
}
