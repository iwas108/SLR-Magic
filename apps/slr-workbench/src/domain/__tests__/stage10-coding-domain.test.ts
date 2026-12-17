import { describe, expect, it } from 'vitest';
import { addNewEvidenceToField, linkExistingEvidenceToField, unlinkEvidenceFromField } from '../coding/evidence-helpers';
import { evaluateCodingPayload, findIncompleteSubfields } from '../coding/evaluate';
import { generateCodingLongCsv, generateCodingWideCsv, generateEvidenceSupplementCsv, type CodingExportPaperRecord } from '../coding/exports';
import { findEvidenceDetails } from '../coding/exports-long-helpers';
import { buildCategoricalFieldMap, evaluateArithmeticOrPropositionalRule } from '../coding/generic-consistency-dsl';
import { countDraftContent } from '../coding/parse-stage4-text';
import { matchesCodingQueueFilter } from '../coding/queue-filters';
import { isStage4FieldMeasurement, type Stage4Payload } from '../coding/types';
import { validateCodingPayload, type CodebookDef } from '../coding/validate';
import { hasMeasurementContent } from '../coding/validate-field-rules';
import { resolveCoreFieldIds } from '../validation/independent-core-check';
import { buildSceneBadges } from '../visual/scene-links-badges';

const GENERIC_CB: CodebookDef = {
  codebook_id: 'clinical_cb',
  version: '1.0.0',
  fields: [
    { id: 'rct_flag', type: 'boolean', section: 'Design', question: 'Is RCT?' },
    { id: 'sample_n', type: 'numeric', section: 'Sample', question: 'Sample size' },
    { id: 'notes_txt', type: 'free_text', section: 'Notes', question: 'Notes' },
    { id: 'study_arm', type: 'single_choice', section: 'Design', codes: [{ code: 'A', label: 'Arm A' }, { code: 'NR', label: 'NR' }] },
    {
      id: 'custom_meas',
      type: 'measurement',
      section: 'Metrics',
      item_fields: { verified_flag: { type: 'boolean' }, score: { type: 'numeric' } },
    },
    { id: 'items', type: 'item_list', section: 'Items', optional: true },
  ],
};

describe('Stage 10 coding domain hardening', () => {
  it('recognizes scalar types in isStage4FieldMeasurement & initializes scalar evidence without codes', () => {
    expect(isStage4FieldMeasurement({ status: 'CODED', value: false })).toBe(true);
    expect(isStage4FieldMeasurement({ status: 'CODED', value: 0 })).toBe(true);
    const added = addNewEvidenceToField({ evidence: [], fields: {} }, 'rct_flag', undefined, { quote: 'q1', location: 'p.1' }, 'boolean');
    expect('codes' in (added.payload.fields.rct_flag ?? {})).toBe(false);
    expect((added.payload.fields.rct_flag as { status?: string })?.status).toBe('CODED');
    const linked = linkExistingEvidenceToField(added.payload, added.evidenceId, 'sample_n', undefined, 'numeric');
    expect('codes' in (linked.fields.sample_n ?? {})).toBe(false);
    const unlinked = unlinkEvidenceFromField(linked, added.evidenceId, 'rct_flag', undefined, 'boolean');
    expect((unlinked.fields.rct_flag as { evidence_ids?: string[] })?.evidence_ids).toEqual([]);
  });

  it('exports boolean/numeric/free_text in Wide/Long/Supplement CSVs and item_list + all quote statuses', () => {
    const payload: Stage4Payload = {
      evidence: [
        { id: 'E1', quote: 'quote norm', location: 'p.1', quote_verified: 'NORMALISED' },
        { id: 'E2', quote: 'quote ell', location: 'p.2', quote_verified: 'ELLIPSIS' },
        { id: 'E3', quote: 'quote tbl', location: 'T1', quote_verified: 'TABLE_CELLS' },
        { id: 'E4', quote: 'quote vis', location: 'Fig1', quote_verified: 'CHECK_IN_PDF_VISUAL' },
        { id: 'E5', quote: 'quote nrq', location: 'p.3', quote_verified: 'NOT_REQUIRED' },
      ],
      fields: {
        rct_flag: { status: 'CODED', value: false, evidence_ids: ['E1'] },
        sample_n: { status: 'CODED', value: 0, unit: 'pts', evidence_ids: ['E2'] },
        notes_txt: { status: 'CODED', value: 'clean', evidence_ids: ['E3'] },
        study_arm: { codes: ['A'], evidence_ids: ['E5'] },
        custom_meas: { status: 'CODED', verified_flag: false, score: 10, evidence_ids: ['E4'] } as unknown as Stage4Payload['fields'][string],
        items: { status: 'CODED', items: [{ metric_verbatim: 'F1', value: '0.9', evidence_ids: ['E1'] }] },
      },
    };
    expect(findEvidenceDetails([], payload.evidence).verified).toBe('UNVERIFIED');
    expect(findEvidenceDetails(['E1'], payload.evidence).verified).toBe('NORMALISED');
    expect(findEvidenceDetails(['E2'], payload.evidence).verified).toBe('ELLIPSIS');
    expect(findEvidenceDetails(['E3'], payload.evidence).verified).toBe('TABLE_CELLS');
    expect(findEvidenceDetails(['E4'], payload.evidence).verified).toBe('CHECK_IN_PDF_VISUAL');
    expect(findEvidenceDetails(['E5'], payload.evidence).verified).toBe('NOT_REQUIRED');

    const rec: CodingExportPaperRecord = {
      recordId: 'r1', bibtexKey: 'k1', coderType: 'HUMAN', codebookVersion: '1.0.0', payload,
      derived: { status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N', status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N', lowest_twin_tier: 'NA', agri_label: 'N/A', hil_flag: false },
    };
    const wide = generateCodingWideCsv([rec], GENERIC_CB);
    expect(wide).toContain('rct_flag,sample_n,sample_n_unit,notes_txt');
    expect(wide).toContain(',false,0,pts,clean');
    const long = generateCodingLongCsv([rec], GENERIC_CB);
    expect(long).toContain('Boolean');
    expect(long).toContain('Numeric');
    expect(long).toContain('Free text');
    const supp = generateEvidenceSupplementCsv([rec]);
    expect(supp).toContain('r1,k1,items,F1,quote norm,p.1,NORMALISED');
    expect(supp).toContain('r1,k1,rct_flag,false,quote norm,p.1,NORMALISED');
    expect(supp).toContain('r1,k1,sample_n,0 pts,quote ell,p.2,ELLIPSIS');
  });

  it('evaluates recursive-descent DSL with not (A and/or B), scalar validate, custom measurements, and filters', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        rct_flag: { status: 'CODED', value: true },
        sample_n: { status: 'CODED', value: 25 },
        study_arm: { codes: ['A'] },
      },
    };
    expect(evaluateArithmeticOrPropositionalRule("not (study_arm == 'A' and sample_n < 10)", payload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule("not (study_arm == 'A' or sample_n < 10)", payload)).toBe(false);
    expect(evaluateArithmeticOrPropositionalRule("(study_arm == 'B' or sample_n >= 20) and rct_flag == 'true'", payload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule("(study_arm == 'A') and (sample_n == 25)", payload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule("study_arm in ['A', 'B'] <-> sample_n == 25", payload)).toBe(true);
    expect(buildCategoricalFieldMap(payload).rct_flag).toEqual(['true']);

    const cbWithConsistency: CodebookDef = {
      fields: [{ id: 'rct_flag', type: 'boolean', consistency: ["rct_flag == 'true'"] }],
    };
    expect(validateCodingPayload({ payload, codebook: cbWithConsistency, verifyQuotes: false }).validation.flags).toHaveLength(0);
    expect(hasMeasurementContent(GENERIC_CB.fields[4]!, { status: 'CODED', verified_flag: false } as unknown as Stage4Payload['fields'][string] as never)).toBe(true);
    expect(findIncompleteSubfields({ evidence: [], fields: { rct_flag: { status: 'CODED' }, sample_n: { status: 'CODED' }, notes_txt: { status: 'CODED' } } }, GENERIC_CB)).toHaveLength(5);
    expect(countDraftContent({ evidence: [], fields: { rct_flag: { status: 'CODED', value: false }, sample_n: { status: 'CODED', value: 0 }, custom_meas: { status: 'CODED', verified_flag: true } as unknown as Stage4Payload['fields'][string] } })).toEqual({ codedFieldCount: 3, evidenceCount: 0 });
    expect(matchesCodingQueueFilter({ record: { id: 'r1' }, codingRecord: { validation: { status: 'VALID_WITH_FLAGS', flags: [{ rule: 'PROTOCOL_RULE_R1', message: 'm', severity: 'WARNING' }], unverifiedQuotes: [] } } as never }, 'CONSISTENCY_FLAGS')).toBe(true);
    expect(resolveCoreFieldIds(GENERIC_CB)).toEqual(['rct_flag', 'sample_n', 'notes_txt', 'study_arm', 'custom_meas']);

    const badges = buildSceneBadges({
      payload: { evidence: [], fields: { sample_n: { status: 'CODED', value: 0, unit: 'ms' } } },
      derived: { status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N', status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N', lowest_twin_tier: 'NA', agri_label: 'N/A', hil_flag: false },
      qaBand: null, companionRecordIds: [], evidenceMap: new Map(),
      template: { id: 't', name: 't', badges: [{ id: 'b1', label: 'N', field: 'sample_n' }] } as never,
    });
    expect(badges[0]?.value).toBe('0 ms');
    const evRes = evaluateCodingPayload({
      payload, codebook: GENERIC_CB, verifyQuotes: false,
      consistencyRules: [{ id: 'R1', description: 'fail', expression: 'sample_n > 100', severity: 'WARNING' }],
    });
    expect(evRes.validation.flags.some((f) => f.rule === 'PROTOCOL_RULE_R1')).toBe(true);
  });
});
