import { describe, expect, it } from 'vitest';
import {
  formatCoderLabel,
  formatDimensionLabel,
  formatNodeKindLabel,
  formatPartLabel,
  formatStatusLabel,
  formatStyleLabel,
  formatVisualLabel,
} from '../screens/visual/visual-labels';

describe('M5.52b visual-labels formatting', () => {
  const rawUpperSnake = /\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b/;
  const rawLowerSnake = /\b[a-z0-9]+_[a-z0-9_]+\b/;

  it('formats dimensions, statuses, parts, coder types, and styles without raw codes', () => {
    const dims = ['LATENCY', 'MEMORY', 'ENERGY', 'THERMAL', 'NETWORK', 'COMPUTE_UTIL'];
    for (const d of dims) {
      const label = formatDimensionLabel(d);
      expect(label).not.toMatch(rawUpperSnake);
      expect(label).not.toMatch(rawLowerSnake);
    }

    expect(formatStatusLabel('R')).toBe('Reported (R)');
    expect(formatStatusLabel('M')).toBe('Mentioned (M)');
    expect(formatStatusLabel('N')).toBe('Not reported (N)');
    expect(formatStatusLabel('ABSENT')).toBe('Not applicable');

    const parts = [
      'asset', 'twin_host', 'models', 'topology', 'actuation',
      'vitals.LATENCY', 'vitals.COMPUTE_UTIL',
      'power_source', 'footprint_status', 'data_model', 'test_setting', 'trial_duration',
    ];
    for (const p of parts) {
      const label = formatPartLabel(p);
      expect(label).not.toMatch(rawUpperSnake);
      expect(label).not.toMatch(rawLowerSnake);
    }

    expect(formatCoderLabel('HUMAN')).toBe('Human');
    expect(formatCoderLabel('CONSENSUS')).toBe('Consensus');
    expect(formatCoderLabel('AI')).toBe('AI');
    expect(formatNodeKindLabel('device')).toBe('Hardware unit');
    expect(formatStyleLabel('split')).toContain('Split');
  });

  it('humanizes unknown or empty values safely without throwing', () => {
    expect(formatVisualLabel('')).toBe('Not specified');
    expect(formatVisualLabel(null)).toBe('Not specified');
    expect(formatVisualLabel('CUSTOM_NEW_CODE')).toBe('Custom new code');
    expect(formatVisualLabel('custom_lower_field')).toBe('Custom lower field');
  });
});
