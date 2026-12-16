import { describe, expect, it } from 'vitest';
import {
  convertContractsCodebookToIdeCodebook,
  convertIdeCodebookToContractsCodebook,
  toContractFieldKey,
} from '../protocol/contracts-codebook-adapter';
import { buildDynamicStage2Schema } from '../protocol/stage-schema-builder';
import {
  isLegacyRmnCodebook,
  validateProjectWorkflowConfig,
} from '../project/workflow-config';
import { validateModelProfileInput } from '../llm/model-profile-policy';
import { computeModelConsistencyReport } from '../validation/model-consistency';
import { classifyPaperForTrackB } from '../hitl/hitl-governance';
import { deriveSearchDateSummary } from '../reporting/prisma-helpers';
import { parseAndValidateStage2Response } from '../screening/stage2-validator';
import {
  evaluateArithmeticOrPropositionalRule,
  evaluateProtocolConsistencyRules,
  isEdgeDtCodebook,
} from '../coding/generic-consistency-dsl';
import { isStage4FieldMeasurement } from '../coding/types';

describe('R8 Consistency, DSL & Edge-Case Coverage', () => {
  it('computes inter-model consistency with zero quotes and zero paper overlap', () => {
    const report = computeModelConsistencyReport({
      modelProfileIds: ['m1', 'm2'],
      proposals: [
        {
          paperId: 'p1',
          modelProfileId: 'm1',
          decision: 'INCLUDE',
          schemaValid: true,
          groundingStatus: 'VERIFIED' as const,
          verifiedQuoteCount: 0,
          totalQuoteCount: 0,
          costUsd: 0,
          durationMs: 100,
        },
        {
          paperId: 'p2',
          modelProfileId: 'm2',
          decision: 'EXCLUDE',
          schemaValid: false,
          groundingStatus: 'VERIFIED' as const,
          verifiedQuoteCount: 0,
          totalQuoteCount: 0,
          costUsd: 0,
          durationMs: 200,
        },
      ],
    });
    expect(report.overallQuoteGroundingRate).toBe(0);
    expect(report.percentAgreement).toBe(0);
    expect(report.pairwiseAgreement[0]?.agreementRate).toBe(0);
  });

  it('covers classifyPaperForTrackB minModels, deriveSearchDateSummary, Stage 2 validator, and generic DSL branches', () => {
    const trackB = classifyPaperForTrackB({
      paperId: 'p1',
      proposals: [
        { modelProfileId: 'm1', decision: 'INCLUDE', schemaValid: true, groundingStatus: 'VERIFIED' },
        { modelProfileId: 'm2', decision: 'INCLUDE', schemaValid: true, groundingStatus: 'VERIFIED' },
      ],
      minModels: 3,
    });
    expect(trackB.category).toBe('INSUFFICIENT_MODELS');

    const dateSummary = deriveSearchDateSummary([
      { sourceDb: 'PubMed', prismaColumn: 'DATABASES', searchDate: '2026-01-10' },
      { sourceDb: 'Snowball', prismaColumn: 'OTHER_METHODS', searchDate: '2026-01-10' },
      { sourceDb: '', prismaColumn: 'OTHER_METHODS', searchDate: '2026-01-10' },
      { sourceDb: 'Bad', prismaColumn: 'DATABASES', searchDate: 'not-a-date' },
    ]);
    expect(dateSummary).toContain('10 Jan 2026');

    const legacyS2 = parseAndValidateStage2Response(JSON.stringify({ criteria: {} }));
    expect(legacyS2.ok).toBe(false);

    const dynS2Schema = buildDynamicStage2Schema([
      { code: 'EC-1', stage: 'STAGE_2_FT', title: 'Outcome', excludeIf: 'Missing outcome' },
    ]);
    const dynS2Valid = parseAndValidateStage2Response(
      JSON.stringify({
        criteria: {
          EC1: { reasoning: 'Has outcome.', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        },
      }),
      { schema: dynS2Schema }
    );
    expect(dynS2Valid.ok).toBe(true);

    const dynS2Bad = parseAndValidateStage2Response(
      JSON.stringify({
        criteria: {
          EC1: { reasoning: 'Has outcome.', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        },
        twin_label: 123,
        hil: 'yes',
      }),
      { schema: dynS2Schema }
    );
    expect(dynS2Bad.ok).toBe(false);

    expect(isEdgeDtCodebook(undefined)).toBe(true);
    expect(isEdgeDtCodebook({ codebook_id: 'edge_dt_v1', fields: [] })).toBe(true);
    expect(isEdgeDtCodebook({ fields: [] })).toBe(true);
    expect(
      isEdgeDtCodebook({
        codebook_id: 'clinical_v1',
        fields: [{ id: 'study_design', section: 's', rq: 'RQ1', type: 'single_choice', question: 'q' }],
      })
    ).toBe(false);

    const payload = {
      evidence: [],
      fields: {
        items_nr: { status: 'NR' as const, items: [] },
        meas_nr: { status: 'NR' as const, value: '' },
      },
    };
    expect(evaluateArithmeticOrPropositionalRule('', payload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('meas_nr > 0', payload)).toBe(false);
  });

  it('covers contracts-codebook-adapter key edge cases and full generic DSL operators', () => {
    expect(toContractFieldKey('___')).toBe('field');
    expect(toContractFieldKey('123abc')).toBe('f_123abc');

    const ideCb = convertContractsCodebookToIdeCodebook(
      { version: '2.0.0', fields: [] },
      { codebookId: '', unitOfAnalysis: '', globalRules: ['Custom rule'] }
    );
    expect(ideCb.codebook_id).toBe('custom_codebook');
    expect(ideCb.unit_of_analysis).toBe('Included primary study');
    expect(ideCb.global_rules).toEqual(['Custom rule']);

    const contractsEdge = convertIdeCodebookToContractsCodebook({
      codebook_id: 'edge',
      version: '1.0.0',
      unit_of_analysis: 'Study',
      global_rules: [],
      fields: [
        {
          id: '___',
          section: 's',
          rq: 'RQ1',
          type: 'single_choice',
          question: 'Empty id?',
        },
      ],
    });
    expect(contractsEdge.fields[0]?.label).toBe('___');
    expect(contractsEdge.fields[0]?.enumValues).toEqual(['NR']);

    const dslPayload = {
      evidence: [],
      fields: {
        sample_n: { status: 'CODED' as const, value: '100' },
        items_coded: { status: 'CODED' as const, items: [] },
        items_nr: { status: 'NR' as const, items: [] },
        meas_nr: { status: 'NR' as const, value: '' },
      },
    };
    expect(evaluateArithmeticOrPropositionalRule('not (sample_n < 10)', dslPayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('sample_n >= 100 and sample_n <= 100', dslPayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('sample_n < 5 or sample_n == 100', dslPayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('sample_n != 0 <-> sample_n > 0', dslPayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('sample_n > 0 -> sample_n >= 10', dslPayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('items_coded > 0', dslPayload)).toBe(false);
    expect(evaluateArithmeticOrPropositionalRule('missing_field > 0', dslPayload)).toBe(false);

    expect(evaluateProtocolConsistencyRules(dslPayload, [])).toEqual([]);
    const flags = evaluateProtocolConsistencyRules(dslPayload, [
      { id: 'R1', description: 'Must be negative', expression: 'sample_n < 0', severity: 'ERROR' },
    ]);
    expect(flags).toHaveLength(1);
    expect(flags[0]?.rule).toBe('PROTOCOL_RULE_R1');
  });

  it('covers model-profile-policy, Stage4FieldMeasurement, empty consistency report, and workflow-config validation edges', () => {
    expect(validateModelProfileInput(null).ok).toBe(false);
    expect(validateModelProfileInput({ id: '', label: 'x', provider: 'OLLAMA', modelId: 'm' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p', label: 123, provider: 'OLLAMA', modelId: 'm' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p', label: 'x', provider: 123, modelId: 'm' }).ok).toBe(false);
    expect(validateModelProfileInput({ id: 'p', label: 'x', provider: 'OLLAMA', modelId: 123 }).ok).toBe(false);

    expect(isStage4FieldMeasurement(null as never)).toBe(false);
    expect(isStage4FieldMeasurement({ status: 'NR', items: [] })).toBe(false);
    expect(isStage4FieldMeasurement({ codes: ['RCT'] } as never)).toBe(false);
    expect(isStage4FieldMeasurement({ unit: 'mg/dL' } as never)).toBe(true);
    expect(isStage4FieldMeasurement({ single_run: true } as never)).toBe(true);

    const emptyConsistency = computeModelConsistencyReport({
      modelProfileIds: ['m1'],
      proposals: [],
    });
    expect(emptyConsistency.quoteGroundingScoreboard[0]?.meanDurationMs).toBe(0);

    expect(validateProjectWorkflowConfig(null).ok).toBe(false);
    expect(validateProjectWorkflowConfig({ reviewType: 'INVALID' }).ok).toBe(false);
    expect(validateProjectWorkflowConfig({ researchQuestions: 'bad' }).ok).toBe(false);
    expect(validateProjectWorkflowConfig({ researchQuestions: [null] }).ok).toBe(false);
    expect(validateProjectWorkflowConfig({ researchQuestions: [{ id: 1, text: 2 }] }).ok).toBe(false);
    expect(
      validateProjectWorkflowConfig({
        researchQuestions: [
          { id: 'RQ1', text: 'A' },
          { id: 'rq1', text: 'B' },
        ],
      }).ok
    ).toBe(false);

    expect(isLegacyRmnCodebook({ fields: [{ id: 'system_goal' }] })).toBe(true);
    expect(isLegacyRmnCodebook({ fields: [{ id: 'edge_hardware' }] })).toBe(true);
    expect(isLegacyRmnCodebook({ fields: [{ id: 'latency_reported' }] })).toBe(true);
    expect(isLegacyRmnCodebook({ fields: [{ id: 'twin_label' }] })).toBe(true);
  });
});
