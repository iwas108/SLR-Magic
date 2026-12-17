import path from 'node:path';
import { describe, expect, it, afterEach } from 'vitest';
import { assertAllowedE2eSeedDbPath } from '../../../e2e/helpers/seed-7600-stage1';

describe('assertAllowedE2eSeedDbPath (M4.6.1 E2E 7600-record seed safety gate)', () => {
  const originalPlaywright = process.env.PLAYWRIGHT;

  afterEach(() => {
    if (originalPlaywright === undefined) {
      delete process.env.PLAYWRIGHT;
    } else {
      process.env.PLAYWRIGHT = originalPlaywright;
    }
  });

  it('refuses seeding when PLAYWRIGHT is not 1', () => {
    delete process.env.PLAYWRIGHT;
    expect(() => assertAllowedE2eSeedDbPath('data/e2e-test.db')).toThrow(/Refusing to seed 7,600 records/);

    process.env.PLAYWRIGHT = '0';
    expect(() => assertAllowedE2eSeedDbPath('data/e2e-test.db')).toThrow(/Refusing to seed 7,600 records/);
  });

  it('refuses live, production, and in-memory database paths even when PLAYWRIGHT=1', () => {
    process.env.PLAYWRIGHT = '1';
    expect(() => assertAllowedE2eSeedDbPath('data/slr.db')).toThrow(/Refusing to seed 7,600 records/);
    expect(() => assertAllowedE2eSeedDbPath('C:\\Users\\researcher\\data\\slr.db')).toThrow(
      /Refusing to seed 7,600 records/
    );
    expect(() => assertAllowedE2eSeedDbPath(':memory:')).toThrow(/Refusing to seed 7,600 records/);
    expect(() => assertAllowedE2eSeedDbPath('')).toThrow(/Refusing to seed 7,600 records/);
  });

  it('allows only data/e2e-test.db and data/e2e-realistic.db when PLAYWRIGHT=1', () => {
    process.env.PLAYWRIGHT = '1';
    expect(() => assertAllowedE2eSeedDbPath('data/e2e-test.db')).not.toThrow();
    expect(() => assertAllowedE2eSeedDbPath('data/e2e-realistic.db')).not.toThrow();
    expect(() =>
      assertAllowedE2eSeedDbPath(path.resolve(process.cwd(), 'data/e2e-test.db'))
    ).not.toThrow();
  });
});
