import { describe, expect, it } from 'vitest';
import {
  deriveAgriLabel,
  deriveCodingVariables,
  deriveDimensionReportingStatus,
  deriveLowestTwinTier,
} from '../coding/derive';
import type { Stage4Payload } from '../coding/types';

describe('domain/coding/derive', () => {
  it('derives dimension reporting status (R / M / N)', () => {
    // 1. N: No items
    expect(deriveDimensionReportingStatus('LATENCY', [])).toBe('N');

    // 2. R: Complete target runtime measurement
    expect(
      deriveDimensionReportingStatus('LATENCY', [
        {
          dimension: 'LATENCY',
          value: '125',
          unit: 'µs',
          measured_on: 'TARGET',
          phase: 'RUNTIME',
          location: 'Table IV',
          evidence_ids: ['E1'],
        },
      ])
    ).toBe('R');

    // 3. M: Measured on HOST
    expect(
      deriveDimensionReportingStatus('LATENCY', [
        {
          dimension: 'LATENCY',
          value: '125',
          unit: 'µs',
          measured_on: 'HOST',
          phase: 'RUNTIME',
          location: 'Table IV',
          evidence_ids: ['E1'],
        },
      ])
    ).toBe('M');

    // 4. M: Missing unit or location
    expect(
      deriveDimensionReportingStatus('LATENCY', [
        {
          dimension: 'LATENCY',
          value: '125',
          unit: '  ',
          measured_on: 'TARGET',
          phase: 'RUNTIME',
          location: 'Table IV',
          evidence_ids: ['E1'],
        },
        {
          dimension: 'LATENCY',
          value: '125',
          unit: 'µs',
          measured_on: 'TARGET',
          phase: 'RUNTIME',
          location: '',
          evidence_ids: ['E1'],
        },
      ])
    ).toBe('M');

    // 5. M: Phase is TRAINING or undefined, or measured_on undefined
    expect(
      deriveDimensionReportingStatus('LATENCY', [
        {
          dimension: 'LATENCY',
          value: '125',
          unit: 'µs',
          measured_on: 'TARGET',
          phase: 'TRAINING',
          location: 'Table IV',
          evidence_ids: ['E1'],
        },
        {
          dimension: 'LATENCY',
          value: '125',
          unit: 'µs',
          measured_on: 'TARGET',
          phase: undefined,
          location: 'Table IV',
          evidence_ids: ['E1'],
        },
        {
          dimension: 'LATENCY',
          value: '125',
          unit: 'µs',
          measured_on: undefined,
          phase: 'RUNTIME',
          location: 'Table IV',
          evidence_ids: ['E1'],
        },
      ])
    ).toBe('M');

    // 6. Dimension undefined, measured_on undefined, or non-string/NA values
    expect(
      deriveDimensionReportingStatus('LATENCY', [
        {
          dimension: undefined,
          value: 'NA',
          unit: 'µs',
          measured_on: undefined,
          phase: 'RUNTIME',
          location: 'Table IV',
          evidence_ids: [],
        },
        {
          dimension: 'LATENCY',
          value: 123 as unknown as string,
          unit: 'NA',
          measured_on: 'TARGET',
          phase: 'RUNTIME',
          location: 'Table IV',
          evidence_ids: [],
        },
      ])
    ).toBe('M');
  });

  it('derives lowest twin tier across twin host units', () => {
    expect(deriveLowestTwinTier([])).toBe('NR');

    expect(
      deriveLowestTwinTier([
        { role: 'GATEWAY', tier: 'MCU', evidence_ids: [] },
        { role: 'TWIN_HOST', tier: 'SBC', evidence_ids: [] },
        { role: 'TWIN_HOST', tier: 'CLOUD', evidence_ids: [] },
      ])
    ).toBe('SBC');

    expect(
      deriveLowestTwinTier([
        { role: 'TWIN_HOST', tier: 'MCU', evidence_ids: [] },
        { role: 'TWIN_HOST', tier: 'SBC', evidence_ids: [] },
      ])
    ).toBe('MCU');

    expect(
      deriveLowestTwinTier([
        { role: 'TWIN_HOST', tier: 'CUSTOM_ASIC', evidence_ids: [] },
      ])
    ).toBe('CUSTOM_ASIC');
  });

  it('derives agricultural taxonomy label', () => {
    expect(deriveAgriLabel(['AGRI_CEA', 'MANUF'])).toBe('Agricultural (CEA)');
    expect(deriveAgriLabel(['AGRI_OTHER'])).toBe('Agricultural use case (non-CEA)');
    expect(deriveAgriLabel(['MANUF', 'ENERGY'])).toBe('Non-agricultural');
  });

  it('derives full footprint and HIL flags across a full payload', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        domain: { codes: ['AGRI_CEA'], evidence_ids: [] },
        physical_twin_type: { codes: ['EMULATED'], evidence_ids: [] },
        test_setting: { codes: ['LAB'], evidence_ids: [] },
        hardware_units: {
          status: 'CODED',
          items: [{ role: 'TWIN_HOST', tier: 'MCU', evidence_ids: [] }],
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
              location: 'p. 5',
              evidence_ids: [],
            },
            {
              dimension: 'MEMORY',
              value: '128',
              unit: 'kB',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              location: 'p. 5',
              evidence_ids: [],
            },
            {
              dimension: 'ENERGY',
              value: '50',
              unit: 'mW',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              location: 'p. 6',
              evidence_ids: [],
            },
          ],
        },
      },
    };

    const derived = deriveCodingVariables(payload, '1.0.0');
    expect(derived.status_LATENCY).toBe('R');
    expect(derived.status_MEMORY).toBe('R');
    expect(derived.status_ENERGY).toBe('R');
    expect(derived.status_THERMAL).toBe('N');
    expect(derived.full_footprint).toBe(true);
    expect(derived.lowest_twin_tier).toBe('MCU');
    expect(derived.agri_label).toBe('Agricultural (CEA)');
    expect(derived.hil_flag).toBe(true);

    // Test tier fallback when known tier is already found
    expect(
      deriveLowestTwinTier([
        { role: 'TWIN_HOST', tier: 'SBC', evidence_ids: [] },
        { role: 'TWIN_HOST', tier: 'CUSTOM_ACCEL', evidence_ids: [] },
      ])
    ).toBe('SBC');

    // Test tier fallback when custom tier has empty string
    expect(
      deriveLowestTwinTier([
        { role: 'TWIN_HOST', tier: '', evidence_ids: [] },
      ])
    ).toBe('NR');

    // Test role undefined and tier undefined
    expect(
      deriveLowestTwinTier([
        { tier: 'MCU', evidence_ids: [] },
        { role: 'TWIN_HOST', evidence_ids: [] },
      ])
    ).toBe('NR');

    // Test deriveCodingVariables with NR status on item lists and domain as item_list
    const nrPayload: Stage4Payload = {
      evidence: [],
      fields: {
        domain: { status: 'NR', items: [] },
        physical_twin_type: { status: 'NR', items: [] },
        test_setting: { status: 'NR', items: [] },
        hardware_units: { status: 'NR', items: [] },
        runtime_measurements: { status: 'NR', items: [] },
      },
    };
    const nrDerived = deriveCodingVariables(nrPayload, '1.0.0');
    expect(nrDerived.status_LATENCY).toBe('N');
    expect(nrDerived.lowest_twin_tier).toBe('NR');
    expect(nrDerived.agri_label).toBe('Non-agricultural');

    // Test with completely empty fields / undefined fields / undefined codes
    const emptyDerived = deriveCodingVariables(
      {
        evidence: [],
        fields: undefined as unknown as Record<string, never>,
      },
      '1.0.0'
    );
    expect(emptyDerived.status_LATENCY).toBe('N');
    expect(emptyDerived.agri_label).toBe('Non-agricultural');

    const undefCodesDerived = deriveCodingVariables(
      {
        evidence: [],
        fields: {
          domain: { codes: undefined as unknown as string[], evidence_ids: [] },
        },
      },
      '1.0.0'
    );
    expect(undefCodesDerived.agri_label).toBe('Non-agricultural');
  });
});
