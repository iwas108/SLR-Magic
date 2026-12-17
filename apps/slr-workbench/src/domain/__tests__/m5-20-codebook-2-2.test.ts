import { describe, expect, it } from 'vitest';
import type { Stage4Payload } from '../coding/types';
import type { CodebookDef } from '../coding/validate';
import {
  deriveCodingVariables,
  deriveCodingVariablesV2,
  parseCodebookMajorVersion,
} from '../coding/derive';

describe('M5.20 Codebook 2.2.0 (D31, accuracy reporting)', () => {
  const hwPayload: Stage4Payload['fields'] = {
    hardware_units: {
      status: 'CODED',
      items: [
        { unit_id: 'dev-mcu', role: 'TWIN_HOST', tier: 'MCU', evidence_ids: [] },
        { unit_id: 'dev-cloud', role: 'TWIN_HOST', tier: 'CLOUD', evidence_ids: [] },
      ],
    },
  };

  const codebook220: CodebookDef = {
    version: '2.2.0',
    fields: [
      { id: 'twin_label', type: 'single_choice', codes: [{ code: 'DT_SELF' }] },
      { id: 'optimisation', type: 'multi_choice', codes: [{ code: 'QUANT' }, { code: 'NONE' }, { code: 'NR' }] },
      { id: 'hardware_units', type: 'item_list' },
      { id: 'models', type: 'item_list' },
    ],
  };

  describe('Derived variables (accuracy_on_edge_level, accuracy_off_target_after_optimisation)', () => {
    it('ON_TARGET wins over OFF_TARGET_ONLY among deployed edge models', () => {
      const payload: Stage4Payload = {
        evidence: [{ id: 'ev1', quote: 'Accuracy on target MCU', location: 'p1' }],
        fields: {
          ...hwPayload,
          optimisation: { codes: ['QUANT'], evidence_ids: [] },
          models: {
            status: 'CODED',
            items: [
              {
                name_verbatim: 'Model 1',
                role: 'DEPLOYED',
                family: 'NN_CNN',
                function: 'FORECAST',
                device_ref: 'dev-mcu',
                accuracy_reporting: 'OFF_TARGET_ONLY',
                accuracy_metric_verbatim: 'RMSE 2.1',
                evidence_ids: ['ev1'],
              },
              {
                name_verbatim: 'Model 2',
                role: 'DEPLOYED',
                family: 'ROM',
                function: 'CONTROL',
                device_ref: 'dev-mcu',
                accuracy_reporting: 'ON_TARGET',
                accuracy_metric_verbatim: 'RMSE 1.5',
                evidence_ids: ['ev1'],
              },
            ],
          },
        },
      };

      const derived = deriveCodingVariables(payload, codebook220);
      expect(derived.accuracy_on_edge_level).toBe('ON_TARGET');
      // Even though optimisation is QUANT, level is ON_TARGET so off_target flag is false
      expect(derived.accuracy_off_target_after_optimisation).toBe(false);
    });

    it('ignores baseline models when determining accuracy_on_edge_level', () => {
      const payload: Stage4Payload = {
        evidence: [{ id: 'ev1', quote: 'Tested baseline on server', location: 'p1' }],
        fields: {
          ...hwPayload,
          optimisation: { codes: ['NONE'], evidence_ids: [] },
          models: {
            status: 'CODED',
            items: [
              {
                name_verbatim: 'Baseline Model',
                role: 'BASELINE',
                family: 'PHYSICS',
                accuracy_reporting: 'ON_TARGET',
                accuracy_metric_verbatim: 'RMSE 0.5',
                evidence_ids: ['ev1'],
              },
              {
                name_verbatim: 'Edge Model',
                role: 'DEPLOYED',
                family: 'NN_MLP',
                device_ref: 'dev-mcu',
                accuracy_reporting: 'OFF_TARGET_ONLY',
                accuracy_metric_verbatim: 'RMSE 1.2',
                evidence_ids: ['ev1'],
              },
            ],
          },
        },
      };

      const derived = deriveCodingVariables(payload, codebook220);
      expect(derived.accuracy_on_edge_level).toBe('OFF_TARGET_ONLY');
      // optimisation is NONE, so flag is false
      expect(derived.accuracy_off_target_after_optimisation).toBe(false);
    });

    it('returns NA for accuracy_on_edge_level when no edge deployed model exists', () => {
      const payload: Stage4Payload = {
        evidence: [{ id: 'ev1', quote: 'Cloud model only', location: 'p1' }],
        fields: {
          ...hwPayload,
          optimisation: { codes: ['QUANT'], evidence_ids: [] },
          models: {
            status: 'CODED',
            items: [
              {
                name_verbatim: 'Cloud Model',
                role: 'DEPLOYED',
                device_ref: 'dev-cloud',
                accuracy_reporting: 'ON_TARGET',
                accuracy_metric_verbatim: 'RMSE 0.8',
                evidence_ids: ['ev1'],
              },
            ],
          },
        },
      };

      const derived = deriveCodingVariables(payload, codebook220);
      expect(derived.accuracy_on_edge_level).toBe('NA');
      expect(derived.accuracy_off_target_after_optimisation).toBe(false);
    });

    it('evaluates accuracy_off_target_after_optimisation flag correctly', () => {
      const optItem = {
        role: 'DEPLOYED',
        device_ref: 'dev-mcu',
        accuracy_reporting: 'OFF_TARGET_ONLY',
        accuracy_metric_verbatim: 'F1 0.88',
        evidence_ids: ['ev1'],
      };
      const d1 = deriveCodingVariables({
        evidence: [{ id: 'ev1', quote: 'Quantized INT8 model', location: 'p1' }],
        fields: { ...hwPayload, optimisation: { codes: ['QUANT'], evidence_ids: [] }, models: { status: 'CODED', items: [optItem] } },
      }, codebook220);
      expect(d1.accuracy_on_edge_level).toBe('OFF_TARGET_ONLY');
      expect(d1.accuracy_off_target_after_optimisation).toBe(true);

      const d2 = deriveCodingVariables({
        evidence: [{ id: 'ev1', quote: 'Offline accuracy only', location: 'p1' }],
        fields: { ...hwPayload, optimisation: { codes: ['NR'], evidence_ids: [] }, models: { status: 'CODED', items: [optItem] } },
      }, codebook220);
      expect(d2.accuracy_on_edge_level).toBe('OFF_TARGET_ONLY');
      expect(d2.accuracy_off_target_after_optimisation).toBe(false);
    });

    it('returns NR on codebook 2.0.0 and 2.1.0 records', () => {
      const codebook210: CodebookDef = { ...codebook220, version: '2.1.0' };
      const payload210: Stage4Payload = {
        evidence: [],
        fields: {
          ...hwPayload,
          models: {
            status: 'CODED',
            items: [
              {
                role: 'DEPLOYED',
                device_ref: 'dev-mcu',
                evidence_ids: [],
              },
            ],
          },
        },
      };
      const derived210 = deriveCodingVariables(payload210, codebook210);
      expect(derived210.accuracy_on_edge_level).toBe('NR');
      expect(derived210.accuracy_off_target_after_optimisation).toBe('NR');
    });

    it('returns NR when edgeDeployed models report NR or lack on/off target codes', () => {
      const payload: Stage4Payload = {
        evidence: [],
        fields: {
          ...hwPayload,
          models: {
            status: 'CODED',
            items: [
              {
                role: 'DEPLOYED',
                device_ref: 'dev-mcu',
                accuracy_reporting: 'NR',
                evidence_ids: [],
              },
            ],
          },
        },
      };
      const derived = deriveCodingVariables(payload, codebook220);
      expect(derived.accuracy_on_edge_level).toBe('NR');
    });

    it('falls back to host === EDGE when device_ref is omitted', () => {
      const payload: Stage4Payload = {
        evidence: [],
        fields: {
          models: {
            status: 'CODED',
            items: [
              { role: 'DEPLOYED', host: 'EDGE', accuracy_reporting: 'ON_TARGET', evidence_ids: [] },
              { role: 'DEPLOYED', host: 'CLOUD', accuracy_reporting: 'OFF_TARGET_ONLY', evidence_ids: [] },
            ],
          },
        },
      };
      const derived = deriveCodingVariables(payload, codebook220);
      expect(derived.accuracy_on_edge_level).toBe('ON_TARGET');
    });

    it('handles version branches (2.1.x, undefined version with/without accuracy)', () => {
      const codebook211: CodebookDef = { ...codebook220, version: '2.1.1' };
      const d211 = deriveCodingVariables({ evidence: [], fields: hwPayload }, codebook211);
      expect(d211.accuracy_on_edge_level).toBe('NR');

      const dNoVerNoAcc = deriveCodingVariablesV2({
        evidence: [],
        fields: { models: { status: 'CODED', items: [{ role: 'DEPLOYED', evidence_ids: [] }] } },
      });
      expect(dNoVerNoAcc.accuracy_on_edge_level).toBe('NR');

      const dNoVerWithAcc = deriveCodingVariablesV2({
        evidence: [],
        fields: {
          ...hwPayload,
          models: {
            status: 'CODED',
            items: [{ role: 'DEPLOYED', device_ref: 'dev-mcu', function: 'FORECAST', accuracy_reporting: 'ON_TARGET', evidence_ids: [] }],
          },
        },
      });
      expect(dNoVerWithAcc.accuracy_on_edge_level).toBe('ON_TARGET');

      const dNoVerEmpty = deriveCodingVariablesV2({ evidence: [], fields: {} });
      expect(dNoVerEmpty.accuracy_on_edge_level).toBe('NA');
    });

    it('covers non-twin-host device_ref, undefined accuracy_reporting, and item_list optimisation', () => {
      const payload: Stage4Payload = {
        evidence: [],
        fields: {
          hardware_units: {
            status: 'CODED',
            items: [
              { unit_id: 'dev-sensor', role: 'SENSOR', tier: 'MCU', evidence_ids: [] },
              { unit_id: 'dev-mcu', role: 'TWIN_HOST', tier: 'MCU', evidence_ids: [] },
            ],
          },
          optimisation: { status: 'CODED', items: [] },
          models: {
            status: 'CODED',
            items: [
              { role: 'DEPLOYED', device_ref: 'dev-sensor', evidence_ids: [] },
              { role: 'DEPLOYED', device_ref: 'dev-mcu', accuracy_reporting: undefined, evidence_ids: [] },
            ],
          },
        },
      };
      const derived = deriveCodingVariables(payload, codebook220);
      expect(derived.accuracy_on_edge_level).toBe('NR');
    });
  });

  describe('Version detection', () => {
    it('accepts 2.2.0 as major version 2', () => {
      expect(parseCodebookMajorVersion('2.2.0')).toBe(2);
      expect(parseCodebookMajorVersion('v2.2.0')).toBe(2);
    });
  });
});
