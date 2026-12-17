import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeHumanCodingForCodebook,
  applyExactHumanCodingMappings,
} from '../coding/human-coding-migration';
import { collectUnmappedIssues } from '../coding/human-coding-migration-issues';
import type { CodebookDef } from '../coding/validate';
import type { Stage4Payload } from '../coding/types';

const codebook230 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
) as CodebookDef;

describe('M5.34 human-coding-migration', () => {
  it('maps exact codes and mechanical moves while preserving unmapped codes/fields untouched and listed', () => {
    const legacyPayload: Stage4Payload = {
      evidence: [],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: [] },
        hardware_units: {
          status: 'CODED',
          items: [
            { model_verbatim: 'STM32', tier: 'MCU', role: 'TWIN_HOST', evidence_text: 'Runs on STM32.', evidence_ids: [], is_ai: false },
          ],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            { dimension: 'LATENCY', metric: 'LAT_STEP', value: '12', unit: 'ms', measured_on: 'target', phase: 'RUNTIME', location: 'Sec 4', evidence_ids: [] },
            { dimension: 'SIZE_MASS', metric: 'total board weight', value: '80', unit: 'g', measured_on: 'TARGET', phase: 'RUNTIME', location: 'Sec 4', evidence_ids: [] },
          ],
        },
        physical_footprint: {
          status: 'CODED',
          items: [{ resource: 'Enclosure', limit_value: 'IP65', unit: '', evidence_ids: [] }],
        },
        models: {
          status: 'CODED',
          items: [{ model_verbatim: 'EKF', family: 'ESTIMATOR', function: 'DIAGNOSIS_RUL', role: 'DEPLOYED', host: 'EDGE', asset_nature: 'PHYSICAL', evidence_ids: [] }],
        },
        protocols: {
          status: 'CODED',
          items: [{ model_verbatim: 'NR', dimension: 'NR', evidence_ids: [] }],
        },
      },
    };

    const preview = analyzeHumanCodingForCodebook(legacyPayload, codebook230);
    expect(preview.exactMappings.some((m) => m.kind === 'METRIC_CODE_TO_METRIC_TYPE' && m.toValue === 'metric_type: "LAT_STEP"')).toBe(true);
    expect(preview.exactMappings.some((m) => m.kind === 'METRIC_TEXT_TO_METRIC_VERBATIM')).toBe(true);
    expect(preview.exactMappings.some((m) => m.kind === 'EVIDENCE_TEXT_TO_EVIDENCE_IDS')).toBe(true);
    expect(preview.exactMappings.some((m) => m.kind === 'MODEL_VERBATIM_TO_NAME_VERBATIM')).toBe(true);
    expect(preview.exactMappings.some((m) => m.kind === 'NR_SENTINEL_TO_STATUS_NR' && m.fieldId === 'protocols')).toBe(true);
    expect(preview.exactMappings.some((m) => m.kind === 'CASE_CANONICALIZE_CODE' && m.toValue === 'TARGET')).toBe(true);

    const { migratedPayload, remainingUnmapped } = applyExactHumanCodingMappings(legacyPayload, codebook230);
    // Unmapped values preserved verbatim
    const rtItems = (migratedPayload.fields.runtime_measurements as { items: Array<Record<string, unknown>> }).items;
    expect(rtItems[0]!.metric_type).toBe('LAT_STEP');
    expect(rtItems[1]!.dimension).toBe('SIZE_MASS');
    expect(rtItems[1]!.metric_verbatim).toBe('total board weight');
    const modItems = (migratedPayload.fields.models as { items: Array<Record<string, unknown>> }).items;
    expect(modItems[0]!.function).toBe('DIAGNOSIS_RUL');
    expect(modItems[0]!.name_verbatim).toBe('EKF');

    // Unmapped checklist includes SIZE_MASS, DIAGNOSIS_RUL, legacy physical_footprint, missing unit_id, etc.
    expect(remainingUnmapped.some((u) => u.reason === 'UNKNOWN_OR_REMOVED_CODE' && u.currentValue === 'SIZE_MASS')).toBe(true);
    expect(remainingUnmapped.some((u) => u.reason === 'UNKNOWN_OR_REMOVED_CODE' && u.currentValue === 'DIAGNOSIS_RUL')).toBe(true);
    expect(remainingUnmapped.some((u) => u.reason === 'LEGACY_PHYSICAL_FOOTPRINT_BUDGET_SHAPE')).toBe(true);
    expect(remainingUnmapped.some((u) => u.fieldId === 'hardware_units' && u.subfield === 'unit_id')).toBe(true);
  });

  it('canonicalizes scalar case, flags unknown scalar codes, missing scalar evidence, and dangling device_ref', () => {
    const payload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'Self twin.', location: 'Sec 1' }],
      fields: {
        twin_label: { codes: ['dt_self'], evidence_ids: ['E1'] },
        domain: { codes: ['NOT_A_DOMAIN'], evidence_ids: [] },
        hardware_units: { status: 'CODED', items: [{ unit_id: 'H1', model_verbatim: 'Jetson', tier: 'EDGE', role: 'TWIN_HOST', evidence_ids: ['E1'] }] },
        models: {
          status: 'CODED',
          items: [{ name_verbatim: 'CNN', device_ref: 'H99', evidence_ids: ['E1'] }],
        },
      },
    };
    const res = applyExactHumanCodingMappings(payload, codebook230);
    expect(res.appliedMappings.some((m) => m.kind === 'CASE_CANONICALIZE_CODE' && m.toValue === 'DT_SELF')).toBe(true);
    expect(res.remainingUnmapped.some((u) => u.reason === 'UNKNOWN_OR_REMOVED_CODE' && u.fieldId === 'domain')).toBe(true);
    expect(res.remainingUnmapped.some((u) => u.reason === 'MISSING_EVIDENCE' && u.fieldId === 'domain')).toBe(true);
    expect(res.remainingUnmapped.some((u) => u.reason === 'DANGLING_DEVICE_REF' && u.currentValue === 'H99')).toBe(true);

    // Item-level CASE_CANONICALIZE_CODE, evidence_text with location, and undefined payload arrays
    const itemCasePayload: Stage4Payload = {
      evidence: [],
      fields: {
        hardware_units: {
          status: 'CODED',
          items: [{ unit_id: 'H1', model_verbatim: 'RPi', tier: 'mcu', role: 'twin_host', evidence_text: 'Runs on RPi', location: 'Sec 2', evidence_ids: [] }],
        },
        physical_footprint: {
          status: 'CODED',
          items: [{ resource: 'RAM', evidence_ids: ['E1'] }],
        },
      },
    };
    const itemCaseRes = applyExactHumanCodingMappings(itemCasePayload, codebook230);
    expect(itemCaseRes.appliedMappings.some((m) => m.kind === 'CASE_CANONICALIZE_CODE' && m.toValue === 'MCU')).toBe(true);
    expect(itemCaseRes.migratedPayload.evidence[0]!.location).toBe('Sec 2');
    const emptyRes = applyExactHumanCodingMappings({} as unknown as Stage4Payload, { version: '2.3.0', fields: undefined } as never);
    expect(emptyRes.appliedMappings).toEqual([]);

    // Status NR item_list, missing item_fields, whitespace unit_id, missing scalar codes/evidence_ids, missing resource/unit in physical_footprint
    const edgeMigration = applyExactHumanCodingMappings(
      {
        evidence: [],
        fields: {
          hardware_units: { status: 'NR', items: [] },
          custom_list: { status: 'CODED', items: [{ evidence_text: 'q', evidence_ids: [] }] },
          twin_label: {} as never,
          physical_footprint: { status: 'CODED', items: [{ limit_value: '10', evidence_ids: ['E1'] }] },
        },
      },
      {
        version: undefined as never,
        fields: [
          codebook230.fields.find((f) => f.id === 'hardware_units')!,
          { id: 'custom_list', type: 'item_list' },
          { id: 'twin_label', type: 'single_choice' },
          codebook230.fields.find((f) => f.id === 'physical_footprint')!,
        ],
      }
    );
    expect(edgeMigration.migratedPayload.evidence[0]!.location).toBe('');
    expect(edgeMigration.remainingUnmapped.some((u) => u.reason === 'LEGACY_PHYSICAL_FOOTPRINT_BUDGET_SHAPE')).toBe(true);

    // collectUnmappedIssues with undefined fields/version and missing item evidence_ids / unknown subfield code
    const unmappedEdge = applyExactHumanCodingMappings(
      {
        evidence: [],
        fields: {
          twin_label: { codes: ['UNKNOWN_SCALAR'], evidence_ids: [] },
          custom_list: { status: 'CODED', items: [{ sub: 'BAD_SUB', evidence_text: 'q' } as never] },
        },
      },
      {
        version: undefined as never,
        fields: [
          { id: 'twin_label', type: 'single_choice', codes: [{ code: 'DT_SELF', label: 'Self' }] },
          { id: 'custom_list', type: 'item_list', item_fields: { sub: { type: 'single_choice', codes: [{ code: 'OK', label: 'OK' }] } } },
        ],
      }
    );
    expect(unmappedEdge.remainingUnmapped.some((u) => u.reason === 'UNKNOWN_OR_REMOVED_CODE')).toBe(true);
    expect(collectUnmappedIssues({} as never, { version: undefined, fields: [] })).toEqual([]);
    expect(
      collectUnmappedIssues(
        { evidence: [], fields: { custom_list: { status: 'CODED', items: [{ sub: 'OK' } as never] } } },
        { version: '2.3.0', fields: [{ id: 'custom_list', type: 'item_list', item_fields: { sub: { type: 'single_choice', codes: [{ code: 'OK', label: 'OK' }] } } }] }
      ).some((u) => u.reason === 'MISSING_EVIDENCE')
    ).toBe(true);
  });
});
