import { describe, it, expect } from 'vitest';
import { formatProtocolVersionOptionLabel } from '../protocol-labels';

describe('formatProtocolVersionOptionLabel', () => {
  it('formats frozen version', () => {
    expect(
      formatProtocolVersionOptionLabel({
        semver: '1.1.0',
        status: 'FROZEN',
        versionNumber: 2,
      })
    ).toBe('v1.1.0 (frozen)');
  });

  it('formats superseded version with version number', () => {
    expect(
      formatProtocolVersionOptionLabel({
        semver: '1.0.0',
        status: 'SUPERSEDED',
        versionNumber: 1,
      })
    ).toBe('v1.0.0 #1 (superseded)');
  });

  it('formats draft version', () => {
    expect(
      formatProtocolVersionOptionLabel({
        semver: '1.2.0',
        status: 'DRAFT',
        versionNumber: 3,
      })
    ).toBe('v1.2.0 (draft)');
  });
});
