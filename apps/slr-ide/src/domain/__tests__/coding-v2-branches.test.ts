import { describe, expect, it } from 'vitest';
import {
  deriveCodingVariables,
  parseCodebookMajorVersion,
} from '../coding/derive';
import {
  escapeCsv,
  getWideCsvDerivedCols,
  getWideCsvDerivedVals,
} from '../coding/exports-columns';
import type { CodebookDef } from '../coding/validate';
import type { Stage4Payload } from '../coding/types';

describe('Coding v2 and protocol branch coverage', () => {
  it('covers wide CSV v2 and v1 columns, values, and escapeCsv', () => {
    expect(escapeCsv('simple')).toBe('simple');
    expect(escapeCsv('has,comma')).toBe('"has,comma"');
    expect(escapeCsv('has"quote"')).toBe('"has""quote"""');
    expect(escapeCsv('has\nnewline')).toBe('"has\nnewline"');
    expect(escapeCsv('has\rreturn')).toBe('"has\rreturn"');

    const v2Cols = getWideCsvDerivedCols(true);
    expect(v2Cols).toContain('status_LAT_CYCLE');
    expect(v2Cols).toContain('core_triad_R');
    expect(v2Cols).not.toContain('full_footprint');

    const v1Cols = getWideCsvDerivedCols(false);
    expect(v1Cols).toContain('status_SIZE_MASS');
    expect(v1Cols).toContain('full_footprint');

    // v2 truthy values
    const derivedV2True = {
      status_LATENCY: 'R' as const,
      status_MEMORY: 'M' as const,
      status_ENERGY: 'N' as const,
      status_THERMAL: 'N' as const,
      status_NETWORK: 'N' as const,
      status_COMPUTE_UTIL: 'N' as const,
      status_SIZE_MASS: 'N' as const,
      lowest_twin_tier: 'NR',
      lowest_edge_twin_tier: 'SBC',
      off_edge_twin_host: true,
      footprint_status: 'SIZE_MASS' as const,
      agri_label: 'CEA',
      core_triad_R: true,
      hil_flag: true,
      partial_emulation_flag: true,
      TARGET_NOT_EDGE_TWIN_HOST: true,
      NO_R_DESPITE_EC6: true,
    };
    const v2ValsTrue = getWideCsvDerivedVals(derivedV2True, true);
    expect(v2ValsTrue).toContain('1');
    expect(v2ValsTrue).toContain('SBC');

    // v2 falsy/fallback values (undefined edge twin tier, empty agri_label, false flags)
    const derivedV2False = {
      status_LATENCY: 'N' as const,
      status_MEMORY: 'N' as const,
      status_ENERGY: 'N' as const,
      status_THERMAL: 'N' as const,
      status_NETWORK: 'N' as const,
      status_COMPUTE_UTIL: 'N' as const,
      status_SIZE_MASS: 'N' as const,
      lowest_twin_tier: 'NR',
      lowest_edge_twin_tier: undefined,
      off_edge_twin_host: false,
      footprint_status: undefined,
      agri_label: '',
      core_triad_R: false,
      hil_flag: false,
      partial_emulation_flag: false,
      TARGET_NOT_EDGE_TWIN_HOST: false,
      NO_R_DESPITE_EC6: false,
    };
    const v2ValsFalse = getWideCsvDerivedVals(derivedV2False, true);
    expect(v2ValsFalse).toContain('NR');
    expect(v2ValsFalse).toContain('—');
    expect(v2ValsFalse).toContain('0');

    // v1 fallback values (empty agri_label, false full_footprint, false hil_flag)
    const derivedV1False = {
      status_LATENCY: 'N' as const,
      status_MEMORY: 'N' as const,
      status_ENERGY: 'N' as const,
      status_THERMAL: 'N' as const,
      status_NETWORK: 'N' as const,
      status_COMPUTE_UTIL: 'N' as const,
      status_SIZE_MASS: 'N' as const,
      lowest_twin_tier: 'MCU',
      agri_label: '',
      full_footprint: false,
      hil_flag: false,
    };
    const v1ValsFalse = getWideCsvDerivedVals(derivedV1False, false);
    expect(v1ValsFalse).toContain('MCU');
    expect(v1ValsFalse).toContain('—');
    expect(v1ValsFalse).toContain('0');
  });

  it('covers physical footprint derive-v2 branches', () => {
    const codebookV2: CodebookDef = {
      version: '2.0.0-draft',
      fields: [{ id: 'physical_footprint', type: 'item_list' }],
    };

    const payloadSize: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'quote', location: 'p. 1' }],
      fields: {
        physical_footprint: {
          status: 'CODED',
          items: [{ kind: 'SIZE', value: '10x10', unit: 'cm', evidence_ids: ['ev1'] }],
        },
      },
    };
    const derivedSize = deriveCodingVariables(payloadSize, codebookV2);
    expect(derivedSize.footprint_status).toBe('SIZE_MASS');

    const payloadEnc: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'quote', location: 'p. 1' }],
      fields: {
        physical_footprint: {
          status: 'CODED',
          items: [{ kind: 'ENCLOSURE', value: 'IP67 box', evidence_ids: ['ev1'] }],
        },
      },
    };
    const derivedEnc = deriveCodingVariables(payloadEnc, codebookV2);
    expect(derivedEnc.footprint_status).toBe('ENCLOSURE_ONLY');
  });

  it('covers parseCodebookMajorVersion strict parsing and derivation rules', () => {
    expect(() => parseCodebookMajorVersion(undefined)).toThrow(/Codebook version is missing or empty/);
    expect(() => parseCodebookMajorVersion('')).toThrow(/Codebook version is missing or empty/);
    expect(() => parseCodebookMajorVersion('   ')).toThrow(/Codebook version is missing or empty/);
    expect(() => parseCodebookMajorVersion('invalid')).toThrow(/Unparseable codebook version/);
    expect(() => parseCodebookMajorVersion('3.0.0')).toThrow(/Unsupported codebook major version: 3/);

    expect(parseCodebookMajorVersion('1.0.0')).toBe(1);
    expect(parseCodebookMajorVersion('v1.3.0')).toBe(1);
    expect(parseCodebookMajorVersion('2.0.0-draft')).toBe(2);

    const payload: Stage4Payload = {
      evidence: [],
      fields: {},
    };
    const resStringV1 = deriveCodingVariables(payload, '1.0.0');
    expect(resStringV1.status_LATENCY).toBe('N');
    expect(resStringV1.full_footprint).toBe(false);

    const resObjV1 = deriveCodingVariables(payload, { version: '1.2.0' });
    expect(resObjV1.full_footprint).toBe(false);

    // v1 record shown while v1.3.0 is active derives with v1 rules
    const v1RecordPayload: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'quote', location: 'p. 1' }],
      fields: {
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              dimension: 'SIZE_MASS',
              value: '10',
              unit: 'g',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              location: 'p. 1',
              evidence_ids: ['ev1'],
            },
          ],
        },
      },
    };
    // Codebook 1.x is derived with v1 rules where SIZE_MASS can be 'R'
    const derivedV1 = deriveCodingVariables(v1RecordPayload, '1.3.0');
    expect(derivedV1.status_SIZE_MASS).toBe('R');
    expect(derivedV1.full_footprint).toBe(false);

    // Codebook 2.x is derived with v2 rules where status_SIZE_MASS is 'N' and full_footprint alias is dropped
    const derivedV2 = deriveCodingVariables(v1RecordPayload, '2.0.0-draft');
    expect(derivedV2.status_SIZE_MASS).toBe('N');
    expect(derivedV2.full_footprint).toBeUndefined();
  });

  it('covers derive-v2 exclusions for LAT_STARTUP, CU_FPGA_RES, and CU_OPS', () => {
    const codebookV2: CodebookDef = {
      version: '2.0.0',
      fields: [
        { id: 'hardware_units', type: 'item_list' },
        { id: 'runtime_measurements', type: 'item_list' },
      ],
    };

    const makePayload = (dimension: string, metricType: string): Stage4Payload => ({
      evidence: [{ id: 'ev1', quote: 'evidence', location: 'p. 1' }],
      fields: {
        hardware_units: {
          status: 'CODED',
          items: [{ unit_id: 'u1', role: 'TWIN_HOST', tier: 'SBC', evidence_ids: [] }],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              device_ref: 'u1',
              dimension,
              metric_type: metricType,
              scope: 'DEVICE',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              value: '100',
              unit: 'ms',
              location: 'p. 2',
              evidence_ids: ['ev1'],
            },
          ],
        },
      },
    });

    // LAT_STARTUP should return false in checkItemMeetsV2R
    const devStartup = deriveCodingVariables(makePayload('LATENCY', 'LAT_STARTUP'), codebookV2);
    expect(devStartup.status_LATENCY).toBe('M');

    // CU_FPGA_RES should return false in checkItemMeetsV2R
    const devFpga = deriveCodingVariables(makePayload('COMPUTE_UTIL', 'CU_FPGA_RES'), codebookV2);
    expect(devFpga.status_COMPUTE_UTIL).toBe('M');

    // CU_OPS should return false in checkItemMeetsV2R
    const devOps = deriveCodingVariables(makePayload('COMPUTE_UTIL', 'CU_OPS'), codebookV2);
    expect(devOps.status_COMPUTE_UTIL).toBe('M');

    // Normal LAT_STEP should achieve 'R'
    const devStep = deriveCodingVariables(makePayload('LATENCY', 'LAT_STEP'), codebookV2);
    expect(devStep.status_LATENCY).toBe('R');

    // NETWORK with invalid scope passes
    const makeWithScope = (dimension?: string, scope?: string, devRef?: string): Stage4Payload => ({
      evidence: [{ id: 'ev1', quote: 'evidence', location: 'p. 1' }],
      fields: {
        hardware_units: { status: 'CODED', items: [{ unit_id: 'u1', role: 'TWIN_HOST', tier: 'SBC', evidence_ids: [] }] },
        runtime_measurements: {
          status: 'CODED',
          items: [{
            device_ref: devRef ?? 'u1',
            dimension: dimension as unknown as 'LATENCY',
            metric_type: 'NET_THROUGHPUT',
            scope: scope as unknown as 'BENCHMARK',
            measured_on: 'TARGET',
            phase: 'RUNTIME',
            value: '100',
            unit: 'Mbps',
            location: 'p. 2',
            evidence_ids: ['ev1'],
          }],
        },
      },
    });

    const netInvalidScope = deriveCodingVariables(makeWithScope('NETWORK', 'INVALID_SCOPE'), codebookV2);
    expect(netInvalidScope.status_NETWORK).toBe('R');

    const latInvalidScope = deriveCodingVariables(makeWithScope('LATENCY', 'INVALID_SCOPE'), codebookV2);
    expect(latInvalidScope.status_LATENCY).toBe('M');

    // undefined devRef, dimension, scope
    const devRefMissing = deriveCodingVariables(makeWithScope(undefined, undefined, undefined), codebookV2);
    expect(devRefMissing.status_LATENCY).toBe('N');

    // getFieldCodes when field is item_list
    const payloadItemListDomain: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        domain: { status: 'CODED', items: [] },
      },
    };
    const derivedDomainItemList = deriveCodingVariables(payloadItemListDomain, codebookV2);
    expect(derivedDomainItemList.agri_label).toBe('Non-Agricultural');
  });
});

