import type {
  CodebookDefinition,
  CodebookField as ContractCodebookField,
} from '@slr-magic/contracts';
import type { Codebook, CodebookField } from './codebook-types';
import type { EligibilityCriterion, ProtocolPrompts } from './protocol-version';

function toLabel(raw: string): string {
  return raw
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function mapContractFieldToIdeField(
  field: ContractCodebookField
): CodebookField {
  if (field.type === 'enum' || field.type === 'multi_enum') {
    const rawValues =
      field.enumValues && field.enumValues.length > 0
        ? field.enumValues
        : ['YES', 'NO', 'NR'];
    return {
      id: field.key,
      section: 'extracted_variables',
      rq: 'RQ1',
      type: field.type === 'enum' ? 'single_choice' : 'multi_choice',
      question: field.description,
      codes: rawValues.map((val) => {
        const pretty = toLabel(val);
        return {
          code: val,
          label: pretty && pretty !== val ? pretty : `${field.label}: ${val}`,
          definition: `${field.label}: ${val}`,
        };
      }),
    };
  }

  if (field.type === 'boolean') {
    return {
      id: field.key,
      section: 'extracted_variables',
      rq: 'RQ1',
      type: 'single_choice',
      question: field.description,
      codes: [
        { code: 'TRUE', label: 'True', definition: `${field.label} is true.` },
        { code: 'FALSE', label: 'False', definition: `${field.label} is false.` },
        { code: 'NR', label: 'Not Reported', definition: 'Not reported in paper.' },
      ],
    };
  }

  if (field.type === 'number_with_unit') {
    return {
      id: field.key,
      section: 'quantitative_measurements',
      rq: 'RQ1',
      type: 'measurement',
      question: field.description,
      item_fields: {
        value: { type: 'text', definition: `Numeric value (${field.unit ?? 'unit'})` },
        unit: { type: 'text', definition: `Unit (expected: ${field.unit ?? 'any'})` },
        location: { type: 'evidence_ref', definition: 'Page/section quote anchor' },
      },
    };
  }

  return {
    id: field.key,
    section: 'qualitative_evidence',
    rq: 'RQ1',
    type: 'item_list',
    question: field.description,
    item_fields: {
      value: { type: 'text', definition: field.label },
      location: { type: 'evidence_ref', definition: 'Page/section quote anchor' },
    },
  };
}

export function convertContractsCodebookToIdeCodebook(
  def: CodebookDefinition,
  meta: {
    readonly codebookId: string;
    readonly unitOfAnalysis: string;
    readonly globalRules?: readonly string[];
  }
): Codebook {
  return {
    codebook_id: meta.codebookId.trim() || 'custom_codebook',
    version: def.version,
    status: 'ACTIVE',
    unit_of_analysis: meta.unitOfAnalysis.trim() || 'Included primary study',
    global_rules:
      meta.globalRules && meta.globalRules.length > 0
        ? [...meta.globalRules]
        : [
            'Extract only explicitly reported evidence; use NR when unstated.',
            'Anchor every extracted claim to verbatim [Page N] quotes.',
          ],
    fields: def.fields.map(mapContractFieldToIdeField),
  };
}

export function toContractFieldKey(rawId: string): string {
  const cleaned = rawId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return 'field';
  return /^[a-z]/.test(cleaned) ? cleaned : `f_${cleaned}`;
}

export function convertIdeCodebookToContractsCodebook(
  codebook: Codebook
): CodebookDefinition {
  return {
    version: codebook.version,
    fields: codebook.fields.map((f) => {
      const key = toContractFieldKey(f.id);
      const label = toLabel(f.id) || f.id;
      if (f.type === 'single_choice' || f.type === 'multi_choice') {
        return {
          key,
          label,
          description: f.question,
          type: f.type === 'single_choice' ? 'enum' : 'multi_enum',
          required: false,
          enumValues: f.codes ? f.codes.map((c) => c.code) : ['NR'],
          requireQuoteGrounding: true,
        };
      }
      if (f.type === 'measurement' || f.type === 'numeric') {
        return {
          key,
          label,
          description: f.question,
          type: 'number_with_unit',
          required: false,
          requireQuoteGrounding: true,
        };
      }
      if (f.type === 'boolean') {
        return {
          key,
          label,
          description: f.question,
          type: 'boolean',
          required: false,
          requireQuoteGrounding: false,
        };
      }
      if (f.type === 'free_text') {
        return {
          key,
          label,
          description: f.question,
          type: 'string',
          required: false,
          requireQuoteGrounding: false,
        };
      }
      return {
        key,
        label,
        description: f.question,
        type: 'quote_anchored_text',
        required: false,
        requireQuoteGrounding: true,
      };
    }),
  };
}

export function buildDefaultStagePromptsForDomain(input: {
  readonly domainContext: string;
  readonly researchQuestions: ReadonlyArray<{ readonly id: string; readonly question: string }>;
  readonly criteria: ReadonlyArray<EligibilityCriterion>;
}): ProtocolPrompts {
  const rqBlock =
    input.researchQuestions.length > 0
      ? input.researchQuestions.map((r) => `- ${r.id}: ${r.question}`).join('\n')
      : '- RQ1: Primary systematic review research question';
  const criteriaBlock =
    input.criteria.length > 0
      ? input.criteria
          .map((c) => `- ${c.code} (${c.stage}): ${c.title} — Exclude if: ${c.excludeIf}`)
          .join('\n')
      : '- EC1: Exclude if outside review scope.';

  return {
    stage1: {
      systemPrompt: `You are an impartial systematic review assistant for domain "${input.domainContext}". Screen title & abstract strictly against criteria and return valid JSON only.\n\nResearch Questions:\n${rqBlock}\n\nCriteria:\n${criteriaBlock}`,
      userPrompt: 'Assess the candidate title and abstract. Return a non-authoritative JSON proposal with verbatim quote evidence.\n\nTitle: {{title}}\nAuthors: {{authors}}\nYear: {{year}}\nAbstract: {{abstract}}',
    },
    stage2: {
      systemPrompt: `You are an impartial systematic review assistant for domain "${input.domainContext}". Screen the full-text [Page N] document against criteria and return valid JSON with verbatim quotes.\n\nResearch Questions:\n${rqBlock}\n\nCriteria:\n${criteriaBlock}`,
      userPrompt: 'Evaluate eligibility against full text. Cite [Page N] and exact verbatim quotes.\n\nTitle: {{title}}\nFull Text:\n{{full_text}}',
    },
    stage3: {
      systemPrompt: `You are an impartial quality appraisal assistant for domain "${input.domainContext}". Score each rubric item strictly from explicit [Page N] evidence and return JSON.`,
      userPrompt: 'Score quality appraisal criteria with verbatim quote grounding.\n\nTitle: {{title}}\nFull Text:\n{{full_text}}',
    },
    stage4: {
      systemPrompt: `You are a structured data extraction assistant for domain "${input.domainContext}". Follow the codebook rules strictly and output valid JSON with [Page N] verbatim quotes.\n\n{{codebook_rendered}}`,
      userPrompt: 'Extract all codebook fields accurately using only explicitly reported evidence.\n\nTitle: {{title}}\nFull Text:\n{{full_text}}',
    },
  };
}
