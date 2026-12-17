import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Codebook } from '../protocol/codebook-types';
import {
  deriveCodingVariables,
  parseCodebookMajorVersion,
} from '../coding/derive';
import type { Stage4Payload } from '../coding/types';

const codebookV2Path = path.resolve(
  __dirname,
  '../../../docs/codebook_v2_draft.json'
);
const codebookV2: Codebook = JSON.parse(
  fs.readFileSync(codebookV2Path, 'utf8')
);

describe('coding v2 derivation and validation', () => {
  describe('parseCodebookMajorVersion', () => {
    it('parses semver versions correctly', () => {
      expect(parseCodebookMajorVersion('1.0.0')).toBe(1);
      expect(parseCodebookMajorVersion('2.0.0')).toBe(2);
      expect(parseCodebookMajorVersion('2.0.0-draft')).toBe(2);
      expect(parseCodebookMajorVersion('v2.1.0')).toBe(2);
      expect(parseCodebookMajorVersion('2.2.0')).toBe(2);
      expect(parseCodebookMajorVersion('v2.2.0')).toBe(2);
      expect(parseCodebookMajorVersion('1.3.0-rc1')).toBe(1);
    });

    it('throws or handles invalid semver formats', () => {
      expect(() => parseCodebookMajorVersion('invalid')).toThrow();
    });
  });

  describe('F1GQKVBQ and TARGET on RT_SIM', () => {
    it('flags TARGET_NOT_EDGE_TWIN_HOST when TARGET measured_on references RT_SIM, but awards R on sbRIO', () => {
      // In paper F1GQKVBQ, RT_SIM is a real-time simulator (SIMULATOR role or DESKTOP tier),
      // while sbRIO is an FPGA/RT controller (MCU_DSP / EMBEDDED_LINUX tier, role TWIN_HOST).
      const payload: Stage4Payload = {
        evidence: [
          { id: 'ev1', quote: 'RT-SIM runs the real-time simulation model.', location: 'Section 3' },
          { id: 'ev2', quote: 'sbRIO executes the twin observer.', location: 'Section 4' },
          { id: 'ev3', quote: 'Observed cycle latency is 25 us on sbRIO.', location: 'Section 5' },
          { id: 'ev4', quote: 'Step latency on RT-SIM is 10 us.', location: 'Section 5' },
        ],
        fields: {
          twin_label: { codes: ['DT_FUNCTIONAL'], evidence_ids: ['ev1'] },
          domain: { codes: ['ENERGY'], evidence_ids: ['ev1'] },
          hardware_units: {
            status: 'CODED',
            items: [
              {
                unit_id: 'u_rtsim',
                role: 'SIMULATOR',
                tier: 'RT_SIM',
                description: 'OPAL-RT real-time simulator',
                evidence_ids: ['ev1'],
              },
              {
                unit_id: 'u_sbrio',
                role: 'TWIN_HOST',
                tier: 'FPGA_SOC',
                description: 'NI sbRIO-9607',
                evidence_ids: ['ev2'],
              },
            ],
          },
          runtime_measurements: {
            status: 'CODED',
            items: [
              // Measurement 1 on RT-SIM (SIMULATOR, not edge TWIN_HOST) -> fails device check
              {
                dimension: 'LATENCY',
                metric_type: 'LAT_STEP',
                metric: 'Step time',
                value: '10',
                unit: 'us',
                measured_on: 'TARGET',
                phase: 'RUNTIME',
                location: 'Section 5',
                scope: 'DEVICE',
                device_ref: 'u_rtsim',
                evidence_ids: ['ev4'],
              },
              // Measurement 2 on sbRIO (TWIN_HOST, EMBEDDED_LINUX) -> passes device check
              {
                dimension: 'LATENCY',
                metric_type: 'LAT_CYCLE',
                metric: 'Cycle time',
                value: '25',
                unit: 'us',
                measured_on: 'TARGET',
                phase: 'RUNTIME',
                location: 'Section 5',
                scope: 'DEVICE',
                device_ref: 'u_sbrio',
                evidence_ids: ['ev3'],
              },
            ],
          },
        },
      };

      const derived = deriveCodingVariables(payload, codebookV2);
      expect(derived.TARGET_NOT_EDGE_TWIN_HOST).toBe(true);
      expect(derived.status_LATENCY).toBe('R');
      expect(derived.lowest_edge_twin_tier).toBe('FPGA_SOC');
      expect(derived.status_LAT_STEP).toBe('M'); // Not R because u_rtsim is not edge TWIN_HOST
      expect(derived.status_LAT_CYCLE).toBe('R'); // Awarded R via u_sbrio
    });
  });

  describe('UPPER_BOUND and scope rules', () => {
    it('awards R for UPPER_BOUND qualifier items', () => {
      const payload: Stage4Payload = {
        evidence: [
          { id: 'ev1', quote: 'Host unit', location: 'Sec 1' },
          { id: 'ev2', quote: 'Max latency < 5 ms', location: 'Sec 2' },
        ],
        fields: {
          twin_label: { codes: ['DT_SELF'], evidence_ids: ['ev1'] },
          domain: { codes: ['MANUF'], evidence_ids: ['ev1'] },
          hardware_units: {
            status: 'CODED',
            items: [
              {
                unit_id: 'u1',
                role: 'TWIN_HOST',
                tier: 'MCU',
                description: 'STM32',
                evidence_ids: ['ev1'],
              },
            ],
          },
          runtime_measurements: {
            status: 'CODED',
            items: [
              {
                dimension: 'LATENCY',
                metric_type: 'LAT_CYCLE',
                metric: 'Cycle time bound',
                value: '< 5',
                unit: 'ms',
                qualifier: 'UPPER_BOUND',
                measured_on: 'TARGET',
                phase: 'RUNTIME',
                location: 'Sec 2',
                scope: 'DEVICE',
                device_ref: 'u1',
                evidence_ids: ['ev2'],
              },
            ],
          },
        },
      };

      const derived = deriveCodingVariables(payload, codebookV2);
      expect(derived.status_LATENCY).toBe('R');
      expect(derived.status_LAT_CYCLE).toBe('R');
    });

    it('treats END_TO_END scope as M for LATENCY but R for NETWORK', () => {
      const payload: Stage4Payload = {
        evidence: [
          { id: 'ev1', quote: 'Host unit', location: 'Sec 1' },
          { id: 'ev2', quote: 'End-to-end latency', location: 'Sec 2' },
          { id: 'ev3', quote: 'End-to-end network transmission', location: 'Sec 3' },
        ],
        fields: {
          twin_label: { codes: ['DT_SELF'], evidence_ids: ['ev1'] },
          domain: { codes: ['MANUF'], evidence_ids: ['ev1'] },
          hardware_units: {
            status: 'CODED',
            items: [
              {
                unit_id: 'u1',
                role: 'TWIN_HOST',
                tier: 'SBC',
                description: 'Raspberry Pi',
                evidence_ids: ['ev1'],
              },
            ],
          },
          runtime_measurements: {
            status: 'CODED',
            items: [
              {
                dimension: 'LATENCY',
                metric_type: 'LAT_E2E',
                metric: 'End-to-end latency',
                value: '100',
                unit: 'ms',
                scope: 'END_TO_END',
                measured_on: 'TARGET',
                phase: 'RUNTIME',
                location: 'Sec 2',
                device_ref: 'u1',
                evidence_ids: ['ev2'],
              },
              {
                dimension: 'NETWORK',
                metric_type: 'NET_DELAY',
                metric: 'Network latency',
                value: '15',
                unit: 'ms',
                scope: 'END_TO_END',
                measured_on: 'TARGET',
                phase: 'RUNTIME',
                location: 'Sec 3',
                device_ref: 'u1',
                evidence_ids: ['ev3'],
              },
            ],
          },
        },
      };

      const derived = deriveCodingVariables(payload, codebookV2);
      expect(derived.status_LATENCY).toBe('M');
      expect(derived.status_LAT_E2E).toBe('M');
      expect(derived.status_NETWORK).toBe('R');
      expect(derived.status_NET_DELAY).toBe('R');
    });
  });
});
