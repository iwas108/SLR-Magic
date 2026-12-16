import { describe, expect, it } from 'vitest';
import {
  formatBadgeValue,
  formatBarrierLabel,
  formatDomainLabel,
  formatSceneNodeLabel,
  formatVisualLabel,
} from '../visual-labels';

describe('visual-labels formatting', () => {
  it('formats OTHER as generic Other and reserves Other domain for domain context', () => {
    expect(formatVisualLabel('OTHER')).toBe('Other');
    expect(formatDomainLabel('OTHER')).toBe('Other domain');
    expect(formatDomainLabel('ENERGY')).toBe('Energy and power systems');
    expect(formatBarrierLabel('ENERGY')).toBe('Energy / power limits');
    expect(formatBarrierLabel('NETWORK')).toBe('Network latency / loss / bandwidth');
    expect(formatBarrierLabel('THERMAL_ENV')).toBe('Thermal / environmental stress');
    expect(formatBarrierLabel('COMPUTE')).toBe('Compute / memory limits');
    expect(formatVisualLabel('OPCUA_IM')).toBe('OPC UA information model');
    expect(formatVisualLabel('AAS')).toBe('Asset Administration Shell');
    expect(formatVisualLabel('MPC')).toBe('Model predictive control');
    expect(formatVisualLabel('DT_SELF')).toBe('Called a digital twin');
    expect(formatVisualLabel('MEASURED_ON_HOST')).toBe('Measured on host / desktop');
    expect(formatVisualLabel('PHASE_TRAINING')).toBe('Measured during training phase');
  });

  it('preserves verbatim trial duration and companion record IDs in formatBadgeValue', () => {
    expect(formatBadgeValue('companion_record_ids', 'GNJBP4CP', 'R')).toBe('GNJBP4CP');
    expect(formatBadgeValue('trial_duration', '2.5 MHz', 'R')).toBe('2.5 MHz');
    expect(formatBadgeValue('data_model', 'OTHER', 'R')).toBe('Other');
    expect(formatBadgeValue('power_source', 'NR', 'N')).toBe('not reported');
  });

  it('formats asset domain codes and fallback device tiers without mangling verbatim hardware/model names', () => {
    expect(
      formatSceneNodeLabel({
        kind: 'asset',
        label: 'Asset (MANUF, ENERGY)',
        status: 'R',
        domainLabels: ['MANUF', 'ENERGY'],
      })
    ).toBe('Asset (Manufacturing / machining / robotics, Energy and power systems)');

    expect(
      formatSceneNodeLabel({
        kind: 'device',
        label: 'H1 (SBC)',
        tier: 'SBC',
      })
    ).toBe('H1 (Single-board computer)');

    // Verbatim hardware & model names with ALLCAPS acronyms remain intact
    expect(formatSceneNodeLabel({ kind: 'device', label: 'NVIDIA Jetson Nano STM32H743', tier: 'ACCEL' })).toBe(
      'NVIDIA Jetson Nano STM32H743'
    );
    expect(formatSceneNodeLabel({ kind: 'model', label: 'PID Controller MLP' })).toBe('PID Controller MLP');
  });
});
