import { describe, expect, it } from 'vitest';
import type { Stage4Payload } from '../coding/types';
import type { CodebookDef } from '../coding/validate';
import { validateCodingPayload } from '../coding/validate';
import { deriveCodingVariables } from '../coding/derive';
import { generateCodingLongCsv, generateCodingWideCsv, type CodingExportPaperRecord } from '../coding/exports';

describe('M5.17 Codebook 2.1.0 (Protocol v1.3.1)', () => {
  const hwPayload: Stage4Payload['fields'] = {
    hardware_units: {
      status: 'CODED',
      items: [
        { unit_id: 'dev-mcu', role: 'TWIN_HOST', tier: 'MCU', evidence_ids: [] },
        { unit_id: 'dev-cloud', role: 'TWIN_HOST', tier: 'CLOUD', evidence_ids: [] },
      ],
    },
  };

  const codebook210: CodebookDef = {
    version: '2.1.0',
    fields: [
      { id: 'twin_label', type: 'single_choice', codes: [{ code: 'DT_SELF' }] },
      { id: 'hardware_units', type: 'item_list' },
      { id: 'models', type: 'item_list' },
    ],
  };

  it('derives edge_functions, edge_model_families, and updated_on_edge on 2.1.0 record', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        ...hwPayload,
        models: {
          status: 'CODED',
          items: [
            { name_verbatim: 'MPC Controller', role: 'DEPLOYED', family: 'CONTROL_THEORETIC', function: 'CONTROL', device_ref: 'dev-mcu', model_update: 'UPDATED_ON_EDGE', evidence_ids: [] },
            { name_verbatim: 'Kalman Filter Observer', role: 'DEPLOYED', family: 'STATE_SPACE', function: 'STATE_ESTIMATION', host: 'EDGE', device_ref: 'NR', model_update: 'STATIC', evidence_ids: [] },
            { name_verbatim: 'Cloud Deep Learning', role: 'DEPLOYED', family: 'NN_TRANSFORMER', function: 'FORECAST', device_ref: 'dev-cloud', model_update: 'UPDATED_OFF_EDGE', evidence_ids: [] },
            { name_verbatim: 'Camera preprocessor', role: 'SUPPORTING', family: 'NN_CNN', function: 'PERCEPTION', host: 'EDGE', device_ref: 'NR', model_update: 'STATIC', evidence_ids: [] },
          ],
        },
      },
    };

    const derived = deriveCodingVariables(payload, codebook210);
    expect(derived.edge_functions).toEqual(['CONTROL', 'STATE_ESTIMATION']);
    expect(derived.edge_model_families).toEqual(['CONTROL_THEORETIC', 'STATE_SPACE']);
    expect(derived.updated_on_edge).toBe(true);
  });

  it('returns false for updated_on_edge when no deployed model has UPDATED_ON_EDGE', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        ...hwPayload,
        models: {
          status: 'CODED',
          items: [
            { role: 'SUPPORTING', model_update: 'UPDATED_ON_EDGE', evidence_ids: [] },
            {
              role: 'DEPLOYED',
              family: 'LINEAR_REG',
              function: 'FORECAST',
              device_ref: 'dev-mcu',
              model_update: 'STATIC',
              evidence_ids: [],
            },
          ],
        },
      },
    };

    const derived = deriveCodingVariables(payload, codebook210);
    expect(derived.edge_functions).toEqual(['FORECAST']);
    expect(derived.edge_model_families).toEqual(['LINEAR_REG']);
    expect(derived.updated_on_edge).toBe(false);
  });

  it('returns NR for all three variables on a 2.0.0 record without error', () => {
    const codebook200: CodebookDef = { ...codebook210, version: '2.0.0' };
    const payload200: Stage4Payload = {
      evidence: [],
      fields: {
        ...hwPayload,
        models: {
          status: 'CODED',
          items: [
            {
              role: 'DEPLOYED',
              family: 'LINEAR_REG',
              device_ref: 'dev-mcu',
              evidence_ids: [],
            },
          ],
        },
      },
    };

    const derived = deriveCodingVariables(payload200, codebook200);
    expect(derived.edge_functions).toBe('NR');
    expect(derived.edge_model_families).toBe('NR');
    expect(derived.updated_on_edge).toBe('NR');
  });

  it('flags validator warning when function is PERCEPTION with non-SUPPORTING role', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        models: {
          status: 'CODED',
          items: [
            {
              name_verbatim: 'Camera model',
              function: 'PERCEPTION',
              role: 'DEPLOYED',
              evidence_ids: [],
            },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload, codebook: codebook210 });
    const flag = res.validation.flags.find((f) => f.rule === 'MODEL_FUNCTION_PERCEPTION_NOT_SUPPORTING');
    expect(flag).toBeDefined();
    expect(flag?.severity).toBe('WARNING');
    expect(res.verifiedPayload.fields.models?.needs_review).toBe(true);
  });

  it('flags validator warning when role is SUPPORTING with invalid function', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        models: {
          status: 'CODED',
          items: [
            {
              name_verbatim: 'Controller tool',
              function: 'CONTROL',
              role: 'SUPPORTING',
              evidence_ids: [],
            },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload, codebook: codebook210 });
    const flag = res.validation.flags.find((f) => f.rule === 'MODEL_ROLE_SUPPORTING_FUNCTION_INVALID');
    expect(flag).toBeDefined();
    expect(flag?.severity).toBe('WARNING');
    expect(res.verifiedPayload.fields.models?.needs_review).toBe(true);
  });

  it('exports codebook 2.1.0 columns in wide and long CSV', () => {
    const v2Records: readonly CodingExportPaperRecord[] = [
      {
        recordId: 'rec-v2',
        bibtexKey: 'smith2026',
        coderType: 'AI',
        codebookVersion: '2.1.0',
        payload: {
          evidence: [],
          fields: {
            twin_label: { codes: ['DT_SELF'], evidence_ids: [] },
            models: {
              status: 'CODED',
              items: [
                {
                  name_verbatim: 'Model A',
                  role: 'DEPLOYED',
                  family: 'CONTROL_THEORETIC',
                  function: 'CONTROL',
                  model_update: 'UPDATED_ON_EDGE',
                  evidence_ids: [],
                },
              ],
            },
          },
        },
        derived: {
          status_LATENCY: 'N',
          status_MEMORY: 'N',
          status_ENERGY: 'N',
          status_THERMAL: 'N',
          status_NETWORK: 'N',
          status_COMPUTE_UTIL: 'N',
          status_SIZE_MASS: 'N',
          lowest_twin_tier: 'MCU',
          lowest_edge_twin_tier: 'MCU',
          agri_label: 'Non-agricultural',
          core_triad_R: false,
          hil_flag: false,
          partial_emulation_flag: false,
          TARGET_NOT_EDGE_TWIN_HOST: false,
          NO_R_DESPITE_EC6: true,
          footprint_status: 'NR',
          function: ['CONTROL'],
          model_update: ['UPDATED_ON_EDGE'],
          edge_functions: ['CONTROL'],
          edge_model_families: ['CONTROL_THEORETIC'],
          updated_on_edge: true,
        },
      },
    ];

    const longCsv = generateCodingLongCsv(v2Records, codebook210);
    expect(longCsv).toContain('function,model_update,edge_functions,edge_model_families,updated_on_edge');
    expect(longCsv).toContain('CONTROL,UPDATED_ON_EDGE,CONTROL,CONTROL_THEORETIC,1');

    const wideCsv = generateCodingWideCsv(v2Records, codebook210);
    expect(wideCsv).toContain('function,model_update,edge_functions,edge_model_families,updated_on_edge');
    expect(wideCsv).toContain('CONTROL,UPDATED_ON_EDGE,CONTROL,CONTROL_THEORETIC,1');
  });

  it('covers derivation edge cases for models (host fallback, invalid device refs, NR values)', () => {
    const payloadEdge: Stage4Payload = {
      evidence: [],
      fields: {
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'dev-sim', role: 'SIMULATOR', tier: 'MCU', evidence_ids: [] },
          ],
        },
        models: {
          status: 'CODED',
          items: [
            { role: 'DEPLOYED', device_ref: 'dev-sim', evidence_ids: [] },
            { role: 'DEPLOYED', device_ref: 'unknown-id', evidence_ids: [] },
            { role: 'DEPLOYED', device_ref: '', host: 'CLOUD', evidence_ids: [] },
            { role: 'DEPLOYED', host: 'EDGE', function: 'NR', family: 'NA', evidence_ids: [] },
          ],
        },
      },
    };
    const derived = deriveCodingVariables(payloadEdge, codebook210);
    expect(derived.edge_functions).toEqual([]);
    expect(derived.edge_model_families).toEqual([]);

    const derivedRc = deriveCodingVariables(payloadEdge, { ...codebook210, version: '2.0.0-rc1' });
    expect(derivedRc.edge_functions).toBe('NR');

    const derivedEmpty = deriveCodingVariables({ evidence: [], fields: {} }, codebook210);
    expect(derivedEmpty.edge_functions).toEqual([]);
  });

  it('covers validation edge branches (empty role or empty function)', () => {
    const payloadNoRoleOrFunc: Stage4Payload = {
      evidence: [],
      fields: {
        models: {
          status: 'CODED',
          items: [
            { function: 'PERCEPTION', evidence_ids: [] },
            { role: 'SUPPORTING', evidence_ids: [] },
          ],
        },
      },
    };
    const res = validateCodingPayload({ payload: payloadNoRoleOrFunc, codebook: codebook210 });
    expect(res.validation.flags.some((f) => f.rule.startsWith('MODEL_'))).toBe(false);
  });

  it('covers exports when derived variables are NR or false', () => {
    const v2RecordNr: CodingExportPaperRecord = {
      recordId: 'rec-nr',
      bibtexKey: 'author2026',
      coderType: 'HUMAN',
      codebookVersion: '2.0.0',
      payload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } },
      derived: {
        status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N', status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
        lowest_twin_tier: 'NR', lowest_edge_twin_tier: 'NR', agri_label: '—', core_triad_R: false, hil_flag: false, partial_emulation_flag: false,
        TARGET_NOT_EDGE_TWIN_HOST: false, NO_R_DESPITE_EC6: true, footprint_status: 'NR',
        function: 'NR', model_update: 'NR', edge_functions: 'NR', edge_model_families: 'NR', updated_on_edge: 'NR',
      },
    };
    const v2RecordFalse: CodingExportPaperRecord = {
      recordId: 'rec-f',
      bibtexKey: 'author2026b',
      coderType: 'HUMAN',
      codebookVersion: '2.1.0',
      payload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } },
      derived: {
        ...v2RecordNr.derived,
        updated_on_edge: false,
      },
    };
    const wideCsv = generateCodingWideCsv([v2RecordNr, v2RecordFalse], codebook210);
    expect(wideCsv).toContain('NR,NR,NR,NR,NR');
    expect(wideCsv).toContain(',0');

    const longCsv = generateCodingLongCsv([v2RecordNr, v2RecordFalse], codebook210);
    expect(longCsv).toContain('NR,NR,NR');
  });
});
