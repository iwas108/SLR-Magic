import { describe, expect, it } from 'vitest';
import { VISUAL_PACKAGE_VERSION } from '../index';

describe('@slr-magic/visual scaffold', () => {
  it('exports package version and compiles against @slr-magic/contracts', () => {
    expect(VISUAL_PACKAGE_VERSION).toBe('2.0.0');
  });
});
