import type { ResearchQuestionItem, ReviewType } from '@/domain/project/workflow-config';
import type { Codebook } from './codebook-types';
import type { EligibilityCriterion, ProtocolPrompts, QaThresholds } from './protocol-version';
import { type QaRubricItem, renderQaRubricIntoStage3Prompt } from './qa-rubric-policy';

export type StarterTemplateId =
  | 'blank_generic'
  | 'pico_clinical'
  | 'cs_engineering'
  | 'social_science'
  | 'legacy_docs_seed';

export interface StarterTemplateSummary {
  readonly id: StarterTemplateId;
  readonly name: string;
  readonly category: string;
  readonly description: string;
  readonly defaultReviewType: ReviewType;
  readonly criteriaCount: number;
  readonly qaCount: number;
  readonly codebookFieldCount: number;
}

export const STARTER_TEMPLATE_SUMMARIES: ReadonlyArray<StarterTemplateSummary> = [
  {
    id: 'blank_generic',
    name: 'Blank Generic Review',
    category: 'General',
    description: 'Clean domain-neutral starter with 3 eligibility criteria, 4 QA items, and 3 starter codebook fields.',
    defaultReviewType: 'SYSTEMATIC_REVIEW',
    criteriaCount: 3,
    qaCount: 4,
    codebookFieldCount: 3,
  },
  {
    id: 'pico_clinical',
    name: 'PICO / Risk of Bias',
    category: 'Biomedical & Clinical',
    description: 'Population, Intervention, Comparator, Outcome criteria with 6 Risk-of-Bias / CASP QA items and clinical codebook.',
    defaultReviewType: 'SYSTEMATIC_REVIEW',
    criteriaCount: 5,
    qaCount: 6,
    codebookFieldCount: 4,
  },
  {
    id: 'cs_engineering',
    name: 'CS & Engineering Systems',
    category: 'Computing & Engineering',
    description: 'Artifact, baseline, and runtime evaluation criteria with 6 empirical engineering QA items and systems codebook.',
    defaultReviewType: 'SYSTEMATIC_REVIEW',
    criteriaCount: 5,
    qaCount: 6,
    codebookFieldCount: 4,
  },
  {
    id: 'social_science',
    name: 'Social Sciences & Policy',
    category: 'Social Sciences',
    description: 'Empirical study, setting, and policy-analysis criteria with 5 MMAT QA items and qualitative/quantitative codebook.',
    defaultReviewType: 'SCOPING_REVIEW',
    criteriaCount: 4,
    qaCount: 5,
    codebookFieldCount: 4,
  },
  {
    id: 'legacy_docs_seed',
    name: 'Reference Example: Edge Digital Twin (docs/)',
    category: 'Reference Seed',
    description: 'Loads the original repository specification from docs/prompts_v2/ and docs/codebook_v1.json.',
    defaultReviewType: 'SYSTEMATIC_REVIEW',
    criteriaCount: 9,
    qaCount: 8,
    codebookFieldCount: 18,
  },
];

export interface StarterTemplateBlueprint {
  readonly criteria: ReadonlyArray<EligibilityCriterion>;
  readonly qaItems: ReadonlyArray<QaRubricItem>;
  readonly qaThresholds: QaThresholds;
  readonly codebook: Codebook;
  readonly prompts: ProtocolPrompts;
  readonly changeNote: string;
}

function buildGenericPrompts(params: {
  readonly domainContext: string;
  readonly researchQuestions: ReadonlyArray<ResearchQuestionItem>;
  readonly criteria: ReadonlyArray<EligibilityCriterion>;
  readonly qaItems: ReadonlyArray<QaRubricItem>;
}): ProtocolPrompts {
  const rqBlock = params.researchQuestions.length > 0
    ? `\nResearch Questions:\n${params.researchQuestions.map((r) => `- ${r.id}: ${r.text}`).join('\n')}`
    : '';
  const s1Criteria = params.criteria
    .filter((c) => c.stage === 'STAGE_1_TA' || c.stage === 'STAGE_1_2_BOTH')
    .map((c) => `- ${c.code}: ${c.title} — Exclude if: ${c.excludeIf}`)
    .join('\n');
  const s2Criteria = params.criteria
    .filter((c) => c.stage === 'STAGE_2_FT' || c.stage === 'STAGE_1_2_BOTH')
    .map((c) => `- ${c.code}: ${c.title} — Exclude if: ${c.excludeIf}`)
    .join('\n');
  const stage3Base = `You are a systematic literature review quality appraisal assistant for "${params.domainContext}".${rqBlock}\nScore each QA item with verbatim [Page N] quotes.`;
  return {
    stage1: {
      systemPrompt: `You are a Stage 1 Title/Abstract screening assistant for "${params.domainContext}".${rqBlock}\n\nStage 1 Exclusion Criteria:\n${s1Criteria || '- Evaluate title and abstract relevance.'}\n\nEvaluate eligibility strictly from title and abstract. Return valid JSON matching the response schema.`,
      userPrompt: 'Screen this record using its title and abstract:\nTitle: {{title}}\nAuthors: {{authors}}\nYear: {{year}}\nAbstract: {{abstract}}',
    },
    stage2: {
      systemPrompt: `You are a Stage 2 Full-Text eligibility assistant for "${params.domainContext}".${rqBlock}\n\nStage 2 Exclusion Criteria:\n${s2Criteria || '- Evaluate full-text eligibility.'}\n\nCite verbatim [Page N] quotes for every violated criterion. Return valid JSON matching the response schema.`,
      userPrompt: 'Evaluate full-text eligibility for:\nTitle: {{title}}\nFull Text:\n{{full_text}}',
    },
    stage3: {
      systemPrompt: renderQaRubricIntoStage3Prompt(stage3Base, params.qaItems),
      userPrompt: 'Perform Stage 3 quality appraisal for:\nTitle: {{title}}\nFull Text:\n{{full_text}}',
    },
    stage4: {
      systemPrompt: `You are a Stage 4 structured data extraction coder for "${params.domainContext}".${rqBlock}\nFollow the codebook rules strictly and cite verbatim [Page N] quotes.\n\n{{codebook_rendered}}`,
      userPrompt: 'Extract structured data according to the codebook for:\nTitle: {{title}}\nFull Text:\n{{full_text}}',
    },
  };
}

export function buildStarterTemplateBlueprint(
  templateId: Exclude<StarterTemplateId, 'legacy_docs_seed'>,
  options?: {
    readonly domainContext?: string;
    readonly researchQuestions?: ReadonlyArray<ResearchQuestionItem>;
  }
): StarterTemplateBlueprint {
  const domainContext = options?.domainContext?.trim() || 'general';
  const researchQuestions = options?.researchQuestions ?? [];

  if (templateId === 'pico_clinical') {
    const qaItems: QaRubricItem[] = [
      { code: 'QA-1', title: 'Clear research objective & PICO framing', rubric: '1.0 if population, intervention, comparator, and outcomes are explicitly defined; 0.5 if partial; 0.0 if unclear.' },
      { code: 'QA-2', title: 'Randomization / allocation concealment', rubric: '1.0 if sequence generation and concealment are clearly described; 0.5 if stated without detail; 0.0 if absent or non-randomized.' },
      { code: 'QA-3', title: 'Blinding of participants & assessors', rubric: '1.0 if outcome assessors (and participants where feasible) were blinded; 0.5 if partial; 0.0 if unblinded/not reported.' },
      { code: 'QA-4', title: 'Completeness of outcome data', rubric: '1.0 if attrition <15% or intention-to-treat analysis is used; 0.5 if moderate missingness explained; 0.0 if high unexplained loss.' },
      { code: 'QA-5', title: 'Selective reporting & protocol fidelity', rubric: '1.0 if pre-specified outcomes are reported completely; 0.5 if minor deviations; 0.0 if selective outcome reporting.' },
      { code: 'QA-6', title: 'Statistical power & precision', rubric: '1.0 if sample size justification and confidence intervals are provided; 0.5 if partial; 0.0 if missing.' },
    ];
    const criteria: EligibilityCriterion[] = [
      { code: 'EC-1', stage: 'STAGE_1_2_BOTH', title: 'Non-primary or non-English publication', excludeIf: 'Review, editorial, commentary, conference abstract without full methods, or not written in English.' },
      { code: 'EC-2', stage: 'STAGE_1_TA', title: 'Out-of-scope population', excludeIf: 'Study does not investigate the target clinical population defined in the protocol.' },
      { code: 'EC-3', stage: 'STAGE_1_2_BOTH', title: 'Wrong intervention or exposure', excludeIf: 'Target clinical intervention, diagnostic test, or exposure is absent.' },
      { code: 'EC-4', stage: 'STAGE_2_FT', title: 'Missing comparator or baseline', excludeIf: 'No control group, baseline measurement, or comparator arm reported.' },
      { code: 'EC-5', stage: 'STAGE_2_FT', title: 'No quantitative clinical outcome', excludeIf: 'Primary clinical outcome metrics are neither measured nor reported.' },
    ];
    return {
      criteria,
      qaItems,
      qaThresholds: { highMin: 4.5, moderateMin: 3.0 },
      codebook: {
        codebook_id: 'pico_clinical_v1',
        version: '1.0.0',
        unit_of_analysis: 'Included clinical primary study',
        global_rules: ['Extract only explicitly reported clinical evidence with [Page N] quotes.'],
        fields: [
          { id: 'population_group', section: 'PICO', rq: 'RQ1', type: 'single_choice', question: 'What clinical population group was studied?', codes: [{ code: 'adult', label: 'Adult cohort', definition: 'Adult patients >= 18 years' }, { code: 'pediatric', label: 'Pediatric cohort', definition: 'Pediatric patients < 18 years' }, { code: 'mixed', label: 'Mixed age cohort', definition: 'Both adult and pediatric participants' }] },
          { id: 'intervention_type', section: 'PICO', rq: 'RQ1', type: 'multi_choice', question: 'Which intervention or diagnostic modalities were evaluated?', codes: [{ code: 'pharmacologic', label: 'Pharmacologic therapy', definition: 'Drug or biologic administration' }, { code: 'biomarker', label: 'Diagnostic biomarker', definition: 'Serum, genetic, or imaging biomarker' }, { code: 'behavioral', label: 'Behavioral / care pathway', definition: 'Non-pharmacologic clinical workflow' }] },
          { id: 'study_design', section: 'Methods', rq: 'RQ2', type: 'single_choice', question: 'What primary study design was used?', codes: [{ code: 'rct', label: 'Randomized controlled trial', definition: 'Prospective randomized clinical trial' }, { code: 'cohort', label: 'Observational cohort', definition: 'Prospective or retrospective cohort study' }, { code: 'case_control', label: 'Case-control study', definition: 'Matched or unmatched case-control design' }] },
          { id: 'primary_outcomes', section: 'Outcomes', rq: 'RQ2', type: 'measurement', question: 'Extract primary clinical outcome effect sizes and sample sizes.', item_fields: { outcome_name: { type: 'text', definition: 'Outcome measure' }, effect_value: { type: 'text', definition: 'Reported value and CI' }, evidence_quote: { type: 'evidence_ref', definition: 'Verbatim quote with [Page N]' } } },
        ],
      },
      prompts: buildGenericPrompts({ domainContext, researchQuestions, criteria, qaItems }),
      changeNote: 'Initialized from PICO / Risk of Bias starter template',
    };
  }

  if (templateId === 'cs_engineering') {
    const qaItems: QaRubricItem[] = [
      { code: 'QA-1', title: 'Problem statement & system requirements', rubric: '1.0 if problem, assumptions, and constraints are explicitly stated; 0.5 if partial; 0.0 if vague.' },
      { code: 'QA-2', title: 'Architecture & implementation transparency', rubric: '1.0 if components, parameters, and workflow are reproducible; 0.5 if high-level only; 0.0 if opaque.' },
      { code: 'QA-3', title: 'Baseline or ablation comparison', rubric: '1.0 if compared against strong baselines or ablations; 0.5 if simple baseline; 0.0 if no comparison.' },
      { code: 'QA-4', title: 'Dataset & benchmark validity', rubric: '1.0 if public or well-documented datasets/testbeds are used; 0.5 if synthetic only; 0.0 if unspecified.' },
      { code: 'QA-5', title: 'Quantitative metrics & statistical rigor', rubric: '1.0 if variance, hardware, or significance is reported; 0.5 if point estimates only; 0.0 if qualitative only.' },
      { code: 'QA-6', title: 'Threats to validity & limitations', rubric: '1.0 if limitations and failure modes are explicitly discussed; 0.5 if brief; 0.0 if omitted.' },
    ];
    const criteria: EligibilityCriterion[] = [
      { code: 'EC-1', stage: 'STAGE_1_2_BOTH', title: 'Non-primary or short position paper', excludeIf: 'Survey, secondary study, tutorial, workshop poster without evaluation, or non-English.' },
      { code: 'EC-2', stage: 'STAGE_1_TA', title: 'Out-of-scope computing domain', excludeIf: 'Topic falls outside the target computing or engineering scope.' },
      { code: 'EC-3', stage: 'STAGE_1_2_BOTH', title: 'No implemented artifact or system', excludeIf: 'Purely conceptual framework without prototype, algorithm, or empirical implementation.' },
      { code: 'EC-4', stage: 'STAGE_2_FT', title: 'No empirical evaluation or benchmark', excludeIf: 'Lacks quantitative experiments, benchmarks, or case-study measurements.' },
      { code: 'EC-5', stage: 'STAGE_2_FT', title: 'Insufficient methodological detail', excludeIf: 'Methods or experimental setup cannot be verified from the full text.' },
    ];
    return {
      criteria,
      qaItems,
      qaThresholds: { highMin: 4.5, moderateMin: 3.0 },
      codebook: {
        codebook_id: 'cs_engineering_v1',
        version: '1.0.0',
        unit_of_analysis: 'Included engineering primary study',
        global_rules: ['Extract only verified technical facts backed by verbatim [Page N] quotes.'],
        fields: [
          { id: 'system_category', section: 'Architecture', rq: 'RQ1', type: 'single_choice', question: 'What primary system category does the study implement?', codes: [{ code: 'ml_model', label: 'Machine learning pipeline', definition: 'Trained predictive or generative model' }, { code: 'distributed', label: 'Distributed / edge system', definition: 'Multi-node or edge runtime architecture' }, { code: 'tooling', label: 'Developer / analysis tool', definition: 'Static/dynamic analysis or IDE tooling' }] },
          { id: 'evaluation_method', section: 'Evaluation', rq: 'RQ2', type: 'multi_choice', question: 'Which evaluation methodologies were used?', codes: [{ code: 'benchmark', label: 'Controlled benchmark', definition: 'Standardized dataset or microbenchmark' }, { code: 'testbed', label: 'Hardware / physical testbed', definition: 'Measured on physical hardware deployment' }, { code: 'user_study', label: 'Empirical user study', definition: 'Human-subject or practitioner evaluation' }] },
          { id: 'datasets_used', section: 'Evaluation', rq: 'RQ2', type: 'item_list', question: 'List datasets or benchmarks evaluated.', item_fields: { dataset_name: { type: 'text', definition: 'Dataset or testbed name' }, is_public: { type: 'boolean', definition: 'Publicly available?' }, evidence_quote: { type: 'evidence_ref', definition: 'Verbatim quote with [Page N]' } } },
          { id: 'reported_metrics', section: 'Performance', rq: 'RQ3', type: 'measurement', question: 'Extract headline performance metrics with units and hardware context.', item_fields: { metric_name: { type: 'text', definition: 'Metric (e.g. F1, latency ms)' }, metric_value: { type: 'text', definition: 'Measured value and unit' }, evidence_quote: { type: 'evidence_ref', definition: 'Verbatim quote with [Page N]' } } },
        ],
      },
      prompts: buildGenericPrompts({ domainContext, researchQuestions, criteria, qaItems }),
      changeNote: 'Initialized from CS & Engineering Systems starter template',
    };
  }

  if (templateId === 'social_science') {
    const qaItems: QaRubricItem[] = [
      { code: 'QA-1', title: 'Clarity of research questions', rubric: '1.0 if research questions are explicit and aligned with design; 0.5 if implicit; 0.0 if absent.' },
      { code: 'QA-2', title: 'Sampling & participant representativeness', rubric: '1.0 if sampling strategy and response rates are justified; 0.5 if partial; 0.0 if convenience/unexplained.' },
      { code: 'QA-3', title: 'Measurement & instrument validity', rubric: '1.0 if validated instruments or coding triangulation were used; 0.5 if partial; 0.0 if unvalidated.' },
      { code: 'QA-4', title: 'Analytical rigor & reflexivity', rubric: '1.0 if confounding or researcher bias is addressed systematically; 0.5 if brief; 0.0 if absent.' },
      { code: 'QA-5', title: 'Policy / contextual transferability', rubric: '1.0 if scope conditions and limitations are clearly articulated; 0.5 if partial; 0.0 if omitted.' },
    ];
    const criteria: EligibilityCriterion[] = [
      { code: 'EC-1', stage: 'STAGE_1_2_BOTH', title: 'Non-empirical commentary or opinion', excludeIf: 'Editorial, book review, essay, or opinion piece without empirical data.' },
      { code: 'EC-2', stage: 'STAGE_1_TA', title: 'Out-of-scope population or setting', excludeIf: 'Does not examine the target social group, institution, or policy actors.' },
      { code: 'EC-3', stage: 'STAGE_2_FT', title: 'Outside geographic or policy scope', excludeIf: 'Context falls outside the eligible jurisdictions or timeframe.' },
      { code: 'EC-4', stage: 'STAGE_2_FT', title: 'Missing primary data or policy analysis', excludeIf: 'No primary qualitative, quantitative, or mixed-methods evidence presented.' },
    ];
    return {
      criteria,
      qaItems,
      qaThresholds: { highMin: 4.0, moderateMin: 2.5 },
      codebook: {
        codebook_id: 'social_science_v1',
        version: '1.0.0',
        unit_of_analysis: 'Included empirical social science study',
        global_rules: ['Ground every thematic or quantitative code in verbatim [Page N] quotes.'],
        fields: [
          { id: 'methodology_type', section: 'Design', rq: 'RQ1', type: 'single_choice', question: 'What empirical methodology was used?', codes: [{ code: 'qualitative', label: 'Qualitative inquiry', definition: 'Interviews, ethnography, or thematic analysis' }, { code: 'quantitative', label: 'Quantitative survey / econometrics', definition: 'Statistical modeling or survey analysis' }, { code: 'mixed', label: 'Mixed methods', definition: 'Combined qualitative and quantitative data' }] },
          { id: 'policy_domain', section: 'Context', rq: 'RQ1', type: 'multi_choice', question: 'Which policy or social domains are addressed?', codes: [{ code: 'education', label: 'Education & workforce', definition: 'Schools, universities, or training policy' }, { code: 'governance', label: 'Public governance', definition: 'Regulation, public administration, or civic policy' }, { code: 'health_equity', label: 'Health & social equity', definition: 'Public health access or welfare programs' }] },
          { id: 'geographic_scope', section: 'Context', rq: 'RQ2', type: 'item_list', question: 'List countries or regions studied.', item_fields: { region: { type: 'text', definition: 'Country or region name' }, evidence_quote: { type: 'evidence_ref', definition: 'Verbatim quote with [Page N]' } } },
          { id: 'stakeholder_outcomes', section: 'Findings', rq: 'RQ2', type: 'measurement', question: 'Extract reported stakeholder outcomes or policy impacts.', item_fields: { outcome_summary: { type: 'text', definition: 'Reported finding' }, evidence_quote: { type: 'evidence_ref', definition: 'Verbatim quote with [Page N]' } } },
        ],
      },
      prompts: buildGenericPrompts({ domainContext, researchQuestions, criteria, qaItems }),
      changeNote: 'Initialized from Social Sciences & Policy starter template',
    };
  }

  const qaItems: QaRubricItem[] = [
    { code: 'QA-1', title: 'Clear research objective', rubric: '1.0 if aims and questions are clearly stated; 0.5 if partial; 0.0 if unclear.' },
    { code: 'QA-2', title: 'Appropriate study design', rubric: '1.0 if design fits the research question; 0.5 if partial; 0.0 if inappropriate.' },
    { code: 'QA-3', title: 'Transparent data & methods', rubric: '1.0 if data collection and analysis are reproducible; 0.5 if partial; 0.0 if opaque.' },
    { code: 'QA-4', title: 'Limitations & validity addressed', rubric: '1.0 if biases and limitations are explicitly discussed; 0.5 if brief; 0.0 if omitted.' },
  ];
  const criteria: EligibilityCriterion[] = [
    { code: 'EC-1', stage: 'STAGE_1_2_BOTH', title: 'Non-primary or non-English study', excludeIf: 'Secondary review, editorial, abstract-only, or not written in English.' },
    { code: 'EC-2', stage: 'STAGE_1_TA', title: 'Out-of-scope topic', excludeIf: 'Study does not address the core topic defined in the review protocol.' },
    { code: 'EC-3', stage: 'STAGE_2_FT', title: 'Insufficient empirical evidence', excludeIf: 'Full text lacks verifiable methods, data, or findings.' },
  ];
  return {
    criteria,
    qaItems,
    qaThresholds: { highMin: 3.0, moderateMin: 2.0 },
    codebook: {
      codebook_id: 'generic_review_v1',
      version: '1.0.0',
      unit_of_analysis: 'Included primary study',
      global_rules: ['Extract only explicitly reported evidence with verbatim [Page N] quotes.'],
      fields: [
        { id: 'study_design', section: 'Overview', rq: 'RQ1', type: 'single_choice', question: 'What is the primary study design?', codes: [{ code: 'empirical', label: 'Empirical study', definition: 'Primary quantitative or qualitative empirical data' }, { code: 'experimental', label: 'Experimental evaluation', definition: 'Controlled experiment or intervention' }, { code: 'case_study', label: 'Case study', definition: 'In-depth contextual case investigation' }] },
        { id: 'domain_context', section: 'Context', rq: 'RQ1', type: 'multi_choice', question: 'Which application contexts are covered?', codes: [{ code: 'applied', label: 'Applied / field setting', definition: 'Real-world operational deployment' }, { code: 'laboratory', label: 'Laboratory / controlled setting', definition: 'Simulated or lab environment' }] },
        { id: 'key_findings', section: 'Findings', rq: 'RQ2', type: 'measurement', question: 'Extract primary findings and quantitative/qualitative metrics.', item_fields: { finding: { type: 'text', definition: 'Summary of reported finding' }, evidence_quote: { type: 'evidence_ref', definition: 'Verbatim quote with [Page N]' } } },
      ],
    },
    prompts: buildGenericPrompts({ domainContext, researchQuestions, criteria, qaItems }),
    changeNote: 'Initialized from Blank Generic Review starter template',
  };
}
