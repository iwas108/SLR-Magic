import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Codebook } from '../protocol/codebook-types';
import { deriveCodingVariables } from '../coding/derive';
import { validateCodingPayload, type CodebookDef } from '../coding/validate';
import type { Stage4Payload } from '../coding/types';

const codebookV2Path = path.resolve(
  __dirname,
  '../../../docs/codebook_v2_draft.json'
);
const codebookV2: Codebook = JSON.parse(
  fs.readFileSync(codebookV2Path, 'utf8')
);

const codebookV1Path = path.resolve(
  __dirname,
  '../../../docs/codebook_v1.json'
);
const codebookV1: Codebook = JSON.parse(
  fs.readFileSync(codebookV1Path, 'utf8')
);

describe('coding v2 derivation extended and validation', () => {
  describe('6 runtime dimensions in v2', () => {
    it('awards R for LATENCY only when metric_type is not LAT_STARTUP and measured on TARGET with edge TWIN_HOST', () => {
      const payload: Stage4Payload = {
        evidence: [
          { id: 'ev1', quote: 'Host unit', location: 'Sec 1' },
          { id: 'ev2', quote: 'Latency measurement', location: 'Sec 2' },
        ],
        fields: {
          twin_label: { codes: ['DT_SELF'], evidence_ids: ['ev1'] },
          domain: { codes: ['MANUF'], evidence_ids: ['ev1'] },
          hardware_units: {
            status: 'CODED',
            items: [{ unit_id: 'u1', role: 'TWIN_HOST', tier: 'SBC', description: 'Raspberry Pi', evidence_ids: ['ev1'] }],
          },
          runtime_measurements: {
            status: 'CODED',
            items: [
              {
                dimension: 'LATENCY',
                metric_type: 'LAT_CYCLE',
                metric: 'Edge loop time',
                value: '5',
                unit: 'ms',
                scope: 'EDGE_LOOP',
                measured_on: 'TARGET',
                phase: 'RUNTIME',
                location: 'Sec 2',
                device_ref: 'u1',
                evidence_ids: ['ev2'],
              },
            ],
          },
        },
      };

      const derived = deriveCodingVariables(payload, codebookV2);
      expect(derived.status_LATENCY).toBe('R');
    });

    it('treats LAT_STARTUP only as M, not R', () => {
      const payload: Stage4Payload = {
        evidence: [
          { id: 'ev1', quote: 'Host unit', location: 'Sec 1' },
          { id: 'ev2', quote: 'Cold boot startup time', location: 'Sec 2' },
        ],
        fields: {
          twin_label: { codes: ['DT_SELF'], evidence_ids: ['ev1'] },
          domain: { codes: ['MANUF'], evidence_ids: ['ev1'] },
          hardware_units: {
            status: 'CODED',
            items: [{ unit_id: 'u1', role: 'TWIN_HOST', tier: 'SBC', description: 'Raspberry Pi', evidence_ids: ['ev1'] }],
          },
          runtime_measurements: {
            status: 'CODED',
            items: [
              {
                dimension: 'LATENCY',
                metric_type: 'LAT_STARTUP',
                metric: 'Startup latency',
                value: '2.5',
                unit: 's',
                measured_on: 'TARGET',
                device_ref: 'u1',
                evidence_ids: ['ev2'],
              },
            ],
          },
        },
      };

      const derived = deriveCodingVariables(payload, codebookV2);
      expect(derived.status_LATENCY).toBe('M');
      expect(derived.status_LAT_STARTUP).toBe('M');
    });
  });

  describe('validation flags for CU_OPS and device_ref', () => {
    it('flags CU_OPS_NOT_SIMULATED when CU_OPS is measured on TARGET instead of SIMULATED', () => {
      const payload: Stage4Payload = {
        evidence: [
          { id: 'ev1', quote: 'Host unit', location: 'Sec 1' },
          { id: 'ev2', quote: 'Operations count', location: 'Sec 2' },
        ],
        fields: {
          twin_label: { codes: ['DT_SELF'], evidence_ids: ['ev1'] },
          domain: { codes: ['MANUF'], evidence_ids: ['ev1'] },
          hardware_units: {
            status: 'CODED',
            items: [{ unit_id: 'u1', role: 'TWIN_HOST', tier: 'SBC', description: 'RPi', evidence_ids: ['ev1'] }],
          },
          runtime_measurements: {
            status: 'CODED',
            items: [
              {
                dimension: 'COMPUTE_UTIL',
                metric_type: 'CU_OPS',
                metric: 'FLOP count',
                value: '1.2',
                unit: 'GFLOP',
                measured_on: 'TARGET',
                device_ref: 'u1',
                evidence_ids: ['ev2'],
              },
            ],
          },
        },
      };

      const result = validateCodingPayload({
        payload,
        codebook: codebookV2 as unknown as CodebookDef,
      });

      const cuFlag = result.validation.flags.find(
        (f) => f.rule === 'CU_OPS_NOT_SIMULATED'
      );
      expect(cuFlag).toBeDefined();
      expect(cuFlag?.severity).toBe('WARNING');
    });

    it('flags INVALID_DEVICE_REF when an item references a non-existent unit_id', () => {
      const payload: Stage4Payload = {
        evidence: [
          { id: 'ev1', quote: 'Host unit', location: 'Sec 1' },
          { id: 'ev2', quote: 'Latency measurement', location: 'Sec 2' },
        ],
        fields: {
          twin_label: { codes: ['DT_SELF'], evidence_ids: ['ev1'] },
          domain: { codes: ['MANUF'], evidence_ids: ['ev1'] },
          hardware_units: {
            status: 'CODED',
            items: [{ unit_id: 'u1', role: 'TWIN_HOST', tier: 'SBC', description: 'RPi', evidence_ids: ['ev1'] }],
          },
          runtime_measurements: {
            status: 'CODED',
            items: [
              {
                dimension: 'LATENCY',
                metric_type: 'LAT_CYCLE',
                metric: 'Cycle time',
                value: '10',
                unit: 'ms',
                measured_on: 'TARGET',
                device_ref: 'non_existent_unit',
                evidence_ids: ['ev2'],
              },
            ],
          },
        },
      };

      const result = validateCodingPayload({
        payload,
        codebook: codebookV2 as unknown as CodebookDef,
      });

      const devFlag = result.validation.flags.find(
        (f) => f.rule === 'INVALID_DEVICE_REF'
      );
      expect(devFlag).toBeDefined();
      expect(devFlag?.severity).toBe('WARNING');
    });
  });

  describe('NO_R_DESPITE_EC6 flag', () => {
    it('sets NO_R_DESPITE_EC6 when no dimension achieves R', () => {
      const payload: Stage4Payload = {
        evidence: [
          { id: 'ev1', quote: 'Host unit', location: 'Sec 1' },
          { id: 'ev2', quote: 'Estimated latency in simulation', location: 'Sec 2' },
        ],
        fields: {
          twin_label: { codes: ['DT_SELF'], evidence_ids: ['ev1'] },
          domain: { codes: ['MANUF'], evidence_ids: ['ev1'] },
          hardware_units: {
            status: 'CODED',
            items: [{ unit_id: 'u1', role: 'TWIN_HOST', tier: 'SBC', description: 'RPi', evidence_ids: ['ev1'] }],
          },
          runtime_measurements: {
            status: 'CODED',
            items: [
              {
                dimension: 'LATENCY',
                metric_type: 'LAT_CYCLE',
                metric: 'Cycle time',
                value: '10',
                unit: 'ms',
                measured_on: 'SIMULATED',
                device_ref: 'u1',
                evidence_ids: ['ev2'],
              },
            ],
          },
        },
      };

      const derived = deriveCodingVariables(payload, codebookV2);
      expect(derived.status_LATENCY).toBe('M');
      expect(derived.NO_R_DESPITE_EC6).toBe(true);
    });
  });

  describe('v1 backwards compatibility', () => {
    it('derives v1 records identically when passed v1 codebook or no codebook', () => {
      const v1Payload: Stage4Payload = {
        evidence: [
          { id: 'ev1', quote: 'Lat measurement', location: 'P. 2' },
        ],
        fields: {
          domain: { codes: ['AGRI_CEA'], evidence_ids: ['ev1'] },
          hardware_units: {
            status: 'CODED',
            items: [
              {
                tier: 'MCU_DSP',
                role: 'TWIN_HOST',
                evidence_ids: ['ev1'],
              },
            ],
          },
          runtime_measurements: {
            status: 'CODED',
            items: [
              {
                dimension: 'LATENCY',
                value: '10',
                unit: 'ms',
                measured_on: 'TARGET',
                phase: 'RUNTIME',
                location: 'P. 2',
                evidence_ids: ['ev1'],
              },
            ],
          },
        },
      };

      const derivedV1WithCodebook = deriveCodingVariables(v1Payload, codebookV1);
      expect(() => deriveCodingVariables(v1Payload)).toThrow(/Codebook version is missing or empty/);

      expect(derivedV1WithCodebook.status_LATENCY).toBe('R');
      expect(derivedV1WithCodebook.lowest_twin_tier).toBe('MCU_DSP');
      expect(derivedV1WithCodebook.agri_label).toBe('Agricultural (CEA)');
      expect(derivedV1WithCodebook.status_SIZE_MASS).toBe('N');
    });
  });
});
