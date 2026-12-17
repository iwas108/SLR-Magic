import { describe, expect, it } from 'vitest';
import { deriveCodingVariables } from '../coding/derive';
import type { CodebookDef } from '../coding/validate';
import type { Stage4Payload } from '../coding/types';

describe('Coding v2 derive-v2 branch coverage', () => {
  const codebookV2: CodebookDef = {
    version: '2.0.0',
    fields: [
      {
        id: 'hardware_units',
        type: 'item_list',
        tier_order_low_to_high: ['MCU', 'SBC', 'IPC_PLC'],
      } as unknown as CodebookDef['fields'][number],
      { id: 'runtime_measurements', type: 'item_list' },
      { id: 'physical_footprint', type: 'item_list' },
    ],
  };

  it('covers empty string, undefined, and non-empty string helper branches in checkItemMeetsV2R', () => {
    type HardwareItem = { unit_id: string; role?: string; tier?: string; evidence_ids: string[] };
    const payload = (partialItem: Record<string, unknown>): Stage4Payload => ({
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'u1', role: 'TWIN_HOST', tier: 'MCU', evidence_ids: [] },
            { unit_id: 'u2', role: 'TWIN_HOST', tier: 'UNKNOWN_TIER', evidence_ids: [] },
            { unit_id: 'u_target', role: 'TARGET_DUT', tier: 'MCU', evidence_ids: [] },
            { unit_id: 'u_cloud', role: 'TWIN_HOST', tier: 'CLOUD', evidence_ids: [] },
            // Item with no unit_id property to cover it.unit_id ?? ''
            { role: 'TWIN_HOST', tier: 'MCU', evidence_ids: [] } as unknown as HardwareItem,
            // Item with empty unit_id, undefined role and tier to cover buildHardwareMap branches
            { unit_id: '', evidence_ids: [] } as unknown as HardwareItem,
            { unit_id: 'u_no_fields', evidence_ids: [] } as unknown as HardwareItem,
          ],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              device_ref: 'u1',
              dimension: 'LATENCY',
              metric_type: 'LAT_STEP',
              scope: 'DEVICE',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              value: '10',
              unit: 'ms',
              location: 'p. 1',
              evidence_ids: ['ev1'],
              ...partialItem,
            },
          ],
        },
      },
    });

    // AGRI_CEA domain code
    const payloadAgriCea: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        domain: { codes: ['AGRI_CEA'], evidence_ids: ['ev1'] },
      },
    };
    expect(deriveCodingVariables(payloadAgriCea, codebookV2).agri_label).toBe(
      'Agricultural (CEA)'
    );

    // AGRI_OTHER domain code
    const payloadAgriOther: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        domain: { codes: ['AGRI_OTHER'], evidence_ids: ['ev1'] },
      },
    };
    expect(deriveCodingVariables(payloadAgriOther, codebookV2).agri_label).toBe(
      'Agricultural (Other)'
    );

    // metric_type undefined while passing measured_on: 'TARGET' and phase: 'RUNTIME'
    expect(
      deriveCodingVariables(payload({ metric_type: undefined }), codebookV2).status_LATENCY
    ).toBe('R');

    // 1. Missing / empty value
    expect(deriveCodingVariables(payload({ value: '' }), codebookV2).status_LATENCY).toBe('M');
    expect(deriveCodingVariables(payload({ value: '   ' }), codebookV2).status_LATENCY).toBe('M');

    // 2. Missing / empty unit
    expect(deriveCodingVariables(payload({ unit: '' }), codebookV2).status_LATENCY).toBe('M');

    // 3. Missing / empty location
    expect(deriveCodingVariables(payload({ location: '' }), codebookV2).status_LATENCY).toBe('M');

    // 4. Non-TARGET measured_on
    expect(deriveCodingVariables(payload({ measured_on: 'HOST' }), codebookV2).status_LATENCY).toBe('M');

    // 5. Non-RUNTIME phase
    expect(deriveCodingVariables(payload({ phase: 'TRAINING' }), codebookV2).status_LATENCY).toBe('M');

    // 6. Unknown device_ref
    expect(deriveCodingVariables(payload({ device_ref: 'unknown' }), codebookV2).status_LATENCY).toBe('M');

    // 7. Non-TWIN_HOST role
    expect(deriveCodingVariables(payload({ device_ref: 'u_target' }), codebookV2).status_LATENCY).toBe('M');

    // 8. Non-edge tier
    expect(deriveCodingVariables(payload({ device_ref: 'u_cloud' }), codebookV2).status_LATENCY).toBe('M');

    // 9. devRef is empty/whitespace/undefined
    expect(deriveCodingVariables(payload({ device_ref: '' }), codebookV2).status_LATENCY).toBe('M');
    expect(deriveCodingVariables(payload({ device_ref: undefined }), codebookV2).status_LATENCY).toBe('M');

    // 10. item fields undefined (measured_on, phase, metric_type)
    expect(
      deriveCodingVariables(
        payload({ measured_on: undefined, phase: undefined, metric_type: undefined }),
        codebookV2
      ).status_LATENCY
    ).toBe('M');
  });

  it('covers TARGET_NOT_EDGE_TWIN_HOST loop branches and lowest_edge_twin_tier order', () => {
    // Both hosts present: u1 is MCU (index 0), u2 is IPC_PLC (index 2)
    const payloadPassing: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'u2', role: 'TWIN_HOST', tier: 'IPC_PLC', evidence_ids: [] },
            { unit_id: 'u1', role: 'TWIN_HOST', tier: 'MCU', evidence_ids: [] },
            { unit_id: 'u_unknown', role: 'TWIN_HOST', tier: 'UNKNOWN_TIER', evidence_ids: [] },
          ],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              device_ref: 'u1',
              dimension: 'LATENCY',
              metric_type: 'LAT_STEP',
              scope: 'DEVICE',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              value: '10',
              unit: 'ms',
              location: 'p. 1',
              evidence_ids: ['ev1'],
            },
            // Non-TARGET item in loop
            {
              device_ref: 'u2',
              dimension: 'MEMORY',
              measured_on: 'HOST',
              phase: 'RUNTIME',
              value: '10',
              unit: 'MB',
              location: 'p. 2',
              evidence_ids: ['ev1'],
            },
            // Item with undefined measured_on
            {
              device_ref: 'u1',
              dimension: 'MEMORY',
              measured_on: undefined,
              phase: 'RUNTIME',
              value: '10',
              unit: 'MB',
              location: 'p. 2',
              evidence_ids: ['ev1'],
            },
          ],
        },
      },
    };

    const res = deriveCodingVariables(payloadPassing, codebookV2);
    expect(res.lowest_edge_twin_tier).toBe('MCU');
    expect(res.TARGET_NOT_EDGE_TWIN_HOST).toBe(false);

    // Also run without codebook to trigger V2_DEFAULT_TIER_ORDER fallback
    const resDefaultTier = deriveCodingVariables(payloadPassing, '2.0.0');
    expect(resDefaultTier.lowest_edge_twin_tier).toBe('MCU');
  });

  it('covers TARGET_NOT_EDGE_TWIN_HOST when hw has wrong role or wrong tier', () => {
    const payloadTargetWrongRole: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'u_target', role: 'TARGET_DUT', tier: 'MCU', evidence_ids: [] },
          ],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              device_ref: 'u_target',
              dimension: 'LATENCY',
              metric_type: 'LAT_STEP',
              scope: 'DEVICE',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              value: '10',
              unit: 'ms',
              location: 'p. 1',
              evidence_ids: ['ev1'],
            },
          ],
        },
      },
    };
    const resRole = deriveCodingVariables(payloadTargetWrongRole, codebookV2);
    expect(resRole.TARGET_NOT_EDGE_TWIN_HOST).toBe(true);

    const payloadTargetWrongTier: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'u_cloud', role: 'TWIN_HOST', tier: 'CLOUD', evidence_ids: [] },
          ],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              device_ref: 'u_cloud',
              dimension: 'LATENCY',
              metric_type: 'LAT_STEP',
              scope: 'DEVICE',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              value: '10',
              unit: 'ms',
              location: 'p. 1',
              evidence_ids: ['ev1'],
            },
          ],
        },
      },
    };
    const resTier = deriveCodingVariables(payloadTargetWrongTier, codebookV2);
    expect(resTier.TARGET_NOT_EDGE_TWIN_HOST).toBe(true);
  });

  it('covers physical footprint MASS kind branch', () => {
    const payloadMass: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        physical_footprint: {
          status: 'CODED',
          items: [
            { kind: 'MASS', value: '250', unit: 'g', evidence_ids: ['ev1'] },
          ],
        },
      },
    };
    const res = deriveCodingVariables(payloadMass, codebookV2);
    expect(res.footprint_status).toBe('SIZE_MASS');
  });
});
