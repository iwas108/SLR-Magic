import { describe, expect, it } from 'vitest';
import { isCodebookAtLeast220 } from '../coding/derive';
import {
  buildHardwareMap,
  checkItemMeetsV2R,
  computeDimensionStatus,
  deriveAgriLabel,
  isNonEmptyString,
} from '../coding/derive-v2-constants';

describe('M5.20 Codebook 2.2.0 (Constants and Helpers)', () => {
  describe('checkItemMeetsV2R', () => {
    const hwMap = buildHardwareMap([
      { unit_id: 'mcu1', role: 'TWIN_HOST', tier: 'MCU' },
      { unit_id: 'sensor1', role: 'SENSOR', tier: 'MCU' },
      { unit_id: 'cloud1', role: 'TWIN_HOST', tier: 'CLOUD' },
    ]);
    const baseItem = {
      value: '10',
      unit: 'ms',
      location: 'p1',
      measured_on: 'TARGET',
      phase: 'RUNTIME',
      scope: 'MODEL',
      device_ref: 'mcu1',
    };

    it('returns true for valid item meeting all V2 R requirements', () => {
      expect(checkItemMeetsV2R(baseItem, hwMap)).toBe(true);
    });

    it('rejects excluded metric types', () => {
      expect(checkItemMeetsV2R({ ...baseItem, metric_type: 'LAT_STARTUP' }, hwMap)).toBe(false);
      expect(checkItemMeetsV2R({ ...baseItem, metric_type: 'CU_FPGA_RES' }, hwMap)).toBe(false);
      expect(checkItemMeetsV2R({ ...baseItem, metric_type: 'CU_OPS' }, hwMap)).toBe(false);
    });

    it('handles scope and network dimension rules', () => {
      expect(checkItemMeetsV2R({ ...baseItem, dimension: 'NETWORK', scope: 'SYSTEM' }, hwMap)).toBe(true);
      expect(checkItemMeetsV2R({ ...baseItem, dimension: 'NETWORK', scope: 'MODEL' }, hwMap)).toBe(true);
      expect(checkItemMeetsV2R({ ...baseItem, dimension: 'MEMORY', scope: 'SYSTEM' }, hwMap)).toBe(false);
      expect(checkItemMeetsV2R({ ...baseItem, dimension: 'MEMORY', scope: undefined }, hwMap)).toBe(false);
    });

    it('rejects empty, NR, or NA value, unit, and location', () => {
      expect(checkItemMeetsV2R({ ...baseItem, value: '' }, hwMap)).toBe(false);
      expect(checkItemMeetsV2R({ ...baseItem, unit: 'NR' }, hwMap)).toBe(false);
      expect(checkItemMeetsV2R({ ...baseItem, location: 'NA' }, hwMap)).toBe(false);
    });

    it('rejects non-target or non-runtime measurements', () => {
      expect(checkItemMeetsV2R({ ...baseItem, measured_on: 'SIMULATED' }, hwMap)).toBe(false);
      expect(checkItemMeetsV2R({ ...baseItem, phase: 'DESIGN' }, hwMap)).toBe(false);
    });

    it('rejects invalid or non-edge device references', () => {
      expect(checkItemMeetsV2R({ ...baseItem, device_ref: 'unknown' }, hwMap)).toBe(false);
      expect(checkItemMeetsV2R({ ...baseItem, device_ref: 'sensor1' }, hwMap)).toBe(false);
      expect(checkItemMeetsV2R({ ...baseItem, device_ref: 'cloud1' }, hwMap)).toBe(false);
    });
  });

  describe('isCodebookAtLeast220', () => {
    it('accepts versions >= 2.2.0', () => {
      expect(isCodebookAtLeast220('2.2.0')).toBe(true);
      expect(isCodebookAtLeast220('v2.2.0')).toBe(true);
      expect(isCodebookAtLeast220('2.3.0')).toBe(true);
      expect(isCodebookAtLeast220('3.0.0')).toBe(true);
    });

    it('rejects versions < 2.2.0 or malformed/missing strings', () => {
      expect(isCodebookAtLeast220('2.1.0')).toBe(false);
      expect(isCodebookAtLeast220('2.0.0')).toBe(false);
      expect(isCodebookAtLeast220('1.0.0')).toBe(false);
      expect(isCodebookAtLeast220('0.9.0')).toBe(false);
      expect(isCodebookAtLeast220('2')).toBe(false);
      expect(isCodebookAtLeast220('2.xyz')).toBe(false);
      expect(isCodebookAtLeast220('')).toBe(false);
      expect(isCodebookAtLeast220('   ')).toBe(false);
      expect(isCodebookAtLeast220(undefined)).toBe(false);
      expect(isCodebookAtLeast220('invalid')).toBe(false);
    });
  });

  describe('isNonEmptyString, deriveAgriLabel, computeDimensionStatus', () => {
    it('evaluates isNonEmptyString', () => {
      expect(isNonEmptyString('foo')).toBe(true);
      expect(isNonEmptyString('   ')).toBe(false);
      expect(isNonEmptyString('NR')).toBe(false);
      expect(isNonEmptyString('NA')).toBe(false);
      expect(isNonEmptyString(null)).toBe(false);
      expect(isNonEmptyString(undefined)).toBe(false);
    });

    it('evaluates deriveAgriLabel', () => {
      expect(deriveAgriLabel(['AGRI_CEA'])).toBe('Agricultural (CEA)');
      expect(deriveAgriLabel(['AGRI_OTHER'])).toBe('Agricultural (Other)');
      expect(deriveAgriLabel(['OTHER'])).toBe('Non-Agricultural');
    });

    it('evaluates computeDimensionStatus', () => {
      const hwMap = buildHardwareMap([{ unit_id: 'mcu1', role: 'TWIN_HOST', tier: 'MCU' }]);
      expect(computeDimensionStatus([], hwMap, 'LATENCY')).toBe('N');
      expect(computeDimensionStatus([{ dimension: 'LATENCY', value: 'NR' }], hwMap, 'LATENCY')).toBe('M');
    });
  });
});
