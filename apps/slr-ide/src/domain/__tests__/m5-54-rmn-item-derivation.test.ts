import { describe, expect, it } from 'vitest';
import {
  buildHardwareMap,
  evaluateRuntimeItemV1Rmn,
  evaluateRuntimeItemV2Rmn,
} from '../coding/derive';

describe('M5.54 RMN Item Derivation Reason Codes', () => {
  it('covers all evaluateRuntimeItemV2Rmn and evaluateRuntimeItemV1Rmn R/M reason codes', () => {
    const hwMap = buildHardwareMap([
      { unit_id: 'H1', role: 'TWIN_HOST', tier: 'MCU' },
      { unit_id: 'H2', role: 'PLANT_EMULATOR', tier: 'SBC' },
      { unit_id: 'H3', role: 'TWIN_HOST', tier: 'CLOUD' },
    ]);

    expect(
      evaluateRuntimeItemV2Rmn(
        {
          dimension: 'LATENCY',
          metric_type: 'LAT_STEP',
          metric_verbatim: 'step time',
          value: '12.5',
          unit: 'ms',
          measured_on: 'TARGET',
          phase: 'RUNTIME',
          scope: 'MODEL',
          device_ref: 'H1',
          location: 'Table 2',
        },
        hwMap
      )
    ).toEqual({ rmn: 'R', reasons: [] });

    expect(
      evaluateRuntimeItemV2Rmn(
        {
          dimension: 'NETWORK',
          metric_type: 'NET_DELAY',
          value: '5',
          unit: 'ms',
          measured_on: 'TARGET',
          phase: 'RUNTIME',
          scope: 'END_TO_END',
          device_ref: 'H1',
          location: 'Sec 4',
        },
        hwMap
      )
    ).toEqual({ rmn: 'R', reasons: [] });

    expect(
      evaluateRuntimeItemV2Rmn(
        { metric_verbatim: 'read from figure only', value: '', unit: 'ms', location: 'Fig 3', measured_on: 'HOST', phase: 'TRAINING', metric_type: 'LAT_STARTUP', dimension: 'LATENCY', scope: 'END_TO_END', device_ref: 'H2' },
        hwMap
      )
    ).toEqual({
      rmn: 'M',
      reasons: ['CHART_ONLY', 'MEASURED_ON_HOST', 'PHASE_TRAINING', 'METRIC_TYPE_LAT_STARTUP', 'END_TO_END', 'NOT_TWIN_HOST'],
    });

    expect(
      evaluateRuntimeItemV2Rmn(
        { value: '', unit: '', location: '', measured_on: 'SIMULATED', phase: 'NR', metric_type: 'CU_FPGA_RES', dimension: 'COMPUTE_UTIL', scope: 'NR', device_ref: 'H3' },
        hwMap
      ).reasons
    ).toEqual(['MISSING_VALUE', 'MISSING_UNIT', 'MISSING_LOCATION', 'MEASURED_ON_SIMULATED', 'PHASE_NR', 'METRIC_TYPE_CU_FPGA_RES', 'SCOPE_NR', 'NOT_EDGE_TIER']);

    expect(
      evaluateRuntimeItemV2Rmn(
        { value: '1', unit: 'ms', location: 'S1', measured_on: 'NR', phase: 'REPLAY', metric_type: 'CU_OPS', dimension: 'COMPUTE_UTIL', scope: 'CUSTOM', device_ref: 'MISSING' },
        hwMap
      ).reasons
    ).toEqual(['MEASURED_ON_NR', 'PHASE_NON_RUNTIME', 'METRIC_TYPE_CU_OPS', 'SCOPE_NON_EDGE', 'DEVICE_REF_UNRESOLVED']);

    expect(
      evaluateRuntimeItemV2Rmn(
        { value: '1', unit: 'ms', location: 'S1', measured_on: 'OTHER', phase: 'RUNTIME', dimension: 'LATENCY', scope: 'MODEL', device_ref: 'H1' },
        hwMap
      ).reasons
    ).toEqual(['MEASURED_ON_NON_TARGET']);

    expect(evaluateRuntimeItemV1Rmn({ value: '10', unit: 'ms', location: 'S1', measured_on: 'TARGET', phase: 'RUNTIME', evidence_ids: [] })).toEqual({ rmn: 'R', reasons: [] });
    expect(evaluateRuntimeItemV1Rmn({ value: '', unit: '', location: '', measured_on: 'HOST', phase: 'TRAINING', evidence_ids: [] }).reasons).toEqual([
      'MISSING_VALUE', 'MISSING_UNIT', 'MISSING_LOCATION', 'MEASURED_ON_HOST', 'PHASE_TRAINING',
    ]);
    expect(evaluateRuntimeItemV1Rmn({ value: '1', unit: 'ms', location: 'S1', measured_on: 'SIMULATED', phase: 'NR', evidence_ids: [] }).reasons).toEqual([
      'MEASURED_ON_SIMULATED', 'PHASE_NR',
    ]);
    expect(evaluateRuntimeItemV1Rmn({ value: '1', unit: 'ms', location: 'S1', measured_on: 'NR', phase: 'OTHER', evidence_ids: [] }).reasons).toEqual([
      'MEASURED_ON_NR', 'PHASE_NON_RUNTIME',
    ]);
    expect(evaluateRuntimeItemV1Rmn({ value: '1', unit: 'ms', location: 'S1', measured_on: 'OTHER', phase: 'RUNTIME', evidence_ids: [] }).reasons).toEqual([
      'MEASURED_ON_NON_TARGET',
    ]);
  });
});
